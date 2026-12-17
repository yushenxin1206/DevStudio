import { ApiError, api, type IssueSessionView } from './api.js'

/**
 * Session → issue binding, shared by every composer action.
 *
 * The Host answers `null` for a conversation that was never opened from
 * DevStudio. Each Session is read once: moving between conversations must not
 * re-request the same binding, and the actions mounted together in one composer
 * share the single in-flight read. `undefined` means "not read yet", while
 * `null` is the settled answer for a plain conversation.
 */
type SessionBinding = IssueSessionView | null

const bindings = new Map<string, SessionBinding>()
const inflight = new Map<string, Promise<SessionBinding>>()
const sequences = new Map<string, number>()
const listeners = new Set<() => void>()
let sequence = 0

function publish(): void {
  for (const listener of [...listeners]) listener()
}

/** Cached binding, or `undefined` while the Session has never been read. */
export function readSessionBinding(sessionId: string): SessionBinding | undefined {
  return bindings.get(sessionId)
}

export function subscribeSessionBindings(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Read one Session's binding, reusing the cache and any in-flight request.
 * A Host that still answers a plain conversation with 404 is treated as "no
 * binding" instead of a failed read.
 * @param refresh - bypass the cache and read the Host again.
 */
export function ensureSessionBinding(sessionId: string, refresh = false): Promise<SessionBinding> {
  if (!refresh) {
    const cached = bindings.get(sessionId)
    if (cached !== undefined) return Promise.resolve(cached)
    const running = inflight.get(sessionId)
    if (running !== undefined) return running
  }
  const current = ++sequence
  sequences.set(sessionId, current)
  const task = api
    .session(sessionId)
    .then((result) => result.data ?? null)
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') return null
      // A transient failure must not tear down a binding already known.
      return bindings.get(sessionId) ?? null
    })
    .then((binding) => {
      // A newer read (or a clear) wins; a late response must not repopulate it.
      if (sequences.get(sessionId) !== current) return binding
      bindings.set(sessionId, binding)
      publish()
      return binding
    })
    .finally(() => {
      if (inflight.get(sessionId) === task) inflight.delete(sessionId)
    })
  inflight.set(sessionId, task)
  return task
}

/**
 * Drop every cached binding. A hand-off moves the issue to a new Session and
 * clears the old one, so both conversations must re-read instead of trusting
 * what the composer showed before.
 */
export function clearSessionBindings(): void {
  // Invalidate in-flight reads too, so a late response cannot restore the cache.
  sequence += 1
  sequences.clear()
  if (bindings.size === 0) return
  bindings.clear()
  publish()
}

/** Re-read one Session now, e.g. the conversation that just adopted the issue. */
export function refreshSessionBinding(sessionId: string): Promise<SessionBinding> {
  bindings.delete(sessionId)
  publish()
  return ensureSessionBinding(sessionId, true)
}
