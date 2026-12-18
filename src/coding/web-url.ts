/**
 * Browser address of one issue in the CODING web console.
 *
 * Route shapes: `/p/{project-name}/iterations/{iteration-code}/issues/{issue-code}`
 * when the issue belongs to an iteration, and
 * `/p/{project-name}/all/issues/{issue-code}` otherwise.
 *
 * Field mapping:
 * - project-name: `Project.Name` — the same value the plugin sends as
 *   `ProjectName`, not `DisplayName`; CODING's project URLs use this slug.
 * - issue-code: the issue `Code` (`#code` in the UI). CODING's issue payloads
 *   expose no separate public issue id, and share links end in that code.
 * - iteration-code: the iteration `Code` (编号) — the identity
 *   `DescribeIterationList` returns and the value issues carry in
 *   `Iteration.Code`, not the internal `Iteration.Id`. `0` means "no
 *   iteration", so such issues are linked under `all`.
 */
export function codingIssueUrl(
  webUrl: string,
  project: string,
  issue: { code: number; iterationCode?: string },
): string | undefined {
  const base = webUrl.trim().replace(/\/+$/, '')
  const projectName = project.trim()
  if (!base || !projectName || !Number.isFinite(issue.code) || issue.code <= 0) return undefined
  const prefix = `${base}/p/${encodeURIComponent(projectName)}`
  const iterationCode = issue.iterationCode?.trim()
  return iterationCode && Number(iterationCode) !== 0
    ? `${prefix}/iterations/${encodeURIComponent(iterationCode)}/issues/${issue.code}`
    : `${prefix}/all/issues/${issue.code}`
}
