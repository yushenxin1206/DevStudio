import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Config,
  formatSettingsFailure,
  normalizeConfig,
  writeSettingsWithRetry,
} from '../lib/index.js'

const describe = (revision) => ({
  ok: true,
  value: { namespaces: [{ ns: 'devstudio', revision }] },
})

test('host validation messages keep their field paths', () => {
  const summary = formatSettingsFailure({
    code: 'settings/rejected',
    message: [
      'invalid config:',
      '  - expected string but got 1 (at coding.gitHost)',
      '  - expected number but got "x" (at coding.pageSize)',
    ].join('\n'),
  })
  assert.equal(summary.code, 'settings/rejected')
  assert.deepEqual(summary.fields, ['coding.gitHost', 'coding.pageSize'])
  assert.match(summary.message, /expected string/)
})

test('host volatility messages name the rejected field', () => {
  const summary = formatSettingsFailure({
    message: 'Config field "coding.gitRoot" is not volatile',
  })
  assert.deepEqual(summary.fields, ['coding.gitRoot'])
  assert.equal(summary.code, 'settings/rejected')
})

test('an empty host message still yields an explicit reason', () => {
  const summary = formatSettingsFailure({ code: 'settings/conflict', message: '   ' })
  assert.equal(summary.code, 'settings/conflict')
  assert.equal(summary.message, '宿主没有返回具体原因。')
})

test('a stale revision is re-read and retried once with the same ops', async () => {
  const revisions = []
  const remote = {
    async describe() {
      return describe(7)
    },
    async mutate(_ns, _ops, revision) {
      revisions.push(revision)
      if (revisions.length === 1) {
        return {
          ok: false,
          error: {
            code: 'settings/conflict',
            message: 'settings namespace "devstudio" changed since it was read (expected 3, now 7)',
          },
        }
      }
      return { ok: true, value: { revision } }
    },
  }
  const ops = [{ op: 'set', path: ['coding', 'gitRoot'], value: '/Users/me/repos' }]
  const result = await writeSettingsWithRetry(remote, 'devstudio', ops, 3)
  assert.equal(result.ok, true)
  assert.deepEqual(revisions, [3, 7])
})

test('non-conflict refusals are returned verbatim without a retry', async () => {
  let calls = 0
  const remote = {
    async describe() {
      return describe(7)
    },
    async mutate() {
      calls += 1
      return {
        ok: false,
        error: {
          code: 'settings/rejected',
          message: 'invalid config:\n  - expected string but got 1 (at coding.gitHost)',
        },
      }
    },
  }
  const result = await writeSettingsWithRetry(remote, 'devstudio', [], 3)
  assert.equal(result.ok, false)
  assert.equal(calls, 1)
  assert.equal(result.error.code, 'settings/rejected')
})

test('the host schema accepts an internal git host and every documented gitRoot shape', () => {
  const cases = [
    { gitHost: 'e.coding.udp.cntaiping.com', gitRoot: '' },
    { gitHost: 'e.coding.udp.cntaiping.com:8443', gitRoot: '/Users/me/repos' },
    { gitHost: 'https://e.coding.udp.cntaiping.com:8443', gitRoot: 'repos' },
  ]
  for (const coding of cases) {
    const result = Config['~standard'].validate({ coding })
    assert.equal(result.issues, undefined, JSON.stringify(coding))
  }
  assert.equal(normalizeConfig({ coding: { gitRoot: '' } }).coding.gitRoot, '')
  assert.equal(normalizeConfig({ coding: { gitRoot: '/Users/me/repos' } }).coding.gitRoot, '/Users/me/repos')
})
