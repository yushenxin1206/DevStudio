/**
 * Structural type declarations for the DSH plugin seams we consume.
 *
 * The running profile provides these objects; this package never imports
 * `@deepseek-ai/*` at runtime (see ADR-08 in the plan). Only the shapes we
 * actually call are declared, so API drift is confined to this file plus the
 * three documented adapters (`tools/registry.ts`, `runs/launcher.ts`,
 * `client/index.tsx`).
 */

export interface ContentBlock {
  type: 'text'
  text: string
}

/** One named contribution inside an injected context snapshot. */
export interface ContextSection {
  readonly name: string
  readonly text: string
}

/**
 * Producer-owned attribution for injected context. DSH keeps `kind` for "who
 * produced this" and `form` for "what kind of thing it is"; the web client
 * renders any non-`user` source as a context row instead of a user bubble.
 */
export interface InjectedContextSource {
  readonly kind: 'devstudio'
  readonly form: 'snapshot'
  readonly sections: readonly ContextSection[]
}

export interface UserMessage {
  id: string
  role: 'user'
  content: ContentBlock[]
  source: { kind: 'user' } | InjectedContextSource
}

/**
 * Host system-prompt registry seam. A registration made through an agent's
 * scoped context applies to that agent only and never reaches the transcript.
 */
export interface PromptRegistryLike {
  section(section: { name: string; order: number; text: string }): unknown
}

/**
 * Host session-title registry seam. `rename` appends a `session/title` event
 * with the `user` source, which pins the title so automatic generation stops
 * replacing it; the title never reaches the model.
 */
export interface SessionTitleServiceLike {
  rename(session: unknown, title: string): unknown
  /** Latest accepted title; optional so a deployment without it stays usable. */
  get?(session: unknown): { title?: string; source?: { kind?: string } } | undefined
}

export interface Agent {
  id: string
  /** Live session; `header.cwd` is the workspace the host recorded for it. */
  session?: { id?: string; header?: { cwd?: string } }
  followup(message: UserMessage): void
  steer(message: UserMessage): void
  inject(message: UserMessage): void
  /** Agent-scoped context; services read here are bound to that scope. */
  ctx?: { get<T = unknown>(name: string): T | undefined }
}

/** Host permission preset (`read-only`, `workspace-write`, `danger-full-access`, `auto`, `custom`). */
export interface PermissionPresetsLike {
  current(session: unknown): string
}

export type ApprovalPolicy = 'ask' | 'never'

/** Host approval seam; `overrideOf` returns the session's logged policy. */
export interface ApprovalLike {
  request(request: unknown): Promise<string>
  overrideOf?(session: unknown): ApprovalPolicy | undefined
  config?: { policy?: ApprovalPolicy }
}

export interface AgentHandle {
  agent: Agent
  dispose(): Promise<void>
}

export interface ToolRunContext {
  signal?: AbortSignal
  agent?: Agent
  callId?: string
}

/** Pre-dispatch decision returned by a `tools/pre-execute` listener. */
export type PreToolDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'cancel' }
  | { kind: 'ask'; reason?: string; displayReason?: { readonly en: string; readonly [locale: string]: string } }

export interface ToolDefinitionLike {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: {
    schema: Record<string, unknown>
    render(args: unknown, value: unknown): ContentBlock[]
  }
  execute(args: unknown, exec: ToolRunContext): Promise<unknown>
}

export interface CredentialResolved {
  value?: string
  source?: string
}

export interface CredentialProviderLike {
  resolve(ref: unknown): Promise<CredentialResolved | string | undefined>
  describe(ref: unknown): Promise<unknown>
  set(ref: unknown, value: string): Promise<void>
}

export interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (request: any, response: any) => void | Promise<void>
  }): unknown
}

export interface SkillInvocationPolicyLike {
  modelInvocable: boolean
  userInvocable: boolean
}

export interface SkillSummaryLike {
  name: string
  description: string
  whenToUse?: string
  invocation: SkillInvocationPolicyLike
  source: string
  provider: string
  path?: string
  resourceBase?: { kind: 'directory'; path: string } | { kind: 'url'; url: string } | { kind: 'opaque'; description: string }
}

export interface SkillCandidateLike extends SkillSummaryLike {
  rank: number
  locator: unknown
}

export interface SkillDefinitionLike extends SkillSummaryLike {
  content: string
}

export interface SkillLookupOptionsLike {
  signal?: AbortSignal
}

export interface SkillProviderControlLike {
  signal: AbortSignal
  invalidate(): void
}

export interface SkillProviderLike {
  name: string
  list(options: SkillLookupOptionsLike): Promise<readonly SkillCandidateLike[]>
  get(candidate: SkillCandidateLike, options: SkillLookupOptionsLike): Promise<SkillDefinitionLike | undefined>
}

export interface SkillRegistryLike {
  registerProvider(create: (control: SkillProviderControlLike) => SkillProviderLike): () => void
}

export interface Context {
  tools: {
    register(definition: ToolDefinitionLike): unknown
  }
  agents: {
    create(options: unknown): Promise<AgentHandle>
    resume(options: unknown): Promise<AgentHandle>
    get(id: string): Agent | undefined
  }
  sessions: unknown
  commands: { register(definition: unknown): unknown }
  skills: SkillRegistryLike
  approval: ApprovalLike
  sandbox: unknown
  credentials?: CredentialProviderLike
  storage: unknown
  webServer: WebServerLike
  /** Cordis event listener registration (waterfall capable, event-specific arity). */
  on?(event: string, listener: (...args: any[]) => any): unknown
  /** Cordis synchronous event broadcast. */
  emit?(event: string, ...args: any[]): void
  /** Cordis awaited event broadcast (all listener promises settle). */
  parallel?(event: string, ...args: any[]): Promise<any[]>
  /** Cordis service lookup that does not require declaring the dependency. */
  get<T = unknown>(name: string): T | undefined
  logger?: {
    info(...args: unknown[]): void
    warn(...args: unknown[]): void
    error(...args: unknown[]): void
  }
  effect(fn: () => (() => void) | void): void
}

export interface KVPair<T> {
  value: T
  fetchedAt: number
}
