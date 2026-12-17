/**
 * The issue a bound conversation asks the DevStudio panel to reveal.
 *
 * A click records this intent before switching panels: the workbench hydrates
 * its own project/iteration/issue selection from scratch and would otherwise
 * overwrite a selection made before it mounted. The workbench consumes the
 * intent only after `hydrate()` settles.
 */
export interface IssueReveal {
  readonly project: string
  readonly issueCode: number
  /** Filled by the workbench once the issue detail reports its iteration. */
  readonly iteration?: string
}

let pending: IssueReveal | undefined
let selectPanel: (() => void) | undefined
const listeners = new Set<() => void>()

/** Wire the panel switch; returns the disposer used by the plugin effect. */
export function registerIssuePanelSelector(select: (() => void) | undefined): () => void {
  selectPanel = select
  return () => {
    if (selectPanel === select) selectPanel = undefined
  }
}

/**
 * Remember the issue, then ask the host to show the DevStudio panel. Only the
 * workbench may clear the intent, so a click never depends on the panel being
 * mounted at that exact moment.
 */
export function requestIssueReveal(reveal: IssueReveal): void {
  pending = reveal
  for (const listener of [...listeners]) listener()
  selectPanel?.()
}

export function pendingIssueReveal(): IssueReveal | undefined {
  return pending
}

/** Take the intent so it is applied once; a later panel mount sees nothing. */
export function takeIssueReveal(): IssueReveal | undefined {
  const reveal = pending
  pending = undefined
  return reveal
}

/** Re-render a mounted workbench when a new click lands while it is visible. */
export function subscribeIssueReveal(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
