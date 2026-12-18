import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceCss } from '../src/client/styles.ts'

/** Return the declaration block of one top-level `.ds-md-lightbox*` rule. */
function rule(selector) {
  const match = new RegExp(`\\n${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(workspaceCss)
  assert.ok(match, `missing rule ${selector}`)
  return match[1]
}

// The Host paints window buttons natively (macOS traffic lights, the Windows
// caption overlay) and publishes that strip as --dsh-frame-chrome-top. No page
// layer can cover them, so the preview must keep its paint and controls below
// that strip instead of stacking z-index at the shell.
test('lightbox keeps its click shield over the whole window', () => {
  const root = rule('.ds-md-lightbox')

  assert.match(root, /position: fixed;/)
  assert.match(root, /inset: 0;/)
  assert.match(root, /-webkit-app-region: no-drag;/)
  assert.doesNotMatch(root, /background:|backdrop-filter:/)
})

test('lightbox paints only below the native window caption strip', () => {
  const mask = rule('.ds-md-lightbox-mask')

  assert.match(mask, /inset: var\(--dsh-frame-chrome-top, 0px\) 0 0;/)
  assert.match(mask, /background: rgba\(8, 10, 14, \.82\);/)
})

test('lightbox preview stays inside the painted area', () => {
  const stage = rule('.ds-md-lightbox-stage')

  assert.match(stage, /inset: var\(--dsh-frame-chrome-top, 0px\) 0 0;/)
  assert.match(stage, /display: flex;/)
})

test('lightbox close control clears the Host window controls', () => {
  const close = rule('.ds-md-lightbox-close')

  assert.match(close, /top: max\(18px, var\(--dsh-frame-overlay-top, 18px\)\);/)
})
