import { isAbsolute, join, resolve } from 'node:path'
import type { Config } from '../config.js'
import { CodingError } from '../coding/errors.js'
import { GitRunner, type GitRootChoice, type GitRunInput } from '../git/runner.js'
import { createFileSink, createLogger, type Logger } from '../logging.js'
import { profileHome, resolveDevstudioHome, resolveDshHome, resolveLogDir } from '../paths.js'
import type { CodingService } from '../service.js'
import type { Context } from '../types.js'
import { registerTool } from './registry.js'

const TOOL_NAME = 'coding_git'

const SUPPORTED = ['clone', 'fetch', 'pull', 'ls-remote'] as const

/**
 * Remote-to-local git sync for CODING repositories. The plugin injects basic
 * auth for the configured host; the model only supplies a plain URL or a local
 * repo name and never sees the token.
 */
export function registerGitTool(ctx: Context, service: CodingService, _config: Config): void {
  // DSH home is fixed for the lifetime of the process; the roots are resolved
  // per call because the session workspace is only known at call time.
  const home = resolveDshHome(profileHome(ctx))
  const logger = createLogger(ctx.get<Logger>('logger'), () => [], createFileSink({ dir: resolveLogDir(profileHome(ctx)) }))
  const runner = new GitRunner({
    roots: (input) => gitRootsFor(ctx, home, logger, input),
    host: () => service.liveConfig.coding.gitHost,
    credential: () => service.gitCredential(),
  })

  registerTool(ctx, {
    name: TOOL_NAME,
    description: [
      '只用于把远端仓库的代码同步到本地。',
      '支持的操作：',
      'clone：克隆远端仓库到本地；',
      'fetch：获取远端更新但不合并；',
      'pull：获取并快进合并远端更新；',
      'ls-remote：查看远端引用，不克隆；',
      'repo：clone 和 ls-remote 填完整 http(s) 仓库地址，fetch/pull 填本地仓库名。',
      'clone 落点：当前会话的工作区（<工作区>/.devstudio/git）；会话没有工作区时落到用户目录下的 .dsh/devstudio/git。',
      'fetch/pull 会按仓库名在候选根目录中查找已 clone 的仓库。',
      '返回字段：url 是原始仓库地址（clone/ls-remote），repo 是本地仓库名，directory 是仓库绝对目录，gitRoot 是所在根目录，rootKind 是落点类型（workspace/default）；后续 fetch/pull 用 repo。',
    ].join(''),
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: '同步操作：clone、fetch、pull、ls-remote。',
        },
        repo: {
          type: 'string',
          description: 'clone/ls-remote 用完整 http(s) 地址；其余操作用本地仓库名。',
        },
        branch: {
          type: 'string',
          description: '可选分支名，用于 fetch/pull/ls-remote。',
        },
        depth: {
          type: 'number',
          description: '可选 clone 深度（1-100）。',
        },
      },
      required: ['action', 'repo'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        repo: { type: 'string', description: '本地仓库名，fetch/pull 直接使用。' },
        url: { type: 'string', description: 'clone/ls-remote 的原始仓库地址。' },
        directory: { type: 'string', description: '仓库的本地绝对目录。' },
        gitRoot: { type: 'string', description: '仓库所在根目录的绝对路径。' },
        rootKind: {
          type: 'string',
          description: '落点类型：workspace（会话工作区）、default（用户目录）。',
        },
        exitCode: { type: 'number' },
        stdout: { type: 'string' },
        stderr: { type: 'string' },
      },
      required: ['action', 'repo', 'gitRoot', 'rootKind', 'exitCode', 'stdout', 'stderr'],
      additionalProperties: false,
    },
    renderText: (out) => JSON.stringify(out, null, 2),
    async run(args, exec) {
      const action = String(args.action ?? '')
      if (!(SUPPORTED as readonly string[]).includes(action)) {
        throw new CodingError(
          'INVALID_ARGUMENT',
          `不支持的操作 ${action || '(缺失)'}；coding_git 只做远端到本地的同步，支持：clone、fetch、pull、ls-remote`,
        )
      }
      const sessionId = exec.agent?.id
      const session = exec.agent?.session
      const result = await runner.run({
        action,
        repo: String(args.repo ?? ''),
        ...(typeof args.branch === 'string' ? { branch: args.branch } : {}),
        ...(typeof args.depth === 'number' ? { depth: args.depth } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(session ? { session } : {}),
      })
      // The landing point is the fact users report when a clone "went somewhere
      // else": repo, root kind, and absolute directory, never the credential.
      logger.op('git sync', {
        action: result.action,
        repo: result.repo,
        rootKind: result.rootKind,
        gitRoot: result.gitRoot,
        ...(result.directory ? { directory: result.directory } : {}),
        exitCode: result.exitCode,
      })
      return result
    },
  })
}

export interface GitRootOptions {
  home?: string
  /** Workspace of the session issuing the call, when it has a real one. */
  workspaceRoot?: string
  /** Other project workspaces, searched only so earlier clones stay findable. */
  otherWorkspaces?: string[]
}

/**
 * Ordered roots for one call: the session workspace when it has a real one, then
 * the shared DSH root. Other known workspaces follow so fetch/pull can still find
 * earlier clones.
 */
export function resolveGitRoots(options: GitRootOptions = {}): GitRootChoice[] {
  const roots: GitRootChoice[] = []
  if (options.workspaceRoot) {
    roots.push({ kind: 'workspace', path: join(resolve(options.workspaceRoot), '.devstudio', 'git') })
  }
  roots.push({ kind: 'default', path: join(resolveDevstudioHome(options.home), 'git') })
  for (const workspace of options.otherWorkspaces ?? []) {
    roots.push({ kind: 'workspace', path: join(resolve(workspace), '.devstudio', 'git') })
  }
  return roots
}

/** Live roots for the session behind one tool call. */
async function gitRootsFor(
  ctx: Context,
  home: string,
  logger: Logger,
  input: GitRunInput,
): Promise<GitRootChoice[]> {
  const cwd = sessionWorkingDirectory(ctx, input.session)
  const workspaceRoot = sessionWorkspaceRoot(cwd)
  const roots = resolveGitRoots({
    home,
    ...(workspaceRoot ? { workspaceRoot } : {}),
    otherWorkspaces: hostWorkspaces(ctx, workspaceRoot),
  })
  // Falling back to the shared DSH home is the one landing worth a log line: a
  // session was seen but no workspace was found for it.
  if (roots[0]!.kind === 'default') {
    logger.warn(`git roots fallback session=${input.sessionId ?? 'none'} cwd=${cwd ?? 'none'}`)
  }
  return roots
}

/** Host service that owns the Session's current directory (follows Host moves). */
interface WorkingDirectoryLike {
  get?(session: unknown): string | undefined
}

/**
 * The session's current directory. The working-directory service is
 * authoritative — `session.header.cwd` keeps only the session's original project
 * and is not rewritten when the host moves the session elsewhere — and the header
 * is only a fallback for deployments that do not mount that service.
 */
function sessionWorkingDirectory(ctx: Context, session: unknown): string | undefined {
  if (session === undefined) return undefined
  const workingDirectory = ctx.get<WorkingDirectoryLike>('workingDirectory')
  try {
    const current = workingDirectory?.get?.(session)
    if (typeof current === 'string' && current) return current
  } catch {
    // Optional host service: a broken lookup must not fail the clone.
  }
  const header = (session as { header?: { cwd?: unknown } }).header
  return typeof header?.cwd === 'string' ? header.cwd : undefined
}

/**
 * The session's own workspace: the host's answer for its current directory.
 * The host cwd is not a workspace — a session opened without a Workspace keeps
 * that directory, which is where this tool deliberately stopped writing into —
 * so it falls back to the shared DSH root instead.
 */
function sessionWorkspaceRoot(cwd: string | undefined): string | undefined {
  return cwd && isRealWorkspace(cwd) ? resolve(cwd) : undefined
}

/** Absolute, and not the host cwd that a Workspaceless session keeps. */
function isRealWorkspace(cwd: string): boolean {
  const path = cwd.trim()
  if (!path || !isAbsolute(path)) return false
  const resolved = resolve(path)
  const hostCwd = resolve(process.cwd())
  // Windows paths are case-insensitive, so compare the folded form there.
  return process.platform === 'win32'
    ? resolved.toLowerCase() !== hostCwd.toLowerCase()
    : resolved !== hostCwd
}

/** Host Workspace directories, searched only so earlier clones stay findable. */
function hostWorkspaces(ctx: Context, exclude?: string): string[] {
  const registry = ctx.get<{ list?(): Array<{ path?: unknown }> }>('workspaceRegistry')
  try {
    return (registry?.list?.() ?? [])
      .map((workspace) => workspace.path)
      .filter((path): path is string => typeof path === 'string' && path !== exclude)
      .map((path) => resolve(path))
  } catch {
    return []
  }
}
