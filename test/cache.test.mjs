import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TtlCache } from '../lib/index.js'

class MemoryKV {
  constructor() {
    this.map = new Map()
  }
  async get(key) {
    return this.map.get(key)
  }
  async set(key, value) {
    this.map.set(key, value)
  }
  async delete(key) {
    this.map.delete(key)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('TtlCache serves a fresh hit without calling the fetcher again', async () => {
  const cache = new TtlCache(new MemoryKV())
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return ['a']
  }
  const first = await cache.get('k', 10_000, fetcher)
  const second = await cache.get('k', 10_000, fetcher)
  assert.equal(calls, 1)
  assert.equal(first.stale, false)
  assert.deepEqual(second.value, ['a'])
})

test('TtlCache force refreshes', async () => {
  const cache = new TtlCache(new MemoryKV())
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return [calls]
  }
  await cache.get('k', 10_000, fetcher)
  const forced = await cache.get('k', 10_000, fetcher, true)
  assert.equal(calls, 2)
  assert.deepEqual(forced.value, [2])
})

test('TtlCache coalesces concurrent misses (single flight)', async () => {
  const cache = new TtlCache(new MemoryKV())
  let calls = 0
  const fetcher = async () => {
    calls += 1
    await sleep(20)
    return ['v']
  }
  const [a, b, c] = await Promise.all([cache.get('k', 1000, fetcher), cache.get('k', 1000, fetcher), cache.get('k', 1000, fetcher)])
  assert.equal(calls, 1)
  assert.deepEqual(a.value, ['v'])
  assert.deepEqual(b.value, ['v'])
  assert.deepEqual(c.value, ['v'])
})

test('TtlCache returns stale immediately and refreshes in background', async () => {
  const kv = new MemoryKV()
  const cache = new TtlCache(kv)
  await cache.get('k', 10_000, async () => ['old'])
  const result = await cache.get('k', 0, async () => {
    await sleep(10)
    return ['new']
  })
  assert.equal(result.stale, true)
  assert.deepEqual(result.value, ['old'])
  await sleep(30)
  const stored = await kv.get('k')
  assert.deepEqual(stored.value, ['new'])
})
