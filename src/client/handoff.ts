/**
 * The issue conversation the DevStudio panel just handed to the native chat,
 * and how the next main-Session change was started.
 *
 * DSH never moves a Session between Workspaces. The hero's Workspace chip asks
 * `sessions.create`, which reuses a blank member of the target Workspace or
 * mints a brand-new Session id, so the conversation that continues after the
 * pick is a different Session than the one this plugin opened. Nothing in it
 * records the old one — no parent, no inherited events — so the panel keeps the
 * conversation it opened and lets the main-selection watcher hand the issue over
 * while the picked-up conversation is still brand-new.
 *
 * That watcher cannot tell *why* the selection moved: a blank conversation in
 * another Workspace is also what the sidebar's New Session, its Workspace rows
 * and the shortcuts open. Only the chip hands the conversation's own draft to
 * the Workspace it opens, so the wrapped navigation entry records that one
 * intent and the watcher adopts nothing else.
 */
export interface IssueHandoff {
  readonly sessionId: string
  readonly project: string
  readonly issueCode: number
}

/** Which navigation produced the pending main-Session change. */
export type SessionMoveSource = 'workspace-chip' | 'other'

let pending: IssueHandoff | undefined
let move: { readonly token: number; readonly source: SessionMoveSource } | undefined
let moveToken = 0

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

/**
 * Record which navigation is opening a conversation.
 * @returns the token that identifies it, so a navigation that ends without
 *   selecting anything can drop its own note.
 */
export function noteSessionMove(source: SessionMoveSource): number {
  moveToken += 1
  move = { token: moveToken, source }
  return moveToken
}

/** Read and consume the pending navigation note. */
export function takeSessionMove(): SessionMoveSource | undefined {
  const current = move
  move = undefined
  return current?.source
}

/** Drop the note of one navigation that produced no selection of its own. */
export function clearSessionMove(token: number): void {
  if (move?.token === token) move = undefined
}
