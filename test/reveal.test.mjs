import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

/**
 * The workbench store is a browser module, so this bundles it for Node and
 * supplies the two storages plus a stub API. The reveal path itself — project,
 * iteration, issue — is the real implementation.
 */
const dir = await mkdtemp(join(tmpdir(), 'devstudio-reveal-'))
const bundlePath = join(dir, 'store.mjs')
await build({
  entryPoints: [new URL('../src/client/store.ts', import.meta.url).pathname],
  outfile: bundlePath,
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'node22',
  logLevel: 'silent',
})
after(() => rm(dir, { recursive: true, force: true }))

class MemoryStorage {
  items = new Map()
  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null
  }
  setItem(key, value) {
    this.items.set(key, String(value))
  }
  removeItem(key) {
    this.items.delete(key)
  }
}

globalThis.sessionStorage = new MemoryStorage()
globalThis.localStorage = new MemoryStorage()

const PROJECTS = [
  { name: 'P', displayName: '项目 P', archived: false },
  { name: 'Q', displayName: '项目 Q', archived: false },
]
const ITERATIONS = [
  { id: 1, code: 'I1', name: 'Sprint 1', status: 'PROCESSING', createdAt: '2026-12-10T00:00:00.000Z' },
  { id: 2, code: 'I2', name: 'Sprint 2', status: 'PROCESSING', createdAt: '2026-12-01T00:00:00.000Z' },
]
const ISSUES = {
  I1: [{ code: 100, type: 'REQUIREMENT', title: '事项 100', statusName: '处理中', statusType: 'PROCESSING' }],
  I2: [{ code: 200, type: 'REQUIREMENT', title: '事项 200', statusName: '处理中', statusType: 'PROCESSING' }],
}
const DETAIL = {
  100: { code: 100, type: 'REQUIREMENT', title: '事项 100', iterationCode: 'I1', iterationName: 'Sprint 1' },
  200: { code: 200, type: 'REQUIREMENT', title: '事项 200', iterationCode: 'I2', iterationName: 'Sprint 2' },
  300: { code: 300, type: 'DEFECT', title: '事项 300', iterationCode: 'I1', iterationName: 'Sprint 1' },
  400: { code: 400, type: 'REQUIREMENT', title: '事项 400', iterationCode: 'I9', iterationName: '已删除迭代' },
  500: { code: 500, type: 'REQUIREMENT', title: '事项 500' },
}

function detailOf(code) {
  const base = DETAIL[code]
  return {
    ...base,
    description: '',
    attachments: [],
    comments: [],
    relations: [],
    statusName: '处理中',
  }
}

function respond(data) {
  return { ok: true, status: 200, async json() { return { data } } }
}

function missing() {
  return {
    ok: false,
    status: 404,
    async json() {
      return { error: { code: 'NOT_FOUND', message: '事项不存在' } }
    },
  }
}

globalThis.fetch = async (url) => {
  const parsed = new URL(url, 'http://localhost')
  const path = parsed.pathname.replace('/devstudio', '')
  if (path === '/api/health') {
    return respond({ ok: true, version: 'test', mode: 'mock', auth: { configured: true } })
  }
  if (path === '/api/projects') return respond(PROJECTS)
  if (path === '/api/projects/P/iterations') return respond(ITERATIONS)
  if (path === '/api/projects/P/issues') {
    return respond(ISSUES[parsed.searchParams.get('iteration')] ?? [])
  }
  if (path === '/api/projects/Q/iterations' || path === '/api/projects/Q/issues') return respond([])
  const match = path.match(/^\/api\/projects\/P\/issues\/(\d+)$/)
  if (match) {
    const code = Number(match[1])
    return DETAIL[code] ? respond(detailOf(code)) : missing()
  }
  if (/^\/api\/projects\/P\/issues\/\d+\/(comments|relations)$/.test(path)) return respond([])
  throw new Error(`unexpected request ${url}`)
}

/** Each query string gives a fresh module instance; `seed` sets the remembered selection. */
async function fresh(name, seed) {
  sessionStorage.items.clear()
  localStorage.items.clear()
  if (seed) sessionStorage.setItem('devstudio.selection.v2', JSON.stringify(seed))
  return import(`${pathToFileURL(bundlePath).href}?${name}`)
}

test('绑定会话定位事项时按项目 → 迭代 → 事项落地', async () => {
  const store = await fresh('basic')
  await store.hydrate()
  assert.equal(store.getSnapshot().iteration, 'I1', '默认先落在最近创建的迭代')

  await store.revealIssue('P', 200)
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.project, 'P')
  assert.equal(snapshot.iteration, 'I2', '迭代选择落到事项所属迭代')
  assert.equal(snapshot.issueCode, 200)
  assert.equal(snapshot.detail?.code, 200)
  assert.deepEqual(snapshot.trail.map((node) => node.code), [200])
})

test('事项不在当前迭代列表时仍按编号展示详情并提示', async () => {
  const store = await fresh('off-list')
  await store.hydrate()
  await store.revealIssue('P', 300)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.iteration, 'I1', '迭代选择落在事项所属迭代')
  assert.equal(snapshot.detail?.code, 300)
  assert.equal(snapshot.issues.some((item) => item.code === 300), false)
  assert.match(snapshot.revealNotice, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice, /仍按编号显示详情/)
})

test('未关联迭代的事项仍按编号展示详情并提示', async () => {
  const store = await fresh('no-iteration')
  await store.hydrate()
  await store.revealIssue('P', 500)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.detail?.code, 500)
  assert.match(snapshot.revealNotice, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice, /未关联迭代/)
})

test('事项所属迭代已不在列表时保留项目范围并说明', async () => {
  const store = await fresh('stale-iteration')
  await store.hydrate()
  await store.revealIssue('P', 400)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.project, 'P')
  assert.equal(snapshot.iteration, 'I1', '不把已消失的迭代设为当前迭代')
  assert.equal(snapshot.detail?.code, 400)
  assert.match(snapshot.revealNotice, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice, /已删除迭代/)
  assert.match(snapshot.revealNotice, /已保留项目「项目 P」范围/)
})

test('事项不存在时详情面板给出明确说明而不是停在加载中', async () => {
  const store = await fresh('missing')
  await store.hydrate()
  await store.revealIssue('P', 404)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.project, 'P')
  assert.equal(snapshot.loading.detail, false)
  assert.equal(snapshot.detail, undefined)
  assert.equal(snapshot.errors.detail?.kind, 'not_found')
  assert.match(snapshot.errors.detail.message, /P#404/)
  assert.match(snapshot.errors.detail.message, /不存在或已被删除/)
})

test('跨项目定位会从当前项目切到事项所属项目', async () => {
  const store = await fresh('project', { project: 'Q' })
  await store.hydrate()
  assert.equal(store.getSnapshot().project, 'Q')

  await store.revealIssue('P', 100)
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.project, 'P')
  assert.equal(snapshot.iteration, 'I1')
  assert.equal(snapshot.detail?.code, 100)
})
