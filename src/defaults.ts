import { DEFAULT_ACTION_WHITELIST } from './actions.js'

/**
 * The single source of shipped configuration defaults. The Host schema, the
 * runtime normalizer, the settings form and the packaged `cordis.patch.yml`
 * all derive from these values, so changing a default once cannot leave one
 * of those paths serving a stale value.
 */
export const DEFAULT_GATEWAY = 'http://tpl.coding.udp.cntaiping.com/open-api'
export const DEFAULT_GIT_HOST = 'e.coding.udp.cntaiping.com'

export const DEFAULT_CODING = {
  mode: 'mock' as const,
  gateway: DEFAULT_GATEWAY,
  team: '',
  authMode: 'token' as const,
  tokenRef: 'CODING_ACCESS_TOKEN',
  pageSize: 50,
  maxPages: 10,
  timeoutMs: 15_000,
  actionWhitelist: [...DEFAULT_ACTION_WHITELIST],
  maxResultChars: 100_000,
  gitHost: DEFAULT_GIT_HOST,
  // Relative to DSH home, so clones land in `<DSH_HOME>/devstudio/git` and stay
  // shared across profiles instead of following the host process cwd.
  gitRoot: 'devstudio/git',
}

export const DEFAULT_CACHE = {
  projectsTtlMs: 600_000,
  iterationsTtlMs: 300_000,
  issuesTtlMs: 120_000,
  detailTtlMs: 60_000,
  relationsTtlMs: 300_000,
}

export const DEFAULT_CONFIG = {
  coding: DEFAULT_CODING,
  cache: DEFAULT_CACHE,
}

/** Value the settings form's "恢复默认" restores for one field path. */
export function defaultFieldValue(path: readonly string[]): unknown {
  let current: unknown = DEFAULT_CONFIG
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}
