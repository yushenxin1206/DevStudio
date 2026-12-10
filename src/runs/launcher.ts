import { randomUUID } from 'node:crypto'
import type { Config } from '../config.js'
import type { IssueBinding, IssueDetail } from '../domain.js'
import { CodingError } from '../coding/errors.js'
import { resolveRoot } from '../paths.js'
import type { AgentHandle, Context, UserMessage } from '../types.js'
import { bindingKey, getBinding, putBinding, sessionBindingKey } from './bindings.js'
import type { CodingService } from '../service.js'

/** Locally constructed user message (no runtime `@deepseek-ai/*` import). */
export function makeUserMessage(text: string): UserMessage {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }) as UserMessage
}

/** Tracks agents this plugin created so plugin teardown can stop them. */
export class SessionRuntime {
  private readonly handles = new Map<string, AgentHandle>()

  track(sessionId: string, handle: AgentHandle): void {
    this.handles.set(sessionId, handle)
  }

  async dispose(): Promise<void> {
    for (const handle of [...this.handles.values()].reverse()) {
      try {
        await handle.dispose()
      } catch {
        // best effort
      }
    }
    this.handles.clear()
  }
}

export function resolveWorkspaceRoot(config: Config, project: string): string {
  const mapped = config.workspace.projectMap[project]
  return resolveRoot(mapped ?? config.workspace.root)
}

/**
 * Context injected when a conversation is opened. Deliberately carries only the
 * project, issue type and id; the agent assembles CODING Action parameters from
 * this context and calls `coding_open_api`.
 */
export function renderIssueContext(input: { project: string; code: number; type: string }): string {
  return [
    `项目名称：${input.project}`,
    `事项类型：${input.type}`,
    `事项 ID：${input.code}`,
    '',
    '请使用 coding_open_api 工具查询该事项的详情、评论与关联，Action 与参数按 CODING OpenAPI 传。',
  ].join('\n')
}

/**
 * Create or reuse the single long-lived conversation for one issue. Reopening
 * an issue never creates a second session; a new session is only created when
 * no durable binding exists. There is no demo agent: an unavailable model is
 * reported explicitly instead of fabricating a response.
 */
export async function ensureIssueSession(
  ctx: Context,
  service: CodingService,
  runtime: SessionRuntime,
  config: Config,
  input: { project: string; issueCode: number },
): Promise<{ sessionId: string; created: boolean; issue: { code: number; type: string; title: string } }> {
  const existing = await getBinding(service.kvStore, config.coding.team, input.project, input.issueCode)
  if (existing) {
    // Idempotent: makes sessions created before this workspace hook discoverable.
    await attachToWorkspace(ctx, resolveWorkspaceRoot(config, existing.project), existing.sessionId, false)
    return {
      sessionId: existing.sessionId,
      created: false,
      issue: { code: existing.issueCode, type: existing.issueType, title: existing.title },
    }
  }

  if (config.coding.mode === 'real') {
    const auth = await service.authState()
    if (!auth.configured) {
      throw new CodingError(
        'AUTH_REQUIRED',
        `真实 CODING 模式缺少令牌：请为凭据 ${config.coding.tokenRef} 配置访问令牌。`,
      )
    }
  }

  const detail = (await service.getIssue(input.project, input.issueCode)).value
  const workspaceRoot = resolveWorkspaceRoot(config, input.project)
  const sessionId = `ds-${randomUUID()}`
  const binding: IssueBinding = {
    sessionId,
    team: config.coding.team,
    project: input.project,
    issueCode: detail.code,
    issueType: detail.type,
    title: detail.title,
    updatedAt: Date.now(),
  }

  if (!ctx.agents?.create) {
    throw new CodingError('DSH_UNAVAILABLE', '当前 DSH 未提供 Agent 服务，无法启动真实 Agent')
  }
  const model = requireDefaultModel(ctx)

  let handle: AgentHandle
  try {
    handle = await ctx.agents.create({
      sessionId,
      agentOptions: {
        provider: model.provider,
        model: model.model,
        ...(model.reasoningEffort ? { reasoningEffort: model.reasoningEffort } : {}),
      },
      meta: { cwd: workspaceRoot },
    })
  } catch (error) {
    throw new CodingError(
      'DSH_UNAVAILABLE',
      `无法创建 Agent 会话：${errorMessage(error)}。请在 DSH 中配置可用模型后重试。`,
    )
  }

  runtime.track(sessionId, handle)
  try {
    await attachToWorkspace(ctx, workspaceRoot, sessionId, true)
    await putBinding(service.kvStore, binding)
    handle.agent.inject(
      makeUserMessage(renderIssueContext({ project: input.project, code: detail.code, type: detail.type })),
    )
  } catch (error) {
    await service.kvStore.delete(bindingKey(config.coding.team, input.project, input.issueCode))
    await service.kvStore.delete(sessionBindingKey(sessionId))
    await handle.dispose().catch(() => undefined)
    throw new CodingError('DSH_UNAVAILABLE', `Agent 会话已创建但注入事项上下文失败：${errorMessage(error)}`)
  }

  return {
    sessionId,
    created: true,
    issue: { code: detail.code, type: detail.type, title: detail.title },
  }
}

interface WorkspaceHandle {
  attachSession(sessionId: string): Promise<void>
}

interface WorkspaceRegistryLike {
  create(path: string, title?: string): Promise<WorkspaceHandle>
}

/**
 * Attach the conversation to a DSH workspace so the web UI can list and open
 * it. `attachSession` re-validates the session header cwd, so the agent must
 * have been created with the same resolved workspace root.
 */
async function attachToWorkspace(
  ctx: Context,
  path: string,
  sessionId: string,
  required: boolean,
): Promise<void> {
  const registry = ctx.get<WorkspaceRegistryLike>('workspaceRegistry')
  if (!registry?.create) return
  try {
    const workspace = await registry.create(path)
    await workspace.attachSession(sessionId)
  } catch (error) {
    if (required) {
      throw new CodingError('DSH_UNAVAILABLE', `无法将会话加入 DSH 工作区：${errorMessage(error)}`)
    }
  }
}

/**
 * Creating an Agent succeeds even when no model route is selected; the turn
 * only fails later. Check the durable default selection first so the API
 * returns a synchronous, actionable error instead of a fake success.
 */
function requireDefaultModel(ctx: Context): { provider: string; model: string; reasoningEffort?: string } {
  const service = ctx.get?.<{
    currentSelection(): { provider?: string; model?: string; reasoningEffort?: string } | undefined
  }>('agentDefaultModel')
  const selection = service?.currentSelection?.()
  if (!selection?.provider || !selection?.model) {
    throw new CodingError(
      'DSH_UNAVAILABLE',
      '未配置模型：请先在 DSH 设置中选择 provider/model，再打开对话。',
    )
  }
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
  }
}

function errorMessage(error: unknown): string {
  return String((error as Error)?.message ?? error)
}
