import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, api } from './api.js'
import {
  ignoreScopeOffer,
  pendingScopeOffer,
  rememberScopeHandoff,
  subscribeScopeOffer,
} from './handoff.js'
import { clearSessionBindings, refreshSessionBinding } from './sessionBinding.js'
import { templateCss } from './styles.js'

interface PromptProps {
  sessionId?: string
}

/**
 * One gated question over the conversation: "continue PROJ#123 here?" — or the
 * same question for an iteration conversation.
 *
 * It appears only in the blank conversation a Workspace switch opened while the
 * scope's own conversation was still unsent — the Host never says whether that
 * switch meant "carry the scope here", so this is where a person decides. Issues
 * and iterations ask identically: accepting hands over the binding, the title
 * and the prompt section, and nothing is written before that answer. The Host's
 * own `Modal` is reused, so the page is masked, focus stays inside the dialog
 * and Escape means "忽略": the composer cannot be used until this is answered.
 * Ignoring keeps that conversation quiet for the rest of the hand-off.
 */
export function SessionHandoff(props: PromptProps) {
  const offer = useSyncExternalStore(subscribeScopeOffer, pendingScopeOffer, pendingScopeOffer)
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
      .adoptSession(current.sessionId, current.scope)
      .then((result) => {
        rememberScopeHandoff({
          sessionId: result.data.sessionId,
          scope: current.scope,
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
        setError(reason instanceof ApiError ? reason.message : '无法把当前范围关联到这个会话')
      })
      .finally(() => setBusy(false))
  }

  if (current === undefined) return null

  const headline = current.title === '' ? '继续当前范围？' : `继续「${current.title}」？`

  return (
    <Modal
      open
      onClose={() => ignoreScopeOffer()}
      title={headline}
      closeLabel="忽略"
      description="继续基于该范围进行对话，这个会话将接管它的上下文。"
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={() => ignoreScopeOffer()}>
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
