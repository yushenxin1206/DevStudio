import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { FilterOption } from './store.js'

export interface FilterDropdownProps {
  id: string
  /** Trigger text, derived from the same filter state the request uses. */
  label: string
  /** Label of the first option that clears this filter group. */
  allLabel: string
  active: boolean
  open: boolean
  options: FilterOption[]
  selected: string[]
  onToggle: () => void
  onSelect: (value: string) => void
  onClear: () => void
  onClose: () => void
}

/**
 * One keyboard-accessible multi-select dropdown shared by every issue filter.
 *
 * Open state is owned by the caller (a single `openMenu` value), so opening one
 * dropdown always closes the others. Closing by Escape, outside pointer, blur
 * or "全部" returns focus to the trigger; selecting an option keeps the menu
 * open for multi-select.
 */
export function FilterDropdown(props: FilterDropdownProps) {
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const focusOnOpen = useRef(false)

  const closeAndFocus = () => {
    props.onClose()
    triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!props.open) return
    // Capture phase: the host shell may stop bubbling for its own outside-click
    // handling, which would make a window bubble listener miss the event.
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) props.onClose()
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      props.onClose()
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [props.open, props.onClose])

  useEffect(() => {
    if (!props.open || !focusOnOpen.current) return
    focusOnOpen.current = false
    const first = optionButtons(menuRef.current)[0]
    first?.focus()
  }, [props.open])

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (props.open) {
      const buttons = optionButtons(menuRef.current)
      const target = event.key === 'ArrowUp' ? buttons[buttons.length - 1] : buttons[0]
      target?.focus()
      return
    }
    focusOnOpen.current = true
    props.onToggle()
  }

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = optionButtons(menuRef.current)
    if (buttons.length === 0) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      buttons[(index + 1) % buttons.length]?.focus()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus()
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      buttons[0]?.focus()
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      buttons[buttons.length - 1]?.focus()
      return
    }
    if (event.key === 'Tab') {
      props.onClose()
    }
  }

  return (
    <span
      className="ds-filter"
      ref={wrapRef}
      onBlur={(event) => {
        if (!wrapRef.current?.contains(event.relatedTarget as Node)) props.onClose()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`ds-chip${props.active ? ' is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={props.open}
        aria-controls={`${props.id}-menu`}
        onClick={props.onToggle}
        onKeyDown={handleTriggerKeyDown}
      >
        {props.label}
        <span className="ds-chev" aria-hidden="true">
          ▾
        </span>
      </button>
      {props.open ? (
        <div
          id={`${props.id}-menu`}
          ref={menuRef}
          className="ds-popover"
          role="menu"
          aria-label={props.label}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={props.selected.length === 0}
            className={props.selected.length === 0 ? 'is-on' : undefined}
            onClick={() => {
              props.onClear()
              closeAndFocus()
            }}
          >
            <span className="ds-check" aria-hidden="true">
              {props.selected.length === 0 ? '✓' : ''}
            </span>
            {props.allLabel}
          </button>
          {props.options.map((option) => {
            const checked = props.selected.includes(option.value)
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                className={checked ? 'is-on' : undefined}
                onClick={() => props.onSelect(option.value)}
              >
                <span className="ds-check" aria-hidden="true">
                  {checked ? '✓' : ''}
                </span>
                {option.label}
              </button>
            )
          })}
        </div>
      ) : null}
    </span>
  )
}

function optionButtons(menu: HTMLDivElement | null): HTMLButtonElement[] {
  if (!menu) return []
  return [...menu.querySelectorAll<HTMLButtonElement>('button')]
}
