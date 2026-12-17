/**
 * The issue conversation the DevStudio panel just handed to the native chat.
 *
 * DSH never moves a Session between Workspaces. The hero's Workspace chip asks
 * `sessions.create`, which reuses a blank member of the target Workspace or
 * mints a brand-new Session id, so the conversation that continues after the
 * pick is a different Session than the one this plugin opened. Nothing in it
 * records the old one — no parent, no inherited events — so the panel keeps the
 * conversation it opened and lets the main-selection watcher hand the issue over
 * while the picked-up conversation is still brand-new.
 */
export interface IssueHandoff {
  readonly sessionId: string
  readonly project: string
  readonly issueCode: number
}

let pending: IssueHandoff | undefined

/** Remember the conversation the panel opened, until the user leaves it. */
export function rememberIssueHandoff(handoff: IssueHandoff): void {
  pending = handoff
}

/** The conversation the panel opened, while the issue still belongs to it. */
export function pendingIssueHandoff(): IssueHandoff | undefined {
  return pending
}

/** Stop following that conversation (it was used, or the issue moved). */
export function forgetIssueHandoff(): void {
  pending = undefined
}
