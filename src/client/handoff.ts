/**
 * The scope conversation the DevStudio panel handed to the native chat, and the
 * conversations a Workspace switch opened while it was still there.
 *
 * DSH never moves a Session between Workspaces: the hero's Workspace chip asks
 * `sessions.create`, which reuses a blank member of the target Workspace or
 * mints a brand-new Session id, so the conversation that continues after the
 * pick is a different Session than the one this plugin opened. Nothing in it
 * records the old one — no parent, no inherited events — and the Host exposes
 * no navigation event for the switch, so this client cannot know whether the
 * pick meant "continue this scope there" or "start something new".
 *
 * It therefore stops guessing: leaving the scope conversation for a blank
 * conversation records an *offer*, and a dialog over that new conversation
 * asks whether to continue with it. Only a person decides. Issues and
 * iterations go through the same record, because the decision is identical.
 */
import type { SessionScope } from '../domain.js'

export interface ScopeHandoff {
  readonly sessionId: string
  readonly scope: SessionScope
  /** The scope's own title, shown to the person when the offer is made. */
  readonly title: string
}

/** The blank conversation a Workspace switch opened while a scope was pending. */
export interface ScopeOffer extends ScopeHandoff {}

let pending: ScopeHandoff | undefined
let offer: ScopeOffer | undefined
/** Blank conversations this scope was carried through, so a second switch still offers. */
let carried: string[] = []
/** Conversations already offered once; a return visit never reopens the prompt. */
let shown = new Set<string>()
/** Conversations the user dismissed with "忽略". */
let dismissed = new Set<string>()
const listeners = new Set<() => void>()

function publish(next: ScopeOffer | undefined): void {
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
export function rememberScopeHandoff(handoff: ScopeHandoff): void {
  pending = handoff
  resetTrail()
  publish(undefined)
}

/** Stop following that conversation (it was used, or the scope moved). */
export function forgetScopeHandoff(): void {
  pending = undefined
  resetTrail()
  publish(undefined)
}

/** The conversation currently offered the scope, if any. */
export function pendingScopeOffer(): ScopeOffer | undefined {
  return offer
}

/** Subscribe to offer changes; the composer action re-renders from here. */
export function subscribeScopeOffer(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Drop the current offer without touching the pending hand-off. */
export function clearScopeOffer(): void {
  publish(undefined)
}

/** Dismiss the offer for its own conversation; that switch is not offered again. */
export function ignoreScopeOffer(): void {
  const current = offer
  if (current === undefined) return
  dismissed.add(current.sessionId)
  publish(undefined)
}

/**
 * Read the main-Session change and offer the scope to a blank destination.
 *
 * Only a move away from the conversation the scope sits on counts: that is the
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
  // Leaving the scope conversation after it started a turn ends the hand-off:
  // the scope is no longer pre-send. Leaving a blank stop that has since been
  // used is not a hand-off either, but the scope conversation itself is still
  // unsent, so only this one stop is retired.
  if (blankOf(from) === false) {
    if (from === handoff.sessionId) {
      forgetScopeHandoff()
      return
    }
    carried = carried.filter((sessionId) => sessionId !== from)
    publish(undefined)
    return
  }
  // Back on the scope conversation itself: there is nothing to hand over.
  if (to === handoff.sessionId) {
    publish(undefined)
    return
  }
  // A conversation with content of its own is never this scope.
  if (blankOf(to) === false) return
  if (!carried.includes(to)) carried.push(to)
  // One prompt per conversation: a return visit after "忽略" — or after the
  // person simply moved on — stays quiet until the scope moves again.
  if (shown.has(to) || dismissed.has(to)) {
    publish(undefined)
    return
  }
  shown.add(to)
  publish({
    sessionId: to,
    scope: handoff.scope,
    title: handoff.title,
  })
}

/**
 * Drop what the log already settled: a scope conversation that started a turn
 * stops following, and an offer whose Session started one stops offering.
 * @param blankOf - host `blank` flag of one Session, or undefined while unknown.
 */
export function dropUsedHandoff(blankOf: (sessionId: string) => boolean | undefined): void {
  if (pending !== undefined && blankOf(pending.sessionId) === false) {
    forgetScopeHandoff()
    return
  }
  if (offer !== undefined && blankOf(offer.sessionId) === false) publish(undefined)
}
