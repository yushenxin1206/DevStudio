import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearIssueOffer,
  dropUsedHandoff,
  forgetIssueHandoff,
  ignoreIssueOffer,
  noteMainSessionChange,
  pendingIssueOffer,
  rememberIssueHandoff,
  subscribeIssueOffer,
} from '../src/client/handoff.ts'

const ISSUE = { sessionId: 'issue-session', project: 'proj', issueCode: 7, title: '登录失败' }

/** Host `blank` flags for the Sessions a test names; anything else is unlisted. */
function blankMap(flags) {
  return (sessionId) => flags[sessionId]
}

function reset() {
  forgetIssueHandoff()
}

test('a Workspace switch away from the issue conversation offers the blank it opened', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'next-session', blankMap({ 'issue-session': true, 'next-session': true }))
  assert.deepEqual(pendingIssueOffer(), {
    sessionId: 'next-session',
    project: 'proj',
    issueCode: 7,
    title: '登录失败',
  })
})

test('an unknown Session id is the brand-new blank a switch creates', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'not-yet-listed', blankMap({ 'issue-session': true }))
  assert.deepEqual(pendingIssueOffer(), {
    sessionId: 'not-yet-listed',
    project: 'proj',
    issueCode: 7,
    title: '登录失败',
  })
})

test('a used issue conversation stops offering anything', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'next-session', blankMap({ 'issue-session': false, 'next-session': true }))
  assert.equal(pendingIssueOffer(), undefined)
  // The hand-off itself is dropped too: the issue is no longer pre-send.
  noteMainSessionChange('issue-session', 'other-session', blankMap({ 'issue-session': false, 'other-session': true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('a conversation with content of its own is never offered the issue', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'busy-session', blankMap({ 'issue-session': true, 'busy-session': false }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('leaving an unrelated conversation offers nothing', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('other-session', 'next-session', blankMap({ 'other-session': true, 'next-session': true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('switching Workspace twice offers the latest blank', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'first')
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'second')
  noteMainSessionChange('second', 'third', blankMap({ 'issue-session': true, first: true, second: true, third: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'third')
})

test('returning to the issue conversation withdraws the offer', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  noteMainSessionChange('first', 'issue-session', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('a conversation is prompted at most once per hand-off', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'first')
  noteMainSessionChange('first', 'issue-session', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingIssueOffer(), undefined)
  // Switching back to a conversation that was already offered stays quiet.
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('ignoring keeps that conversation quiet while later switches still offer', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  ignoreIssueOffer()
  assert.equal(pendingIssueOffer(), undefined)
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'second')
  ignoreIssueOffer()
  // Returning to an ignored conversation does not reopen the prompt.
  noteMainSessionChange('second', 'first', blankMap({ 'issue-session': true, first: true, second: true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('reopening the issue starts a fresh trail', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  ignoreIssueOffer()
  rememberIssueHandoff({ ...ISSUE, sessionId: 'second-issue' })
  noteMainSessionChange('second-issue', 'first', blankMap({ 'second-issue': true, first: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'first')
})

test('starting a turn in the offered conversation retires the offer', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  dropUsedHandoff(blankMap({ 'issue-session': true, first: false }))
  assert.equal(pendingIssueOffer(), undefined)
  // A stop that has content is not a hand-off any more: moving on from it
  // offers nothing, while the issue conversation itself stays unsent.
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': true, first: false, second: true }))
  assert.equal(pendingIssueOffer(), undefined)
  // Going back to the issue conversation and switching again offers the next blank.
  noteMainSessionChange('second', 'issue-session', blankMap({ 'issue-session': true, second: true }))
  noteMainSessionChange('issue-session', 'third', blankMap({ 'issue-session': true, third: true }))
  assert.equal(pendingIssueOffer()?.sessionId, 'third')
})

test('starting a turn in the issue conversation drops the hand-off', () => {
  reset()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  dropUsedHandoff(blankMap({ 'issue-session': false, first: true }))
  assert.equal(pendingIssueOffer(), undefined)
  noteMainSessionChange('first', 'second', blankMap({ 'issue-session': false, first: true, second: true }))
  assert.equal(pendingIssueOffer(), undefined)
})

test('the action subscribes to offer changes', () => {
  reset()
  const seen = []
  const unsubscribe = subscribeIssueOffer(() => seen.push(pendingIssueOffer()?.sessionId))
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'first', blankMap({ 'issue-session': true, first: true }))
  clearIssueOffer()
  unsubscribe()
  rememberIssueHandoff(ISSUE)
  noteMainSessionChange('issue-session', 'second', blankMap({ 'issue-session': true, second: true }))
  assert.deepEqual(seen, ['first', undefined])
})
