import { isAbsolute, resolve } from 'node:path'
import type { Config } from '../config.js'
import { CodingError } from '../coding/errors.js'
import { GitRunner } from '../git/runner.js'
import { resolveRoot } from '../paths.js'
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
  // Resolve host/root per call: these come from volatile config and the tool
  // must follow edits without remounting the plugin.
  const runner = new GitRunner({
    root: () => resolveGitRoot(service.liveConfig),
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
        repo: { type: 'string' },
        directory: { type: 'string' },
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

export function resolveGitRoot(config: Config): string {
  return isAbsolute(config.coding.gitRoot)
    ? config.coding.gitRoot
    : resolve(resolveRoot(config.workspace.root), config.coding.gitRoot)
}
