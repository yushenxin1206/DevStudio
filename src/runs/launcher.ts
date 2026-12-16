import { randomUUID } from 'node:crypto'
import type { Config } from '../config.js'
import type { IssueBinding, IssueDetail } from '../domain.js'
import { CodingError } from '../coding/errors.js'
import { resolveRoot } from '../paths.js'
import type { Agent, AgentHandle, Context, PromptRegistryLike, SessionTitleServiceLike, UserMessage } from '../types.js'
import { bindingKey, getBinding, getBindingBySession, putBinding, sessionBindingKey } from './bindings.js'
import type { CodingService } from '../service.js'

/**
 * Model-facing context for an opened issue, attributed to this plugin instead
 * of the human. DSH accepts any producer-declared `source.kind` on a user-role
 * message, and the web client renders such a message as a context row; only
 * `{ kind: 'user' }` is presented as the person's own prompt.
 */
export function makeContextMessage(text: string): UserMessage {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: {
      kind: 'devstudio',
      form: 'snapshot',
      sections: [{ name: 'devstudio', text }],
    },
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
 * Session title of one issue conversation: the issue identity in the repo's
 * `[project#code]` form, then the issue's own title unchanged, so the host's
 * session list reads like the issue it belongs to.
 */
export function issueSessionTitle(project: string, code: number, title: string): string {
  return `[${project}#${code}] ${title}`
}

/**
 * Name the conversation after its issue. Best effort: the title is only a
 * label in the host session list, so a deployment without the session-title
 * service, or a rejected rename, must not fail the conversation just opened.
 * The accepted title is pinned against automatic generation.
 * @returns false when the deployment exposes no session-title service.
 */
export function applyIssueTitle(
  ctx: Context,
  agent: Agent,
  issue: { project: string; issueCode: number; title: string },
  logger?: { warn(...args: unknown[]): void },
): boolean {
  let titles: SessionTitleServiceLike | undefined
  try {
    titles = ctx.get<SessionTitleServiceLike>('sessionTitle')
  } catch {
    return false
  }
  if (typeof titles?.rename !== 'function' || agent.session === undefined) return false
  try {
    titles.rename(agent.session, issueSessionTitle(issue.project, issue.issueCode, issue.title))
    return true
  } catch (error) {
    logger?.warn('session title rename failed', { error: String((error as Error)?.message ?? error) })
    return false
  }
}

/**
 * Context for an opened issue. Facts only — project, type and id. The issue
 * panel already shows the details, so nothing here asks the model to fetch
 * anything; it calls `coding_open_api` only when a task needs them.
 */
export function renderIssueContext(input: { project: string; code: number; type: string }): string {
  return [
    'The current CODING issue is as follows:',
    `Project name: ${input.project}`,
    `Issue type: ${input.type}`,
    `Issue code: ${input.code}`,
  ].join('\n')
}

export const ISSUE_CONTEXT_SECTION = 'devstudio.issue-context'

/**
 * Register the facts as a system-prompt section scoped to one agent, so they
 * reach the model without appearing in the transcript or waking a turn.
 * @returns false when the deployment exposes no system-prompt registry.
 */
export function registerIssuePrompt(agent: Agent, text: string): boolean {
  const prompt = agent.ctx?.get<PromptRegistryLike>('systemPrompt')
  if (!prompt?.section) return false
  prompt.section({ name: ISSUE_CONTEXT_SECTION, order: 905, text })
  return true
}

/**
 * Re-register the facts whenever the host materializes a bound session in a new
 * agent (resume, clear, compaction): prompt sections are process-local, and a
 * freshly created agent has no binding yet, so that path registers directly.
 * The title is re-applied here too, so reopening an older conversation or an
 * issue retitled in CODING converges on the same name.
 */
export function registerIssueContextOnAgentCreate(
  ctx: Context,
  service: CodingService,
  logger?: { warn(...args: unknown[]): void },
): void {
  ctx.on?.('agent/created', async (payload: { agent?: Agent }) => {
    try {
      const agent = payload?.agent
      const sessionId = agent?.session?.id
      if (agent === undefined || typeof sessionId !== 'string' || sessionId === '') return
      const binding = await getBindingBySession(service.kvStore, sessionId)
      if (!binding) return
      registerIssuePrompt(
        agent,
        renderIssueContext({ project: binding.project, code: binding.issueCode, type: binding.issueType }),
      )
      applyIssueTitle(ctx, agent, binding, logger)
    } catch (error) {
      logger?.warn('issue context registration failed', { error: String((error as Error)?.message ?? error) })
    }
  })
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
  logger?: { warn(...args: unknown[]): void },
): Promise<{ sessionId: string; created: boolean; issue: { code: number; type: string; title: string } }> {
  const existing = await getBinding(service.kvStore, config.coding.team, input.project, input.issueCode)
  if (existing) {
    // Idempotent: makes sessions created before this workspace hook discoverable.
    await attachToWorkspace(ctx, resolveWorkspaceRoot(config, existing.project), existing.sessionId, false)
    // A conversation that is already live keeps its name in step with the issue
    // without waiting for the next resume.
    const live = ctx.agents?.get?.(existing.sessionId)
    if (live) applyIssueTitle(ctx, live, existing, logger)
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
  const composition = await composeDefaultPreset(ctx, logger)

  let handle: AgentHandle
  try {
    handle = await ctx.agents.create({
      sessionId,
      agentOptions: {
        provider: model.provider,
        model: model.model,
        ...(model.reasoningEffort ? { reasoningEffort: model.reasoningEffort } : {}),
      },
      meta: {
        cwd: workspaceRoot,
        ...(composition === undefined ? {} : { agentPreset: composition.agentPreset }),
      },
      ...(composition === undefined ? {} : { setup: composition.setup }),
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
    applyIssueTitle(ctx, handle.agent, binding, logger)
    const facts = renderIssueContext({ project: input.project, code: detail.code, type: detail.type })
    // Preferred: a per-agent prompt section, invisible to the transcript. Only a
    // host without a prompt registry falls back to a sourced context message.
    if (!registerIssuePrompt(handle.agent, facts)) handle.agent.inject(makeContextMessage(facts))
  } catch (error) {
    await service.kvStore.delete(bindingKey(config.coding.team, input.project, input.issueCode))
    await service.kvStore.delete(sessionBindingKey(sessionId))
    await handle.dispose().catch(() => undefined)
    throw new CodingError('DSH_UNAVAILABLE', `Agent 会话已创建但写入事项上下文失败：${errorMessage(error)}`)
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

/**
 * Host agent-preset registry seam (`@deepseek-ai/dsh-agent-preset-registry`).
 *
 * The Web/desktop entry point creates a session by resolving a preset and
 * mounting it in `ctx.agents.create({ setup })`; the mount is what puts
 * `skill-filesystem`, `tool-skill`, shell/file tools, and prompt sections into
 * that agent's scope. `ctx.agents.create` alone starts a preset-free agent.
 */
interface AgentPresetRegistryLike {
  resolve(id?: string): Promise<{ id: string }>
  mount(agentCtx: unknown, id?: string): Promise<{ id: string }>
}

/**
 * Resolve the host's default preset and build the setup callback that binds a
 * newly created agent to it. Returns undefined when the deployment has no preset
 * registry, or when the default preset cannot be resolved (the caller still
 * creates a working, if tool-limited, session and the failure is logged).
 */
async function composeDefaultPreset(
  ctx: Context,
  logger?: { warn(...args: unknown[]): void },
): Promise<{ agentPreset: string; setup: (agentCtx: unknown) => Promise<void> } | undefined> {
  const presets = ctx.get<AgentPresetRegistryLike>('agentPresets')
  if (typeof presets?.mount !== 'function' || typeof presets.resolve !== 'function') return undefined
  try {
    const { id } = await presets.resolve()
    return {
      agentPreset: id,
      setup: async (agentCtx) => { await presets.mount(agentCtx, id) },
    }
  } catch (error) {
    logger?.warn('default agent preset unavailable; the session will start without preset tools', {
      error: String((error as Error)?.message ?? error),
    })
    return undefined
  }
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
