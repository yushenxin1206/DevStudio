import { isAbsolute, join, normalize, resolve } from 'node:path'
import type { Config } from '../config.js'
import { CodingError } from '../coding/errors.js'
import { GitRunner, type GitRootChoice, type GitRunInput } from '../git/runner.js'
import { createLogger, type Logger } from '../logging.js'
import { profileHome, resolveDevstudioHome, resolveDshHome, resolveRoot } from '../paths.js'
import { getBindingBySession } from '../runs/bindings.js'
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
  // per call because `gitRoot` and workspace settings are volatile config.
  const home = resolveDshHome(profileHome(ctx))
  const logger = createLogger(ctx.get<Logger>('logger'))
  const runner = new GitRunner({
    roots: (input) => gitRootsFor(ctx, service, home, logger, input),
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
      'clone 落点优先级：显式配置的 gitRoot（只接受绝对路径）> 当前会话的工作区（<工作区>/.devstudio/git）> 用户目录下的 .dsh/devstudio/git。',
      'fetch/pull 会按仓库名在候选根目录中查找已 clone 的仓库。',
      '返回字段：url 是原始仓库地址（clone/ls-remote），repo 是本地仓库名，directory 是仓库绝对目录，gitRoot 是所在根目录，rootKind 是落点类型（configured/workspace/default）；后续 fetch/pull 用 repo。',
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
          description: '落点类型：configured（显式 gitRoot）、workspace（会话工作区）、default（用户目录）。',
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
      return runner.run({
        action,
        repo: String(args.repo ?? ''),
        ...(typeof args.branch === 'string' ? { branch: args.branch } : {}),
        ...(typeof args.depth === 'number' ? { depth: args.depth } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(session ? { session } : {}),
      })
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
 * Ordered roots for one call. An explicit `gitRoot` is the only root, so the
 * configured location never silently loses to a workspace; it must be absolute
 * and is never resolved against another base. Otherwise the session workspace is
 * the clone target, the shared DSH root is the next candidate, and other known
 * workspaces follow for fetch/pull lookups.
 */
export function resolveGitRoots(config: Config, options: GitRootOptions = {}): GitRootChoice[] {
  const configured = config.coding.gitRoot.trim()
  if (configured) {
    if (!isAbsolute(configured)) {
      throw new CodingError(
        'INVALID_ARGUMENT',
        `代码存放目录必须是绝对路径（Windows 以盘符开头，如 C:\\Users\\<用户名>\\repos；macOS/Linux 以 / 开头），当前值：${configured}`,
      )
    }
    return [{ kind: 'configured', path: resolve(configured) }]
  }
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
  service: CodingService,
  home: string,
  logger: Logger,
  input: GitRunInput,
): Promise<GitRootChoice[]> {
  const config = service.liveConfig
  const probes = probeSessionWorkspace(ctx, input)
  const workspace = await sessionWorkspaceRoot(config, service, input.sessionId, probes)
  const roots = resolveGitRoots(config, {
    home,
    ...(workspace.root ? { workspaceRoot: workspace.root } : {}),
    otherWorkspaces: knownWorkspaces(config, workspace.root),
  })
  logGitRoots(logger, config, input.action, probes, workspace, roots)
  return roots
}

/** One place the session's working directory may be exposed, and what it said. */
interface WorkspaceProbe {
  source: 'workingDirectory' | 'session-header' | 'session-store'
  value?: string
}

/** Host service that owns the Session's current directory (follows Host moves). */
interface WorkingDirectoryLike {
  get?(session: unknown): string | undefined
}

/** Live session store; the Agent may be a projection that carries no session. */
interface SessionStoreLike {
  get?(sessionId: string): { header?: { cwd?: string } } | undefined
}

/**
 * Ask every host seam that can name the session's workspace. The working
 * directory service is authoritative — `session.header.cwd` keeps only the
 * session's original project and is not rewritten when the host moves the
 * session to another directory — so its value is listed first and every later
 * entry is a fallback for deployments that expose less.
 */
function probeSessionWorkspace(ctx: Context, input: GitRunInput): WorkspaceProbe[] {
  const probes: WorkspaceProbe[] = []
  if (input.session !== undefined) {
    const workingDirectory = ctx.get<WorkingDirectoryLike>('workingDirectory')
    probes.push({ source: 'workingDirectory', value: attempt(() => workingDirectory?.get?.(input.session)) })
    probes.push({ source: 'session-header', value: headerCwd(input.session) })
  }
  if (input.sessionId) {
    const sessions = ctx.get<SessionStoreLike>('sessions')
    probes.push({ source: 'session-store', value: attempt(() => sessions?.get?.(input.sessionId!)?.header?.cwd) })
  }
  return probes
}

function headerCwd(session: unknown): string | undefined {
  const header = (session as { header?: { cwd?: unknown } } | undefined)?.header
  return typeof header?.cwd === 'string' ? header.cwd : undefined
}

/** Optional host services must never turn a clone into a crash. */
function attempt(read: () => unknown): string | undefined {
  try {
    const value = read()
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * The session's own workspace, in order of specificity: the mapped directory of
 * its bound project, the host's answer for the session's current directory, and
 * an explicitly configured `workspace.root`. The `.` default is not a workspace —
 * it resolves to the host cwd (the profile directory on desktop), which is the
 * location this tool deliberately stopped writing into, and a session the launcher
 * opened from that default carries the very same cwd, so it is not a workspace
 * either.
 */
async function sessionWorkspaceRoot(
  config: Config,
  service: CodingService,
  sessionId: string | undefined,
  probes: WorkspaceProbe[],
): Promise<{ root?: string; source?: string }> {
  if (sessionId) {
    const binding = await getBindingBySession(service.kvStore, sessionId)
    const mapped = binding ? config.workspace.projectMap[binding.project] : undefined
    if (mapped) return { root: resolveRoot(mapped), source: 'projectMap' }
  }
  for (const probe of probes) {
    if (probe.value && isRealWorkspace(probe.value)) {
      return { root: resolve(probe.value), source: probe.source }
    }
  }
  const root = config.workspace.root
  if (root && normalize(root) !== '.') return { root: resolveRoot(root), source: 'workspace.root' }
  return {}
}

/** Why one probed value was or was not accepted, for the diagnostic line. */
function describeProbeValue(value: string | undefined): string {
  if (!value) return 'value=none'
  const path = value.trim()
  if (!path) return 'value=empty'
  const absolute = isAbsolute(path)
  const hostCwd = !absolute ? 'n/a' : isRealWorkspace(path) ? 'no' : 'yes'
  return `absolute=${absolute ? 'yes' : 'no'} hostCwd=${hostCwd}`
}

/** Absolute, and not the host cwd that the `.` workspace default resolves to. */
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

/**
 * One `[devstudio] git roots` line per call: which seams were asked, each raw
 * value with its two judgements (absolute path? equal to the host cwd?), which
 * source won, and the root the call lands in. Values are filesystem paths only —
 * never credentials.
 */
function logGitRoots(
  logger: Logger,
  config: Config,
  action: string,
  probes: WorkspaceProbe[],
  workspace: { root?: string; source?: string },
  roots: GitRootChoice[],
): void {
  const fields = [
    `action=${action}`,
    `configured=${config.coding.gitRoot.trim() || 'auto'}`,
    `workspace.root=${config.workspace.root || '(empty)'}`,
    ...probes.map((probe) => `${probe.source}=${probe.value ?? '(none)'} [${describeProbeValue(probe.value)}]`),
    `session-workspace=${workspace.root ?? '(none)'} source=${workspace.source ?? 'none'}`,
    `roots=${roots.map((root) => `${root.kind}:${root.path}`).join(',')}`,
    `landing=${roots[0]!.path} kind=${roots[0]!.kind}`,
    `hostCwd=${resolve(process.cwd())}`,
  ]
  logger.info(`git roots ${fields.join(' ')}`)
}

/** Remaining project workspaces, which only need to be searched by fetch/pull. */
function knownWorkspaces(config: Config, exclude?: string): string[] {
  return Object.values(config.workspace.projectMap)
    .map((value) => resolveRoot(value))
    .filter((value) => value !== exclude)
}
