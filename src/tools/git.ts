import { isAbsolute, resolve } from 'node:path'
import type { Config } from '../config.js'
import { CodingError } from '../coding/errors.js'
import { GitRunner } from '../git/runner.js'
import { resolveRoot } from '../paths.js'
import type { CodingService } from '../service.js'
import type { Context } from '../types.js'
import { registerTool } from './registry.js'

const TOOL_NAME = 'coding_git'

const ACTIONS = [
  'clone',
  'fetch',
  'pull',
  'ls-remote',
  'status',
  'log',
  'branch',
  'checkout',
  'switch',
] as const

/**
 * Read-only git access for CODING repositories. The plugin injects basic auth
 * for the configured host; the model only supplies a plain URL or a local repo
 * name and never sees the token.
 */
export function registerGitTool(ctx: Context, service: CodingService, config: Config): void {
  const root = resolveGitRoot(config)
  const runner = new GitRunner({
    root,
    host: config.coding.gitHost,
    credential: () => service.gitCredential(),
  })

  registerTool(ctx, {
    name: TOOL_NAME,
    description: [
      '只用于把远端仓库的代码同步到本地，不对远端做任何写入或修改。',
      '支持的操作：',
      'clone：克隆远端仓库到本地；',
      'fetch：获取远端更新但不合并；',
      'pull：获取并快进合并远端更新；',
      'ls-remote：查看远端引用，不克隆；',
      'status：查看本地工作区状态；',
      'log：查看提交记录；',
      'branch：列出本地分支；',
      'checkout：切换到指定分支；',
      'switch：切换到指定分支；',
      'repo：clone 和 ls-remote 填完整 http(s) 仓库地址，其余操作填本地仓库名。',
      '本地仓库都位于插件配置的 git 根目录内。',
    ].join(''),
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...ACTIONS],
          description: '只读 Git 操作。',
        },
        repo: {
          type: 'string',
          description: 'clone/ls-remote 用完整 http(s) 地址；其余操作用本地仓库名。',
        },
        branch: {
          type: 'string',
          description: '可选分支名，用于 fetch/pull/ls-remote/checkout/switch。',
        },
        ref: {
          type: 'string',
          description: '可选引用，用于 log。',
        },
        depth: {
          type: 'number',
          description: '可选 clone 深度（1-100）。',
        },
        limit: {
          type: 'number',
          description: 'log 返回条数（1-200，默认 20）。',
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
      const repo = String(args.repo ?? '')
      if (action === 'push') {
        throw new CodingError('INVALID_ARGUMENT', '不支持 push；当前工具只提供只读操作')
      }
      return runner.run({
        action,
        repo,
        ...(typeof args.branch === 'string' ? { branch: args.branch } : {}),
        ...(typeof args.ref === 'string' ? { ref: args.ref } : {}),
        ...(typeof args.depth === 'number' ? { depth: args.depth } : {}),
        ...(typeof args.limit === 'number' ? { limit: args.limit } : {}),
      })
    },
  })
}

export function resolveGitRoot(config: Config): string {
  return isAbsolute(config.coding.gitRoot)
    ? config.coding.gitRoot
    : resolve(resolveRoot(config.workspace.root), config.coding.gitRoot)
}
