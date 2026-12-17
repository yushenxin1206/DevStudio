import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  templatesForIssueType,
  type InstructionTemplate,
  type InstructionTemplateMap,
} from '../defaults.js'
import { api, type IssueSessionView } from './api.js'
import { pendingIssueOffer, subscribeIssueOffer } from './handoff.js'
import { templateCss } from './styles.js'

interface TemplateProps {
  sessionId?: string
  inputActions?: { setDraft(text: string): void }
}

const TYPE_LABELS: Record<string, string> = {
  DEFECT: '缺陷',
  REQUIREMENT: '需求',
  MISSION: '任务',
  EPIC: '史诗',
  SUB_TASK: '子任务',
}

const MENU_WIDTH = 320
const MENU_GAP = 8
const VIEWPORT_EDGE = 8

/**
 * Compact template menu rendered in `conversation.input.left`. It only appears
 * for sessions bound to a DevStudio issue, and replaces `{code}`, `{type}` and
 * `{title}` before filling the native composer draft.
 */
export function IssueTemplates(props: TemplateProps) {
  const [binding, setBinding] = useState<IssueSessionView | null>(null)
  const [templates, setTemplates] = useState<InstructionTemplateMap | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const containerRef = useRef<HTMLSpanElement | null>(null)
  // Accepting a hand-off binds this very conversation after it mounted, so the
  // menu must re-read the binding when an offer goes away instead of waiting
  // for the next Session change.
  const offer = useSyncExternalStore(subscribeIssueOffer, pendingIssueOffer, pendingIssueOffer)

  useEffect(() => {
    let cancelled = false
    if (!props.sessionId) {
      setBinding(null)
      setTemplates(null)
      return
    }
    api
      .session(props.sessionId)
      .then((result) => {
        if (!cancelled) setBinding(result.data)
      })
      .catch(() => {
        if (!cancelled) setBinding(null)
      })
    api
      .templates()
      .then((result) => {
        if (!cancelled) setTemplates(result.data)
      })
      .catch(() => {
        if (!cancelled) setTemplates(null)
      })
    return () => {
      cancelled = true
    }
  }, [props.sessionId, offer])

  // Re-read the templates each time the menu opens so a config-page save is
  // reflected without reloading the chat.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    api
      .templates()
      .then((result) => {
        if (!cancelled) setTemplates(result.data)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  // The composer toolbar sets `container-type`, which makes it the containing
  // block for fixed-position descendants. Anchor the menu inside our own
  // `position: relative` wrapper and clamp it to the viewport instead of
  // computing viewport coordinates for a `position: fixed` box.
  const placeMenu = useCallback(() => {
    const button = buttonRef.current
    const container = containerRef.current
    if (!button || !container) return
    const buttonRect = button.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const width = Math.min(MENU_WIDTH, Math.max(0, window.innerWidth - VIEWPORT_EDGE * 2))
    const anchored = buttonRect.left - containerRect.left
    // Open rightwards from the button; when that would leave the viewport,
    // align the menu's right edge with the button instead.
    const overflowRight = buttonRect.left + width + VIEWPORT_EDGE > window.innerWidth
    const left = overflowRight ? anchored + buttonRect.width - width : anchored
    const minLeft = VIEWPORT_EDGE - containerRect.left
    const maxLeft = window.innerWidth - VIEWPORT_EDGE - width - containerRect.left
    setPos({
      left: Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft)),
      bottom: containerRect.bottom - buttonRect.top + MENU_GAP,
      width,
    })
  }, [])

  useEffect(() => {
    if (!open) return
    const resize = () => placeMenu()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [open, placeMenu])

  if (!binding) return null

  const list = templates ? templatesForIssueType(templates, binding.issueType) : []
  const typeLabel = TYPE_LABELS[binding.issueType] ?? binding.issueType

  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    placeMenu()
    setOpen(true)
  }

  const fill = (template: InstructionTemplate) => {
    const text = template.text
      .replace(/\{code\}/g, String(binding.issueCode))
      .replace(/\{type\}/g, typeLabel)
      .replace(/\{title\}/g, binding.title)
    props.inputActions?.setDraft(text)
    setOpen(false)
  }

  return (
    <span ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <style>{templateCss}</style>
      <button
        ref={buttonRef}
        type="button"
        className="devstudio-template-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${typeLabel}常用指令`}
        onClick={toggle}
      >
        指令模板
        <span style={{ fontSize: 9, opacity: 0.7 }}>▾</span>
      </button>
      {open && pos ? (
        <div
          className="devstudio-template-menu"
          style={{ left: pos.left, bottom: pos.bottom, width: pos.width }}
          role="menu"
          aria-label="常用指令模板"
        >
          <div className="devstudio-template-head">{typeLabel} · #{binding.issueCode}</div>
          {list.map((template, index) => (
            <button
              key={index}
              type="button"
              role="menuitem"
              className="devstudio-template-item"
              onClick={() => fill(template)}
            >
              {template.label}
            </button>
          ))}
          {list.length === 0 ? (
            <div className="devstudio-template-empty">当前类型还没有配置指令模板</div>
          ) : null}
        </div>
      ) : null}
    </span>
  )
}
