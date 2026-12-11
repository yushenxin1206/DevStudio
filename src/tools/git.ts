import { isAbsolute, resolve } from 'node:path'
import type { Config } from '../config.js'
import { CodingError } from '../coding/errors.js'
import { GitRunner } from '../git/runner.js'
import { resolveDshHome } from '../paths.js'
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
  // DSH home is fixed for the lifetime of the process; the root is resolved per
  // call because `gitRoot` itself is volatile config.
  const home = resolveDshHome(profileHome(ctx))
  const runner = new GitRunner({
    root: () => resolveGitRoot(service.liveConfig, home),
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
      '返回字段：url 是原始仓库地址（clone/ls-remote），repo 是本地仓库名，directory 是本地绝对目录；后续 fetch/pull 用 repo。',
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
        exitCode: { type: 'number' },
        stdout: { type: 'string' },
        stderr: { type: 'string' },
      },
      required: ['action', 'repo', 'exitCode', 'stdout', 'stderr'],
      additionalProperties: false,
    },
    renderText: (out) => JSON.stringify(out, null, 2),
    async run(args) {
      const action = String(args.action ?? '')
      if (!(SUPPORTED as readonly string[]).includes(action)) {
        throw new CodingError(
          'INVALID_ARGUMENT',
          `不支持的操作 ${action || '(缺失)'}；coding_git 只做远端到本地的同步，支持：clone、fetch、pull、ls-remote`,
        )
      }
      return runner.run({
        action,
        repo: String(args.repo ?? ''),
        ...(typeof args.branch === 'string' ? { branch: args.branch } : {}),
        ...(typeof args.depth === 'number' ? { depth: args.depth } : {}),
      })
    },
  })
}

/**
 * Absolute clone root. An absolute `gitRoot` is used verbatim; a relative one
 * resolves against DSH home (never the process cwd), so the same directory is
 * used by every profile and by both the desktop and CLI hosts.
 */
export function resolveGitRoot(config: Config, home?: string): string {
  const configured = config.coding.gitRoot.trim()
  if (!configured) return resolve(resolveDshHome(home), 'devstudio', 'git')
  return isAbsolute(configured)
    ? resolve(configured)
    : resolve(resolveDshHome(home), configured)
}

/** Host-provided profile home, when the deployment exposes a profile context. */
function profileHome(ctx: Context): string | undefined {
  try {
    const profile = ctx.get<{ home?: unknown }>('profileContext')
    return typeof profile?.home === 'string' ? profile.home : undefined
  } catch {
    return undefined
  }
}
