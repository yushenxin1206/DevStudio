import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, api } from './api.js'
import {
  ignoreIssueOffer,
  pendingIssueOffer,
  rememberIssueHandoff,
  subscribeIssueOffer,
} from './handoff.js'
import { clearSessionBindings, refreshSessionBinding } from './sessionBinding.js'
import { templateCss } from './styles.js'

interface PromptProps {
  sessionId?: string
}

/**
 * One explicit prompt above the composer: "continue PROJ#123 here".
 *
 * It appears only in the blank conversation a Workspace switch opened while
 * the issue's own conversation was still unsent — the Host never says whether
 * that switch meant "carry the issue here", so this is where a person decides.
 * It lives in the composer dock, so it takes its own row instead of covering
 * the editor: typing and sending keep working while it is on screen. Ignoring
 * it keeps that conversation quiet for the rest of the hand-off.
 */
export function IssueHandoff(props: PromptProps) {
  const offer = useSyncExternalStore(subscribeIssueOffer, pendingIssueOffer, pendingIssueOffer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = props.sessionId !== undefined && offer !== undefined && offer.sessionId === props.sessionId

  // A different conversation means a different prompt: drop the old outcome.
  useEffect(() => {
    setBusy(false)
    setError(null)
  }, [offer?.sessionId])

  const current = active ? offer : undefined

  const accept = (): void => {
    if (busy || current === undefined) return
    setBusy(true)
    setError(null)
    api
      .adoptSession(current.sessionId, current.project, current.issueCode)
      .then((result) => {
        rememberIssueHandoff({
          sessionId: result.data.sessionId,
          project: current.project,
          issueCode: current.issueCode,
        })
        // The move renames this conversation and unbinds the one it left, so
        // both composer actions must stop trusting the binding they cached.
        clearSessionBindings()
        void refreshSessionBinding(result.data.sessionId)
      })
      .catch((reason: unknown) => {
        // The Host refuses a conversation that already started, or one it no
        // longer holds; that refusal is the person's answer too, so say it
        // plainly and leave the prompt where it is.
        setError(reason instanceof ApiError ? reason.message : '无法把事项关联到这个会话')
      })
      .finally(() => setBusy(false))
  }

  if (current === undefined) return null

  return (
    <div
      className="devstudio-handoff-card"
      role="dialog"
      aria-label={`继续 ${current.project}#${current.issueCode}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        ignoreIssueOffer()
      }}
    >
      <style>{templateCss}</style>
      <div className="devstudio-handoff-title">
        继续 {current.project}#{current.issueCode}？
      </div>
      <div className="devstudio-handoff-text">
        这个空白会话会改为该事项的会话：标题随之更新，并带上事项事实与不可信内容声明。
      </div>
      {error !== null ? <div className="devstudio-handoff-error">{error}</div> : null}
      <div className="devstudio-handoff-actions">
        <button type="button" className="devstudio-handoff-btn" disabled={busy} onClick={accept}>
          {busy ? '关联中…' : '继续'}
        </button>
        <button
          type="button"
          className="devstudio-handoff-ignore"
          disabled={busy}
          onClick={() => ignoreIssueOffer()}
        >
          忽略
        </button>
      </div>
    </div>
  )
}
