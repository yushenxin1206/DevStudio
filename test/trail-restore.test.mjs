import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

/**
 * The client store is a browser module, so the regression test bundles it for
 * Node and supplies the two storages plus a stub API. Everything else — the
 * trail stack, hydration, detail loading — is the real implementation.
 */
const dir = await mkdtemp(join(tmpdir(), 'devstudio-trail-'))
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

const PROJECT = { name: 'P', displayName: '项目 P', archived: false }
const ITERATION = { id: 1, code: 'I1', name: 'Sprint 1', status: 'PROCESSING', createdAt: '2026-12-01T00:00:00.000Z' }
const ISSUES = [{ code: 100, type: 'REQUIREMENT', title: '需求一', statusId: 2, statusName: '处理中', statusType: 'PROCESSING' }]

/** 100 is the only issue in the list; 200/300/400 only exist as related issues. */
function issueDetail(code) {
  return {
    code,
    type: code === 100 || code === 400 ? 'REQUIREMENT' : 'DEFECT',
    title: `事项 ${code}`,
    description: '',
    attachments: [],
    comments: [],
    relations: [],
    statusName: '处理中',
    iterationName: ITERATION.name,
  }
}

globalThis.fetch = async (url) => {
  const path = url.replace('/devstudio', '').split('?')[0]
  let data
  let match
  if (path === '/api/health') {
    data = { ok: true, version: 'test', mode: 'mock', auth: { configured: true } }
  } else if (path === '/api/projects') {
    data = [PROJECT]
  } else if (path === '/api/projects/P/iterations') {
    data = [ITERATION]
  } else if (path === '/api/projects/P/issues') {
    data = ISSUES
  } else if ((match = path.match(/^\/api\/projects\/P\/issues\/(\d+)\/(comments|relations)$/))) {
    data = []
  } else if ((match = path.match(/^\/api\/projects\/P\/issues\/(\d+)$/))) {
    data = issueDetail(Number(match[1]))
  } else {
    throw new Error(`unexpected request ${url}`)
  }
  return { ok: true, status: 200, async json() { return { data } } }
}

/** Each query string gives a fresh module instance, like a page reload. */
const load = (name) => import(`${pathToFileURL(bundlePath).href}?${name}`)

const codes = (snapshot) => snapshot.trail.map((node) => node.code)

/** `loadIssues` starts the detail request without awaiting it. */
async function settle(store) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const snapshot = store.getSnapshot()
    if (snapshot.detail && !snapshot.loading.detail && !snapshot.loading.issues) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('store did not settle')
}

test('面板重新挂载与页面刷新都保留多级关联路径', async () => {
  // 打开需求，再逐层打开关联缺陷，形成 需求 → 缺陷 → 缺陷 → 需求 的路径。
  const live = await load('live')
  await live.hydrate()
  await settle(live)
  assert.deepEqual(codes(live.getSnapshot()), [100])

  for (const code of [200, 300, 400]) {
    await live.openRelated({
      code,
      title: `事项 ${code}`,
      type: code === 400 ? 'REQUIREMENT' : 'DEFECT',
      relation: 'RELATED',
    })
  }
  let snapshot = live.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200, 300, 400])
  assert.equal(snapshot.trailIndex, 3)
  assert.equal(snapshot.detail.code, 400, '当前选中最后打开的缺陷')
  assert.ok(snapshot.trail.every((node) => node.title), '每层都保留面包屑标题')

  // 切出 DevStudio 面板再回来：模块仍在，hydrate 重新执行。
  await live.hydrate()
  await settle(live)
  snapshot = live.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200, 300, 400], '重新挂载后整条路径仍在')
  assert.equal(snapshot.trailIndex, 3)
  assert.equal(snapshot.detail.code, 400)

  // 页面刷新：模块重建，路径只能来自 sessionStorage。
  const reloaded = await load('reload')
  snapshot = reloaded.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200, 300, 400], '刷新后从 sessionStorage 恢复路径')
  assert.equal(snapshot.trailIndex, 3)
  assert.equal(snapshot.issueCode, 400)
  await reloaded.hydrate()
  await settle(reloaded)
  snapshot = reloaded.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200, 300, 400])
  assert.equal(snapshot.detail.code, 400, '刷新后加载活动节点的详情')

  // 面包屑回到上一层后再重挂载：只保留截断后的路径。
  await reloaded.goToTrail(1)
  snapshot = reloaded.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200])
  assert.equal(snapshot.trailIndex, 1)
  assert.equal(snapshot.detail.code, 200)

  await reloaded.hydrate()
  await settle(reloaded)
  snapshot = reloaded.getSnapshot()
  assert.deepEqual(codes(snapshot), [100, 200], '重挂载不会复活被丢弃的层')
  assert.equal(snapshot.trailIndex, 1)
  assert.equal(snapshot.detail.code, 200)
})
