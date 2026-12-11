/**
 * Host settings write helpers shared by the config page.
 *
 * The Host collapses every `settings.mutate` refusal into `ok: false` in its
 * shared `ConfigFormController`, so the page cannot tell a stale revision from
 * a schema refusal. These helpers talk to the Host Remote namespace directly,
 * retry one revision conflict after re-reading, and turn the Host's own
 * message into field paths the form can highlight.
 */

export interface SettingsRemoteFailure {
  code?: string
  message: string
  details?: unknown
}

export type SettingsRemoteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: SettingsRemoteFailure }

export interface SettingsNamespaceRevision {
  ns: string
  revision: number
}

export interface SettingsDescribeViewLike {
  namespaces: ReadonlyArray<SettingsNamespaceRevision>
}

/** Minimal face of `ctx.remote.settings` used by this page. */
export interface SettingsRemoteLike {
  describe(): Promise<SettingsRemoteResult<SettingsDescribeViewLike>>
  mutate(
    ns: string,
    ops: readonly unknown[],
    expectedRevision?: number,
  ): Promise<SettingsRemoteResult<unknown>>
}

export interface SettingsFailureSummary {
  /** Host failure code, e.g. `settings/rejected` or `settings/conflict`. */
  code: string
  /** Host message with the original line breaks preserved. */
  message: string
  /** Field paths the Host named in its message, e.g. `coding.gitHost`. */
  fields: string[]
}

const CONFIG_FIELD = /Config field "([^"]+)"/g
const AT_FIELD = /\bat ([A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+)+)\)?/g

/**
 * Turn one Host refusal into the text the page shows and the fields it marks.
 *
 * `settings/rejected` carries the settings service's own message, which is
 * either a multi-line schemastery `ValidationError` (`... (at coding.pageSize)`)
 * or a single line such as `Config field "coding.gitHost" is not volatile`.
 */
export function formatSettingsFailure(
  error: SettingsRemoteFailure,
  fallbackCode = 'settings/rejected',
): SettingsFailureSummary {
  const message = typeof error.message === 'string' ? error.message.trim() : ''
  const fields = new Set<string>()
  for (const match of message.matchAll(CONFIG_FIELD)) {
    addField(fields, match[1])
  }
  for (const match of message.matchAll(AT_FIELD)) {
    addField(fields, match[1])
  }
  return {
    code: typeof error.code === 'string' && error.code ? error.code : fallbackCode,
    message: message || '宿主没有返回具体原因。',
    fields: [...fields],
  }
}

function addField(fields: Set<string>, value: string | undefined): void {
  if (!value) return
  const path = value.trim()
  if (!path || path === '$') return
  if (!path.split('.').every((segment) => /^[A-Za-z0-9_$-]+$/.test(segment))) return
  fields.add(path)
}

/**
 * Apply one namespace mutation over the Host Remote namespace.
 *
 * A write can lose the revision fence when the Host has just persisted a
 * previous write but has not yet folded the new config into the entry's
 * describe snapshot (the response may still carry the pre-write revision).
 * Re-read once and retry the same ops instead of telling the user to refresh.
 * Every other refusal is returned verbatim so the page can show it.
 */
export async function writeSettingsWithRetry(
  remote: SettingsRemoteLike,
  ns: string,
  ops: readonly unknown[],
  expectedRevision?: number,
): Promise<SettingsRemoteResult<unknown>> {
  const first = await remote.mutate(ns, ops, expectedRevision)
  if (first.ok || first.error.code !== 'settings/conflict') return first

  const described = await remote.describe()
  if (!described.ok) return first
  const view = described.value.namespaces.find((candidate) => candidate.ns === ns)
  if (view === undefined) return first
  return remote.mutate(ns, ops, view.revision)
}
