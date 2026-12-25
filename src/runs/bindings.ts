import type { IssueBinding, IterationBinding, SessionScope } from '../domain.js'
import type { KV } from '../coding/cache.js'

export type ScopeBinding = IssueBinding | IterationBinding

export function bindingKey(team: string, project: string, issueCode: number): string {
  return `devstudio.binding.issue:${team}:${project}:${issueCode}`
}

export function iterationBindingKey(team: string, project: string, iterationCode: string): string {
  return `devstudio.binding.iteration:${team}:${project}:${iterationCode}`
}

/** The durable key one scope owns, so a scope never has to know its own kind twice. */
export function scopeBindingKey(team: string, scope: SessionScope): string {
  return scope.kind === 'issue'
    ? bindingKey(team, scope.project, scope.issueCode)
    : iterationBindingKey(team, scope.project, scope.iterationCode)
}

export function sessionBindingKey(sessionId: string): string {
  return `devstudio.binding.session:${sessionId}`
}

export async function getBinding(
  kv: KV,
  team: string,
  project: string,
  issueCode: number,
): Promise<IssueBinding | undefined> {
  return kv.get<IssueBinding>(bindingKey(team, project, issueCode))
}

export async function getIterationBinding(
  kv: KV,
  team: string,
  project: string,
  iterationCode: string,
): Promise<IterationBinding | undefined> {
  return kv.get<IterationBinding>(iterationBindingKey(team, project, iterationCode))
}

export async function getScopeBinding(
  kv: KV,
  team: string,
  scope: SessionScope,
): Promise<ScopeBinding | undefined> {
  return scope.kind === 'issue'
    ? getBinding(kv, team, scope.project, scope.issueCode)
    : getIterationBinding(kv, team, scope.project, scope.iterationCode)
}

/**
 * What one Session id is bound to. Records written before iterations existed
 * carry no discriminator, so the shape decides: only an iteration binding has
 * `iterationCode`.
 */
export type SessionBinding =
  | (IssueBinding & { kind: 'issue' })
  | (IterationBinding & { kind: 'iteration' })

export function asSessionBinding(record: ScopeBinding): SessionBinding {
  return 'iterationCode' in record
    ? { ...record, kind: 'iteration' }
    : { ...record, kind: 'issue' }
}

export async function getBindingBySession(kv: KV, sessionId: string): Promise<SessionBinding | undefined> {
  const record = await kv.get<ScopeBinding>(sessionBindingKey(sessionId))
  return record ? asSessionBinding(record) : undefined
}

export async function putBinding(kv: KV, binding: IssueBinding): Promise<void> {
  await kv.set(bindingKey(binding.team, binding.project, binding.issueCode), binding)
  await kv.set(sessionBindingKey(binding.sessionId), binding)
}

export async function putIterationBinding(kv: KV, binding: IterationBinding): Promise<void> {
  await kv.set(iterationBindingKey(binding.team, binding.project, binding.iterationCode), binding)
  await kv.set(sessionBindingKey(binding.sessionId), binding)
}

/** Store a binding under both its scope key and its session key, whatever it is. */
export async function putScopeBinding(kv: KV, binding: ScopeBinding): Promise<void> {
  if ('iterationCode' in binding) await putIterationBinding(kv, binding)
  else await putBinding(kv, binding)
}
