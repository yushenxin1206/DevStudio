/**
 * CODING OpenAPI Action catalog shared by the config schema, the settings form
 * and the generic `coding_open_api` tool.
 *
 * The current tools map to twelve CODING Actions: batch comments is a local
 * loop over `CreateIssueComment`, so it has no separate Action name.
 */
export const DEFAULT_ACTION_WHITELIST = [
  'DescribeCodingCurrentUser',
  'DescribeUserProjects',
  'DescribeIterationList',
  'DescribeIssueList',
  'DescribeIssue',
  'DescribeIssueCommentList',
  'DescribeRequirementDefectRelation',
  'DescribeIssueFileUrl',
  'DescribeProjectIssueStatusList',
  'CreateIssueComment',
  'ModifyIssue',
  'CreateRequirementDefectRelation',
] as const

/** Action names are CODING's PascalCase identifiers; no path or query syntax. */
export const ACTION_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/

/**
 * A `*` entry in the whitelist matches every Action, so the list no longer has
 * to enumerate them. It is the only entry with this meaning: an empty list
 * still rejects everything.
 */
export const ACTION_WHITELIST_WILDCARD = '*'

export function isValidActionName(value: unknown): value is string {
  return typeof value === 'string' && ACTION_NAME_PATTERN.test(value)
}

/**
 * Whether `action` passes the whitelist. A `*` entry short-circuits every
 * comparison; otherwise names must match exactly, which keeps CODING's
 * case-sensitive Action names unchanged.
 */
export function isActionWhitelisted(whitelist: readonly string[], action: string): boolean {
  return whitelist.includes(ACTION_WHITELIST_WILDCARD) || whitelist.includes(action)
}

/** Read actions never ask for approval. Everything else follows host policy. */
export function isReadAction(action: string): boolean {
  return action.startsWith('Describe')
}

/**
 * Keep only valid, unique entries; blank entries are dropped. `*` survives
 * normalization so a wildcard written in the settings form still opens
 * everything. A non-array falls back to defaults, while an explicit empty list
 * stays empty and therefore allows nothing.
 */
export function normalizeActionWhitelist(value: unknown): string[] {
  if (!Array.isArray(value)) return [...DEFAULT_ACTION_WHITELIST]
  const seen = new Set<string>()
  const output: string[] = []
  for (const item of value) {
    const entry = typeof item === 'string' ? item.trim() : ''
    if (!entry) continue
    if (entry !== ACTION_WHITELIST_WILDCARD && !isValidActionName(entry)) continue
    if (seen.has(entry)) continue
    seen.add(entry)
    output.push(entry)
  }
  return output
}
