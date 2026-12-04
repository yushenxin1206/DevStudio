import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { KV } from './coding/cache.js'

/**
 * File-backed KV used for cache entries and issue↔session bindings.
 *
 * The plan prefers `ctx.storage`; DSH's storage hub requires opening a
 * schema-declared domain over a configured backend, which is more surface than
 * a cache needs. This implements the same `KV` interface described in plan
 * §7.6, so swapping the backend later touches only this file.
 */
export class FileKV implements KV {
  private readonly memory = new Map<string, unknown>()

  constructor(private readonly directory: string) {}

  async get<T>(key: string): Promise<T | undefined> {
    if (this.memory.has(key)) return this.memory.get(key) as T
    const path = this.pathFor(key)
    try {
      const raw = await readFile(path, 'utf8')
      const record = JSON.parse(raw) as { key: string; value: T }
      if (record.key !== key) return undefined
      this.memory.set(key, record.value)
      return record.value
    } catch {
      return undefined
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.memory.set(key, value)
    const path = this.pathFor(key)
    await mkdir(dirname(path), { recursive: true })
    const temp = `${path}.${process.pid}.tmp`
    await writeFile(temp, JSON.stringify({ key, value }), 'utf8')
    await rename(temp, path)
  }

  async delete(key: string): Promise<void> {
    this.memory.delete(key)
    try {
      await rename(this.pathFor(key), `${this.pathFor(key)}.deleted`)
    } catch {
      // absent is fine
    }
  }

  private pathFor(key: string): string {
    const name = createHash('sha256').update(key).digest('hex')
    return join(this.directory, `${name}.json`)
  }
}

export class MemoryKV implements KV {
  private readonly map = new Map<string, unknown>()

  async get<T>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.map.set(key, value)
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key)
  }
}
