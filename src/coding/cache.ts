export interface KV {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<void>
}

export interface CacheResult<T> {
  value: T
  stale: boolean
  fetchedAt: number
}

/**
 * TTL cache with single-flight and stale-while-revalidate semantics.
 * One in-flight upstream request per key; stale reads return immediately while
 * the refresh continues in the background.
 */
export class TtlCache {
  private readonly inflight = new Map<string, Promise<unknown>>()

  constructor(private readonly kv: KV) {}

  async get<T>(key: string, ttlMs: number, fetcher: () => Promise<T>, force = false): Promise<CacheResult<T>> {
    const hit = await this.kv.get<{ value: T; fetchedAt: number }>(key)
    const now = Date.now()

    if (hit && !force && now - hit.fetchedAt < ttlMs) {
      return { value: hit.value, stale: false, fetchedAt: hit.fetchedAt }
    }

    if (this.inflight.has(key)) {
      const value = (await this.inflight.get(key)) as T
      return { value, stale: false, fetchedAt: Date.now() }
    }

    const task = fetcher()
      .then(async (value) => {
        await this.kv.set(key, { value, fetchedAt: Date.now() })
        return value
      })
      .finally(() => this.inflight.delete(key))

    this.inflight.set(key, task)

    if (hit && !force) {
      task.catch(() => undefined)
      return { value: hit.value, stale: true, fetchedAt: hit.fetchedAt }
    }

    return { value: await task, stale: false, fetchedAt: Date.now() }
  }

  clear(): void {
    this.inflight.clear()
  }
}
