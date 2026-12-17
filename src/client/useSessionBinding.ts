import { useEffect, useSyncExternalStore } from 'react'
import type { IssueSessionView } from './api.js'
import {
  ensureSessionBinding,
  readSessionBinding,
  subscribeSessionBindings,
} from './sessionBinding.js'

/**
 * The issue binding of one composer Session, from the shared module cache.
 * Returns `undefined` until the Host answers and `null` for a plain session.
 */
export function useSessionBinding(sessionId?: string): IssueSessionView | null | undefined {
  const snapshot = () => (sessionId ? readSessionBinding(sessionId) : null)
  const binding = useSyncExternalStore(subscribeSessionBindings, snapshot, snapshot)

  useEffect(() => {
    if (!sessionId) return
    void ensureSessionBinding(sessionId)
  }, [sessionId])

  return binding
}
