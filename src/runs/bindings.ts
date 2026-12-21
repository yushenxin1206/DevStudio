import type { IssueBinding, IterationBinding } from '../domain.js'
import type { KV } from '../coding/cache.js'

export function bindingKey(team: string, project: string, issueCode: number): string {
  return `devstudio.binding.issue:${team}:${project}:${issueCode}`
}

export function iterationBindingKey(team: string, project: string, iterationCode: string): string {
  return `devstudio.binding.iteration:${team}:${project}:${iterationCode}`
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

/**
 * What one Session id is bound to. Records written before iterations existed
 * carry no discriminator, so the shape decides: only an iteration binding has
 * `iterationCode`.
 */
export type SessionBinding =
  | (IssueBinding & { kind: 'issue' })
  | (IterationBinding & { kind: 'iteration' })

export async function getBindingBySession(kv: KV, sessionId: string): Promise<SessionBinding | undefined> {
  const record = await kv.get<IssueBinding | IterationBinding>(sessionBindingKey(sessionId))
  if (!record) return undefined
  return 'iterationCode' in record
    ? { ...(record as IterationBinding), kind: 'iteration' }
    : { ...(record as IssueBinding), kind: 'issue' }
}

export async function putBinding(kv: KV, binding: IssueBinding): Promise<void> {
  await kv.set(bindingKey(binding.team, binding.project, binding.issueCode), binding)
  await kv.set(sessionBindingKey(binding.sessionId), binding)
}

export async function putIterationBinding(kv: KV, binding: IterationBinding): Promise<void> {
  await kv.set(iterationBindingKey(binding.team, binding.project, binding.iterationCode), binding)
  await kv.set(sessionBindingKey(binding.sessionId), binding)
}
