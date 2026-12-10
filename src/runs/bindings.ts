import type { IssueBinding } from '../domain.js'
import type { KV } from '../coding/cache.js'

export function bindingKey(team: string, project: string, issueCode: number): string {
  return `devstudio.binding.issue:${team}:${project}:${issueCode}`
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

export async function getBindingBySession(kv: KV, sessionId: string): Promise<IssueBinding | undefined> {
  return kv.get<IssueBinding>(sessionBindingKey(sessionId))
}

export async function putBinding(kv: KV, binding: IssueBinding): Promise<void> {
  await kv.set(bindingKey(binding.team, binding.project, binding.issueCode), binding)
  await kv.set(sessionBindingKey(binding.sessionId), binding)
}
