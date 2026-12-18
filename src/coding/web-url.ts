/**
 * Browser address of one issue in the CODING web console.
 *
 * Route shapes: `/p/{project-name}/iterations/{iteration-id}/issues/{issue-id}`
 * when the issue belongs to an iteration, and
 * `/p/{project-name}/all/issues/{issue-id}` otherwise.
 *
 * Field mapping (confirmed against CODING's web routes and OpenAPI payloads):
 * - project-name: `Project.Name` — the same value the plugin sends as
 *   `ProjectName`, not `DisplayName`; CODING's project URLs use this slug.
 * - issue-id: the issue `Code` (`#code` in the UI). CODING's issue payloads
 *   expose no separate public issue id, and share links end in that code.
 * - iteration-id: the iteration `Code` (编号), the only identity
 *   `DescribeIterationList` returns and the value issues carry in
 *   `Iteration.Code`/`IterationId`. The detail's `Iteration.Id` is an internal
 *   id and is not part of the web route; using it would produce a 404.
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
  const iteration = issue.iterationCode?.trim()
  return iteration
    ? `${prefix}/iterations/${encodeURIComponent(iteration)}/issues/${issue.code}`
    : `${prefix}/all/issues/${issue.code}`
}
