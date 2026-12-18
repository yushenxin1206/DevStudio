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
  { id: 3, code: 'I3', name: '20260911', status: 'COMPLETED', createdAt: '2026-09-11T00:00:00.000Z' },
]
const ISSUES = {
  I1: [
    { code: 100, type: 'REQUIREMENT', title: '事项 100', statusId: 2, statusName: '处理中', statusType: 'PROCESSING' },
    { code: 102, type: 'REQUIREMENT', title: '事项 102', statusId: 9, statusName: '已完成', statusType: 'COMPLETED' },
    { code: 103, type: 'REQUIREMENT', title: '事项 103', statusId: 2, statusName: '处理中', statusType: 'PROCESSING' },
  ],
  I2: [{ code: 200, type: 'REQUIREMENT', title: '事项 200', statusId: 2, statusName: '处理中', statusType: 'PROCESSING' }],
  I3: [{ code: 600, type: 'REQUIREMENT', title: '事项 600', statusId: 9, statusName: '已完成', statusType: 'COMPLETED' }],
}
const DETAIL = {
  100: { code: 100, type: 'REQUIREMENT', title: '事项 100', iterationCode: 'I1', iterationName: 'Sprint 1', statusType: 'PROCESSING' },
  102: { code: 102, type: 'REQUIREMENT', title: '事项 102', iterationCode: 'I1', iterationName: 'Sprint 1', statusType: 'COMPLETED' },
  103: { code: 103, type: 'REQUIREMENT', title: '事项 103', iterationCode: 'I1', iterationName: 'Sprint 1', statusType: 'PROCESSING' },
  200: { code: 200, type: 'REQUIREMENT', title: '事项 200', iterationCode: 'I2', iterationName: 'Sprint 2', statusType: 'PROCESSING' },
  300: { code: 300, type: 'DEFECT', title: '事项 300', iterationCode: 'I1', iterationName: 'Sprint 1', statusType: 'PROCESSING' },
  400: { code: 400, type: 'REQUIREMENT', title: '事项 400', iterationCode: 'I9', iterationName: '已删除迭代', statusType: 'PROCESSING' },
  500: { code: 500, type: 'REQUIREMENT', title: '事项 500' },
  600: { code: 600, type: 'REQUIREMENT', title: '事项 600', iterationCode: 'I3', iterationName: '20260911', statusType: 'COMPLETED' },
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

function upstreamFailure() {
  return {
    ok: false,
    status: 500,
    async json() {
      return { error: { code: 'UPSTREAM_ERROR', message: '列表读取失败' } }
    },
  }
}

/** When set, `/issues` answers with an upstream error like a broken list request. */
let failIssueList = false

globalThis.fetch = async (url) => {
  const parsed = new URL(url, 'http://localhost')
  const path = parsed.pathname.replace('/devstudio', '')
  if (path === '/api/health') {
    return respond({ ok: true, version: 'test', mode: 'mock', auth: { configured: true } })
  }
  if (path === '/api/projects') return respond(PROJECTS)
  if (path === '/api/projects/P/iterations') return respond(ITERATIONS)
  if (path === '/api/projects/P/issues') {
    if (failIssueList) return upstreamFailure()
    return respond(filterIssues(parsed.searchParams))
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

/** Mirrors the server-side conditions the panel sends: iteration, status type, keyword. */
function filterIssues(params) {
  const iteration = params.get('iteration')
  const keyword = (params.get('keyword') ?? '').toLowerCase()
  const statusTypes = params.getAll('statusType')
  const statusIds = params.getAll('status')
  let rows = ISSUES[iteration] ?? []
  if (statusTypes.length > 0) rows = rows.filter((row) => statusTypes.includes(row.statusType))
  if (statusIds.length > 0) rows = rows.filter((row) => statusIds.includes(String(row.statusId)))
  if (keyword) rows = rows.filter((row) => `${row.code} ${row.title}`.toLowerCase().includes(keyword))
  return rows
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
  assert.match(snapshot.revealNotice.text, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice.text, /仍按编号显示详情/)
  assert.equal(snapshot.revealNotice.action, 'refresh-issues', '无筛选且未完成时只能刷新列表')
})

test('未关联迭代的事项仍按编号展示详情并提示', async () => {
  const store = await fresh('no-iteration')
  await store.hydrate()
  await store.revealIssue('P', 500)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.detail?.code, 500)
  assert.match(snapshot.revealNotice.text, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice.text, /未关联迭代/)
  assert.equal(snapshot.revealNotice.action, undefined, '未关联迭代没有可用的补救动作')
})

test('事项所属迭代已不在列表时保留项目范围并说明', async () => {
  const store = await fresh('stale-iteration')
  await store.hydrate()
  await store.revealIssue('P', 400)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.project, 'P')
  assert.equal(snapshot.iteration, 'I1', '不把已消失的迭代设为当前迭代')
  assert.equal(snapshot.detail?.code, 400)
  assert.match(snapshot.revealNotice.text, /该事项不在当前迭代列表中/)
  assert.match(snapshot.revealNotice.text, /已删除迭代/)
  assert.match(snapshot.revealNotice.text, /已保留项目「项目 P」范围/)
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

test('已结束迭代中的已完成事项：自动切换迭代，提示归因到「已结束事项」而不是迭代不可见', async () => {
  const store = await fresh('completed-iteration')
  await store.hydrate()
  await store.revealIssue('P', 600)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.iteration, 'I3', '已结束迭代仍会被自动选中')
  assert.equal(snapshot.detail?.code, 600)
  assert.match(snapshot.revealNotice.text, /该事项已结束/)
  assert.match(snapshot.revealNotice.text, /20260911/)
  assert.doesNotMatch(snapshot.revealNotice.text, /已不可见/)
  assert.equal(snapshot.revealNotice.action, 'show-completed')

  await store.runRevealNoticeAction('show-completed')
  const after = store.getSnapshot()
  assert.equal(after.showCompletedIssues, true)
  assert.equal(after.issues.some((item) => item.code === 600), true)
  assert.equal(after.revealNotice, undefined, '列表恢复后提示自动消失')
})

test('进行中迭代里的已完成事项：同样按「已结束事项」解释并可一键显示', async () => {
  const store = await fresh('completed-issue')
  await store.hydrate()
  await store.revealIssue('P', 102)

  const snapshot = store.getSnapshot()
  assert.equal(snapshot.iteration, 'I1')
  assert.equal(snapshot.issues.some((item) => item.code === 102), false)
  assert.match(snapshot.revealNotice.text, /该事项已结束/)
  assert.equal(snapshot.revealNotice.action, 'show-completed')
})

test('被筛选条件滤掉的事项：提示归因到筛选并给出清除筛选', async () => {
  const store = await fresh('filtered')
  await store.hydrate()
  store.updateIssueFilter('keyword', 'zzz', true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(store.getSnapshot().issues.length, 0, '筛选后列表为空')

  await store.revealIssue('P', 103)
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.detail?.code, 103)
  assert.match(snapshot.revealNotice.text, /被当前筛选条件隐藏/)
  assert.equal(snapshot.revealNotice.action, 'clear-filters')

  await store.runRevealNoticeAction('clear-filters')
  const after = store.getSnapshot()
  assert.deepEqual(after.filters.keyword, '')
  assert.equal(after.issues.some((item) => item.code === 103), true)
  assert.equal(after.revealNotice, undefined, '列表恢复后提示自动消失')
})

test('列表请求失败时不报放置提示，只保留列表错误', async () => {
  const store = await fresh('list-failure')
  await store.hydrate()
  failIssueList = true
  try {
    await store.revealIssue('P', 200)
    const snapshot = store.getSnapshot()
    assert.equal(snapshot.iteration, 'I2')
    assert.equal(snapshot.detail?.code, 200)
    assert.equal(snapshot.revealNotice, undefined)
    assert.match(snapshot.errors.issues?.message, /列表读取失败/)
  } finally {
    failIssueList = false
  }
})
