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

export function isValidActionName(value: unknown): value is string {
  return typeof value === 'string' && ACTION_NAME_PATTERN.test(value)
}

/** Read actions never ask for approval. Everything else follows host policy. */
export function isReadAction(action: string): boolean {
  return action.startsWith('Describe')
}

/** Keep only valid, unique Action names. A non-array falls back to defaults. */
export function normalizeActionWhitelist(value: unknown): string[] {
  if (!Array.isArray(value)) return [...DEFAULT_ACTION_WHITELIST]
  const seen = new Set<string>()
  const output: string[] = []
  for (const item of value) {
    if (!isValidActionName(item)) continue
    if (seen.has(item)) continue
    seen.add(item)
    output.push(item)
  }
  return output
}
