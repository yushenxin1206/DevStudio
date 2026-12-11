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
      '在插件管理的本地目录内执行只读 Git 操作。',
      `支持的操作：${ACTIONS.join('、')}。`,
      '不支持 push、删除远端分支或任何写远端操作；这些能力未提供。',
      'clone / ls-remote 的 repo 必须是完整 http(s) 地址，主机必须等于配置的 Git 主机，地址中不能包含用户名或令牌。',
      '其余操作的 repo 是 Git 根目录下的单级仓库名，不是任意路径。',
      '认证由插件服务端注入，模型看不到令牌；不要尝试在地址或参数中携带凭据。',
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
