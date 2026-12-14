import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type IssueSessionView } from './api.js'
import { templateCss } from './styles.js'

interface TemplateProps {
  sessionId?: string
  inputActions?: { setDraft(text: string): void }
}

interface Template {
  label: string
  text: string
}

const TYPE_LABELS: Record<string, string> = {
  DEFECT: '缺陷',
  REQUIREMENT: '需求',
  MISSION: '任务',
  EPIC: '史诗',
  SUB_TASK: '子任务',
}

const TEMPLATES: Record<string, Template[]> = {
  DEFECT: [
    { label: '分析根因', text: '请查询事项 #{code}（{type}）的详情、评论和关联，分析根因、复现条件与影响范围，并给出修复建议。' },
    { label: '生成回归用例', text: '请为事项 #{code}（{type}）生成回归测试用例，覆盖异常与边界场景。' },
    { label: '汇总当前进展', text: '请汇总事项 #{code}「{title}」的描述与评论，列出待确认问题和下一步行动。' },
  ],
  REQUIREMENT: [
    { label: '梳理验收标准', text: '请查询事项 #{code}（{type}）的详情与评论，梳理验收标准、边界条件和待确认问题。' },
    { label: '生成测试用例', text: '请为事项 #{code}（{type}）生成测试用例，包含前置条件、操作步骤和预期结果。' },
    { label: '评估改动范围', text: '请评估事项 #{code}「{title}」的改动范围、风险和回归点。' },
  ],
  MISSION: [
    { label: '拆解执行步骤', text: '请查询事项 #{code}（{type}）的详情，拆解执行步骤、依赖和风险。' },
    { label: '检查完成情况', text: '请检查事项 #{code}「{title}」的当前进展，指出阻塞项和下一步。' },
  ],
  EPIC: [
    { label: '梳理子事项', text: '请查询事项 #{code}（{type}）的详情与关联，梳理子事项和整体进展。' },
  ],
  SUB_TASK: [
    { label: '检查执行步骤', text: '请查询事项 #{code}（{type}）的详情，检查执行步骤和阻塞项。' },
  ],
}

const DEFAULT_TEMPLATES: Template[] = [
  { label: '总结事项', text: '请查询事项 #{code} 的详情、评论和关联，总结当前状态和下一步。' },
]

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
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const containerRef = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!props.sessionId) {
      setBinding(null)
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
    return () => {
      cancelled = true
    }
  }, [props.sessionId])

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

  const type = binding.issueType in TEMPLATES ? binding.issueType : 'DEFAULT'
  const templates = TEMPLATES[type] ?? DEFAULT_TEMPLATES
  const typeLabel = TYPE_LABELS[binding.issueType] ?? binding.issueType

  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    placeMenu()
    setOpen(true)
  }

  const fill = (template: Template) => {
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
          {templates.map((template) => (
            <button
              key={template.label}
              type="button"
              role="menuitem"
              className="devstudio-template-item"
              onClick={() => fill(template)}
            >
              {template.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  )
}
