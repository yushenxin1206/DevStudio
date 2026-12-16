import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createFileSink, createLogger } from '../lib/index.js'

/** Quiet base logger: the sink is what these tests inspect. */
function baseLogger() {
  return { info() {}, warn() {}, error() {} }
}

/** The sink appends asynchronously; poll for the day's file instead of sleeping. */
async function readLog(dir, stamp, predicate = () => true) {
  const file = join(dir, `devstudio-${stamp}.log`)
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const text = await readFile(file, 'utf8')
      if (predicate(text)) return text
    } catch {
      // Not created yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return readFile(file, 'utf8')
}

function todayStamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

test('key operations and warnings land in the daily file, plain info does not', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'devstudio-log-'))
  try {
    const now = () => new Date(2026, 11, 16, 10, 0, 0)
    const logger = createLogger(baseLogger(), () => [], createFileSink({ dir, now }))

    logger.info('browsing chatter')
    logger.op('issue conversation opened', { project: 'proj', issueCode: 101, created: true })
    logger.warn('coding gateway request failed', { action: 'DescribeIssue', code: 'NETWORK_OFFLINE' })
    logger.error('boom', { code: 'UPSTREAM_ERROR' })

    const text = await readLog(dir, '2026-12-16', (value) => value.includes('boom'))
    assert.doesNotMatch(text, /browsing chatter/)
    assert.match(text, / OP \[devstudio\] issue conversation opened \{"project":"proj","issueCode":101,"created":true\}/)
    assert.match(text, / WARN \[devstudio\] coding gateway request failed \{"action":"DescribeIssue","code":"NETWORK_OFFLINE"\}/)
    assert.match(text, / ERROR \[devstudio\] boom \{"code":"UPSTREAM_ERROR"\}/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('the file rotates by local day', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'devstudio-log-'))
  try {
    let current = new Date(2026, 11, 16, 23, 59, 0)
    const logger = createLogger(baseLogger(), () => [], createFileSink({ dir, now: () => current }))
    logger.op('first day')
    await readLog(dir, '2026-12-16')
    current = new Date(2026, 11, 17, 0, 1, 0)
    logger.op('second day')
    const second = await readLog(dir, '2026-12-17')
    assert.match(second, /second day/)
    const first = await readFile(join(dir, 'devstudio-2026-12-16.log'), 'utf8')
    assert.doesNotMatch(first, /second day/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('tokens, cookies, auth headers, and presigned parameters are redacted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'devstudio-log-'))
  try {
    const token = 'abcdef0123456789'
    const logger = createLogger(baseLogger(), () => [token], createFileSink({ dir }))
    logger.warn(`header Authorization: token ${token}`)
    logger.warn('cookie kept out', { cookie: 'sid=1', authorization: `Bearer ${token}` })
    logger.warn('https://coding.test/open-api?Signature=deadbeef&x=1 failed')
    logger.warn('basic auth url https://user:secret-password@coding.test/repo.git')
    logger.warn(`plain secret ${token}`, { note: `value=${token}` })

    const text = await readLog(dir, todayStamp(), (value) => value.includes('plain secret'))
    assert.equal(text.includes(token), false)
    assert.equal(text.includes('secret-password'), false)
    assert.equal(text.includes('deadbeef'), false)
    assert.equal(text.includes('sid=1'), false)
    assert.match(text, /Signature=\*\*\*/)
    assert.match(text, /https:\/\/\*\*\*@coding\.test/)
    assert.match(text, /"cookie":"\*\*\*"/)
    assert.match(text, /"authorization":"\*\*\*"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a log directory that cannot be created never breaks the caller', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-log-'))
  try {
    // A regular file stands where the directory would go, so mkdir must fail.
    const blocked = join(root, 'logs')
    await writeFile(blocked, 'not a directory')
    const logger = createLogger(baseLogger(), () => [], createFileSink({ dir: blocked }))
    assert.doesNotThrow(() => logger.warn('write must not throw'))
    assert.doesNotThrow(() => logger.op('still fine'))
    // Give the failing append a chance to settle; a rejected promise here would
    // surface as an unhandled rejection and fail the process.
    await new Promise((resolve) => setTimeout(resolve, 100))
    const entries = await readdir(root)
    assert.deepEqual(entries, ['logs'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
