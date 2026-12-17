import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

/**
 * The cache is a browser module but has no DOM dependency, so it runs in Node
 * once bundled. The stub fetch counts requests: the shared cache is the whole
 * point of this module.
 */
const dir = await mkdtemp(join(tmpdir(), 'devstudio-session-binding-'))
const bundlePath = join(dir, 'sessionBinding.mjs')
await build({
  entryPoints: [new URL('../src/client/sessionBinding.ts', import.meta.url).pathname],
  outfile: bundlePath,
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'node22',
  logLevel: 'silent',
})
after(() => rm(dir, { recursive: true, force: true }))

const BINDING = {
  sessionId: 's1',
  team: '',
  project: 'P',
  issueCode: 7,
  issueType: 'REQUIREMENT',
  title: '事项 7',
  updatedAt: 1,
}

const load = () => import(`${pathToFileURL(bundlePath).href}?${Date.now()}-${Math.random()}`)

function reply(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return status === 200 ? { data } : { error: { code: 'NOT_FOUND', message: '会话绑定不存在' } }
    },
  }
}

test('同一会话的并发读取只请求一次，之后的读取直接命中缓存', async () => {
  const cache = await load()
  let calls = 0
  globalThis.fetch = async (url) => {
    calls += 1
    assert.match(String(url), /\/devstudio\/api\/sessions\/s1$/)
    return reply(BINDING)
  }

  assert.equal(cache.readSessionBinding('s1'), undefined)
  const [first, second] = await Promise.all([
    cache.ensureSessionBinding('s1'),
    cache.ensureSessionBinding('s1'),
  ])
  assert.equal(calls, 1)
  assert.deepEqual(first, BINDING)
  assert.deepEqual(second, BINDING)
  assert.deepEqual(cache.readSessionBinding('s1'), BINDING)

  assert.deepEqual(await cache.ensureSessionBinding('s1'), BINDING)
  assert.equal(calls, 1)
})

test('普通会话缓存为 null，刷新会重新读取', async () => {
  const cache = await load()
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return reply(null)
  }

  assert.equal(await cache.ensureSessionBinding('plain'), null)
  assert.equal(cache.readSessionBinding('plain'), null)
  assert.equal(await cache.ensureSessionBinding('plain'), null)
  assert.equal(calls, 1, '未绑定的会话同样命中缓存')

  assert.equal(await cache.refreshSessionBinding('plain'), null)
  assert.equal(calls, 2, '刷新绕过缓存')
})

test('旧宿主返回 404 仍视为未绑定', async () => {
  const cache = await load()
  globalThis.fetch = async () => reply(undefined, 404)
  assert.equal(await cache.ensureSessionBinding('legacy'), null)
})

test('清空缓存后会重新读取', async () => {
  const cache = await load()
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return reply(BINDING)
  }

  await cache.ensureSessionBinding('s1')
  cache.clearSessionBindings()
  assert.equal(cache.readSessionBinding('s1'), undefined)
  await cache.ensureSessionBinding('s1')
  assert.equal(calls, 2)
  assert.deepEqual(cache.readSessionBinding('s1'), BINDING)
})
