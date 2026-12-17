/**
 * The issue conversation the DevStudio panel handed to the native chat, and
 * the conversations a Workspace switch opened while the issue was still there.
 *
 * DSH never moves a Session between Workspaces: the hero's Workspace chip asks
 * `sessions.create`, which reuses a blank member of the target Workspace or
 * mints a brand-new Session id, so the conversation that continues after the
 * pick is a different Session than the one this plugin opened. Nothing in it
 * records the old one — no parent, no inherited events — and the Host exposes
 * no navigation event for the switch, so this client cannot know whether the
 * pick meant "continue this issue there" or "start something new".
 *
 * It therefore stops guessing: leaving the issue conversation for a blank
 * conversation records an *offer*, and a dialog over that new conversation
 * asks whether to continue with the issue. Only a person decides.
 */
export interface IssueHandoff {
  readonly sessionId: string
  readonly project: string
  readonly issueCode: number
  /** The issue's own title, shown to the person when the offer is made. */
  readonly title: string
}

/** The blank conversation a Workspace switch opened while an issue was pending. */
export interface IssueOffer {
  readonly sessionId: string
  readonly project: string
  readonly issueCode: number
  readonly title: string
}

let pending: IssueHandoff | undefined
let offer: IssueOffer | undefined
/** Blank conversations this issue was carried through, so a second switch still offers. */
let carried: string[] = []
/** Conversations already offered once; a return visit never reopens the prompt. */
let shown = new Set<string>()
/** Conversations the user dismissed with "忽略". */
let dismissed = new Set<string>()
const listeners = new Set<() => void>()

function publish(next: IssueOffer | undefined): void {
  if (offer === next) return
  offer = next
  for (const listener of [...listeners]) listener()
}

/** Forget every per-session observation of one hand-off. */
function resetTrail(): void {
  carried = []
  shown = new Set()
  dismissed = new Set()
}

/** Remember the conversation the panel opened, until the user leaves it. */
export function rememberIssueHandoff(handoff: IssueHandoff): void {
  pending = handoff
  resetTrail()
  publish(undefined)
}

/** Stop following that conversation (it was used, or the issue moved). */
export function forgetIssueHandoff(): void {
  pending = undefined
  resetTrail()
  publish(undefined)
}

/** The conversation currently offered the issue, if any. */
export function pendingIssueOffer(): IssueOffer | undefined {
  return offer
}

/** Subscribe to offer changes; the composer action re-renders from here. */
export function subscribeIssueOffer(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Drop the current offer without touching the pending hand-off. */
export function clearIssueOffer(): void {
  publish(undefined)
}

/** Dismiss the offer for its own conversation; that switch is not offered again. */
export function ignoreIssueOffer(): void {
  const current = offer
  if (current === undefined) return
  dismissed.add(current.sessionId)
  publish(undefined)
}

/**
 * Read the main-Session change and offer the issue to a blank destination.
 *
 * Only a move away from the conversation the issue sits on counts: that is the
 * conversation the panel opened, or a blank one a previous switch opened for
 * it. The left conversation must not have started a turn (`blank`), and the
 * destination must be blank too (an unknown id is a Session the catalog has
 * not listed yet, which is a brand-new blank). Anything else — a conversation
 * of the user's own — is left alone.
 * @param from - main Session before the change.
 * @param to - main Session after the change.
 * @param blankOf - host `blank` flag of one Session, or undefined while unknown.
 */
export function noteMainSessionChange(
  from: string | undefined,
  to: string | undefined,
  blankOf: (sessionId: string) => boolean | undefined,
): void {
  const handoff = pending
  if (handoff === undefined) return
  if (from === undefined || to === undefined || from === to) return
  if (from !== handoff.sessionId && !carried.includes(from)) return
  // Leaving the issue conversation after it started a turn ends the hand-off:
  // the issue is no longer pre-send. Leaving a blank stop that has since been
  // used is not a hand-off either, but the issue conversation itself is still
  // unsent, so only this one stop is retired.
  if (blankOf(from) === false) {
    if (from === handoff.sessionId) {
      forgetIssueHandoff()
      return
    }
    carried = carried.filter((sessionId) => sessionId !== from)
    publish(undefined)
    return
  }
  // Back on the issue conversation itself: there is nothing to hand over.
  if (to === handoff.sessionId) {
    publish(undefined)
    return
  }
  // A conversation with content of its own is never this issue.
  if (blankOf(to) === false) return
  if (!carried.includes(to)) carried.push(to)
  // One prompt per conversation: a return visit after "忽略" — or after the
  // person simply moved on — stays quiet until the issue moves again.
  if (shown.has(to) || dismissed.has(to)) {
    publish(undefined)
    return
  }
  shown.add(to)
  publish({
    sessionId: to,
    project: handoff.project,
    issueCode: handoff.issueCode,
    title: handoff.title,
  })
}

/**
 * Drop what the log already settled: an issue conversation that started a turn
 * stops following, and an offer whose Session started one stops offering.
 * @param blankOf - host `blank` flag of one Session, or undefined while unknown.
 */
export function dropUsedHandoff(blankOf: (sessionId: string) => boolean | undefined): void {
  if (pending !== undefined && blankOf(pending.sessionId) === false) {
    forgetIssueHandoff()
    return
  }
  if (offer !== undefined && blankOf(offer.sessionId) === false) publish(undefined)
}
