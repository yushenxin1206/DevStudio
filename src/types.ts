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

export interface UserMessage {
  id: string
  role: 'user'
  content: ContentBlock[]
  source: { kind: 'user' }
}

export interface Agent {
  id: string
  followup(message: UserMessage): void
  steer(message: UserMessage): void
  inject(message: UserMessage): void
}

export interface AgentHandle {
  agent: Agent
  dispose(): Promise<void>
}

export interface ToolRunContext {
  signal?: AbortSignal
  agent?: Agent
}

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
  register(
    route:
      | {
          kind: 'exact' | 'prefix'
          path: string
          resource: (request: Request) => Promise<Response>
        }
      | {
          kind: 'exact' | 'prefix'
          path: string
          handler: (request: any, response: any) => void | Promise<void>
        },
  ): unknown
}

export interface ConnectionLike {
  /** Returns 401/403 when the browser request may not proceed. */
  requestRejection(request: { headers: unknown }): number | undefined
}

export interface Context {
  tools: { register(definition: ToolDefinitionLike, options?: unknown): unknown }
  agents: {
    create(options: unknown): Promise<AgentHandle>
    resume(options: unknown): Promise<AgentHandle>
    get(id: string): Agent | undefined
  }
  sessions: unknown
  commands: { register(definition: unknown): unknown }
  skills: { register(definition: unknown): unknown }
  approval: { request(request: unknown): Promise<string> }
  sandbox: unknown
  credentials?: CredentialProviderLike
  storage: unknown
  webServer: WebServerLike
  connection?: ConnectionLike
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
