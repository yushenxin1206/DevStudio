/**
 * Browser address of one issue in the CODING web console.
 *
 * Route shapes: `/p/{project-name}/iterations/{iteration-id}/issues/{issue-id}`
 * when the issue belongs to an iteration, and
 * `/p/{project-name}/all/issues/{issue-id}` otherwise.
 *
 * Field mapping:
 * - project-name: `Project.Name` — the same value the plugin sends as
 *   `ProjectName`, not `DisplayName`; CODING's project URLs use this slug.
 * - issue-id: the issue `Code` (`#code` in the UI). CODING's issue payloads
 *   expose no separate public issue id, and share links end in that code.
 * - iteration-id: the iteration's **internal id** (`Iteration.Id`, surfaced as
 *   `iterationId`, with the issue's `IterationId` foreign key as fallback).
 *   The web route does not accept the iteration 编号 (`Iteration.Code`); when no
 *   internal id is available the issue is linked under `all` instead of
 *   guessing with the code.
 */
export function codingIssueUrl(
  webUrl: string,
  project: string,
  issue: { code: number; iterationId?: string },
): string | undefined {
  const base = webUrl.trim().replace(/\/+$/, '')
  const projectName = project.trim()
  if (!base || !projectName || !Number.isFinite(issue.code) || issue.code <= 0) return undefined
  const prefix = `${base}/p/${encodeURIComponent(projectName)}`
  const iterationId = issue.iterationId?.trim()
  return iterationId
    ? `${prefix}/iterations/${encodeURIComponent(iterationId)}/issues/${issue.code}`
    : `${prefix}/all/issues/${issue.code}`
}
