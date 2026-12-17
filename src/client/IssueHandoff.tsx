import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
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
 * One gated question over the conversation: "continue PROJ#123 here?".
 *
 * It appears only in the blank conversation a Workspace switch opened while
 * the issue's own conversation was still unsent — the Host never says whether
 * that switch meant "carry the issue here", so this is where a person decides.
 * The Host's own `Modal` is reused, so the page is masked, focus stays inside
 * the dialog and Escape means "忽略": the composer cannot be used until this
 * is answered. Ignoring keeps that conversation quiet for the rest of the
 * hand-off.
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
          title: current.title,
        })
        // The move renames this conversation and unbinds the one it left, so
        // both composer actions must stop trusting the binding they cached.
        clearSessionBindings()
        void refreshSessionBinding(result.data.sessionId)
      })
      .catch((reason: unknown) => {
        // The Host refuses a conversation that already started, or one it no
        // longer holds. Keep the dialog open with its own words and let the
        // person answer with 忽略.
        setError(reason instanceof ApiError ? reason.message : '无法把事项关联到这个会话')
      })
      .finally(() => setBusy(false))
  }

  if (current === undefined) return null

  const headline = current.title === '' ? '继续当前事项？' : `继续「${current.title}」？`

  return (
    <Modal
      open
      onClose={() => ignoreIssueOffer()}
      title={headline}
      closeLabel="忽略"
      description="继续基于该事项进行对话。"
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={() => ignoreIssueOffer()}>
            忽略
          </Button>
          <Button variant="primary" disabled={busy} onClick={accept}>
            继续
          </Button>
        </>
      )}
    >
      <style>{templateCss}</style>
      {error !== null ? <div className="devstudio-handoff-error">{error}</div> : null}
    </Modal>
  )
}
