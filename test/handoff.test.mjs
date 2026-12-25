import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearScopeOffer,
  dropUsedHandoff,
  forgetScopeHandoff,
  ignoreScopeOffer,
  noteMainSessionChange,
  pendingScopeOffer,
  rememberScopeHandoff,
  subscribeScopeOffer,
} from '../src/client/handoff.ts'

const ISSUE = {
  sessionId: 'issue-session',
  scope: { kind: 'issue', project: 'proj', issueCode: 7 },
  title: '登录失败',
}

const ITERATION = {
  sessionId: 'iteration-session',
  scope: { kind: 'iteration', project: 'proj', iterationCode: '2026-07' },
  title: '七月冲刺',
}

/** Host `blank` flags for the Sessions a test names; anything else is unlisted. */
function blankMap(flags) {
  return (sessionId) => flags[sessionId]
}

function reset() {
  forgetScopeHandoff()
}

test('a Workspace switch away from the issue conversation offers the blank it opened', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'next-session', blankMap({ 'issue-session': true, 'next-session': true }))
  assert.deepEqual(pendingScopeOffer(), {
    sessionId: 'next-session',
    scope: { kind: 'issue', project: 'proj', issueCode: 7 },
    title: '登录失败',
  })
})

test('an iteration conversation is offered exactly like an issue one', () => {
  reset()
  rememberScopeHandoff(ITERATION)
  noteMainSessionChange(
    'iteration-session',
    'next-session',
    blankMap({ 'iteration-session': true, 'next-session': true }),
  )
  assert.deepEqual(pendingScopeOffer(), {
    sessionId: 'next-session',
    scope: { kind: 'iteration', project: 'proj', iterationCode: '2026-07' },
    title: '七月冲刺',
  })
})

test('an unknown Session id is the brand-new blank a switch creates', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'not-yet-listed', blankMap({ 'issue-session': true }))
  assert.deepEqual(pendingScopeOffer(), {
    sessionId: 'not-yet-listed',
    scope: { kind: 'issue', project: 'proj', issueCode: 7 },
    title: '登录失败',
  })
})

test('a used issue conversation stops offering anything', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'next-session', blankMap({ 'issue-session': false, 'next-session': true }))
  assert.equal(pendingScopeOffer(), undefined)
  // The hand-off itself is dropped too: the issue is no longer pre-send.
  noteMainSessionChange('issue-session', 'other-session', blankMap({ 'issue-session': false, 'other-session': true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('a conversation with content of its own is never offered the issue', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'busy-session', blankMap({ 'issue-session': true, 'busy-session': false }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('leaving an unrelated conversation offers nothing', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('other-session', 'next-session', blankMap({ 'other-session': true, 'next-session': true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('switching Workspace twice offers the latest blank', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'first')
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'second')
  noteMainSessionChange('second', 'third', blankMap({ 'issue-session': true, first: true, second: true, third: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'third')
})

test('returning to the issue conversation withdraws the offer', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  noteMainSessionChange('first', 'issue-session', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('a conversation is prompted at most once per hand-off', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'first')
  noteMainSessionChange('first', 'issue-session', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingScopeOffer(), undefined)
  // Switching back to a conversation that was already offered stays quiet.
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('ignoring keeps that conversation quiet while later switches still offer', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  ignoreScopeOffer()
  assert.equal(pendingScopeOffer(), undefined)
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'second')
  ignoreScopeOffer()
  // Returning to an ignored conversation does not reopen the prompt.
  noteMainSessionChange('second', 'first', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('reopening the issue starts a fresh trail', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  ignoreScopeOffer()
  rememberScopeHandoff({ ...ISSUE, sessionId: 'second-issue' })
  noteMainSessionChange('second-issue', 'first', blankMap({ 'second-issue': true, first: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'first')
})

test('starting a turn in the offered conversation retires the offer', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  dropUsedHandoff(blankMap({ 'issue-session': true, first: false }))
  assert.equal(pendingScopeOffer(), undefined)
  // A stop that has content is not a hand-off any more: moving on from it
  // offers nothing, while the issue conversation itself stays unsent.
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: false, second: true }))
  assert.equal(pendingScopeOffer(), undefined)
  // Going back to the issue conversation and switching again offers the next blank.
  noteMainSessionChange('second', 'issue-session', blankMap({ 'issue-session': true, second: true }))
  noteMainSessionChange('issue-session', 'third', blankMap({ 'issue-session': true, third: true }))
  assert.equal(pendingScopeOffer()?.sessionId, 'third')
})

test('starting a turn in the issue conversation drops the hand-off', () => {
  reset()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  dropUsedHandoff(blankMap({ 'issue-session': false, first: true }))
  assert.equal(pendingScopeOffer(), undefined)
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': false, first: true, second: true }))
  assert.equal(pendingScopeOffer(), undefined)
})

test('the action subscribes to offer changes', () => {
  reset()
  const seen = []
  const unsubscribe = subscribeScopeOffer(() => seen.push(pendingScopeOffer()?.sessionId))
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  clearScopeOffer()
  unsubscribe()
  rememberScopeHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'second', blankMap({ 'issue-session': true, second: true }))
  assert.deepEqual(seen, ['first', undefined])
})
