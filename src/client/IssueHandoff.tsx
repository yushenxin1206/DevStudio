import { useState, useSyncExternalStore } from 'react'
import { ApiError, api } from './api.js'
import {
  clearIssueOffer,
  pendingIssueOffer,
  rememberIssueHandoff,
  subscribeIssueOffer,
} from './handoff.js'
import { clearSessionBindings, refreshSessionBinding } from './sessionBinding.js'
import { templateCss } from './styles.js'

interface HandoffProps {
  sessionId?: string
}

/**
 * One explicit action in the composer: "continue PROJ#123 here".
 *
 * It appears only in the blank conversation a Workspace switch opened while
 * the issue's own conversation was still unsent — the Host never says whether
 * that switch meant "carry the issue here", so this is where a person decides.
 * Clicking it asks the Host to move the binding, the title and the issue facts;
 * the Session must have started no turn, which the Host enforces again.
 */
export function IssueHandoff(props: HandoffProps) {
  const offer = useSyncExternalStore(subscribeIssueOffer, pendingIssueOffer, pendingIssueOffer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!props.sessionId || offer === undefined || offer.sessionId !== props.sessionId) return null

  const accept = (): void => {
    if (busy) return
    setBusy(true)
    setError(null)
    api
      .adoptSession(offer.sessionId, offer.project, offer.issueCode)
      .then((result) => {
        rememberIssueHandoff({
          sessionId: result.data.sessionId,
          project: offer.project,
          issueCode: offer.issueCode,
        })
        // The issue now belongs to this conversation and no longer to the one
        // it was opened from, so neither composer may keep the old answer.
        clearSessionBindings()
        void refreshSessionBinding(offer.sessionId)
      })
      .catch((reason: unknown) => {
        setError(reason instanceof ApiError ? reason.message : '无法把事项关联到这个会话')
        // A conversation the Host refuses to adopt will keep refusing; stop
        // offering it instead of leaving a button that cannot work.
        if (reason instanceof ApiError && reason.code === 'INVALID_ARGUMENT') clearIssueOffer()
      })
      .finally(() => setBusy(false))
  }

  return (
    <span className="devstudio-handoff">
      <style>{templateCss}</style>
      <button
        type="button"
        className="devstudio-handoff-btn"
        disabled={busy}
        title="把这个会话关联到刚打开的事项：改名并加入事项上下文"
        onClick={accept}
      >
        {busy ? '关联中…' : `继续 ${offer.project}#${offer.issueCode}`}
      </button>
      {error !== null ? <span className="devstudio-handoff-error">{error}</span> : null}
    </span>
  )
}
