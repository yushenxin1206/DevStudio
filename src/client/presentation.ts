import type { IssueSummary, IterationSummary } from '../domain.js'

export const TYPE_LABELS: Record<string, string> = {
  REQUIREMENT: '需求',
  DEFECT: '缺陷',
  MISSION: '任务',
  EPIC: '史诗',
  SUB_TASK: '子任务',
}

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type
}

export function statusTone(statusType?: string, statusName?: string): 'doing' | 'todo' | 'done' {
  const type = (statusType ?? '').toUpperCase()
  const name = statusName ?? ''
  if (type === 'COMPLETED' || /完成|关闭/.test(name)) return 'done'
  if (type === 'PROCESSING' || /处理|进行/.test(name)) return 'doing'
  return 'todo'
}

export type PriorityTone = 'low' | 'medium' | 'high' | 'urgent'

const PRIORITY_LABELS: Record<string, string> = {
  '0': '低',
  '1': '中',
  '2': '高',
  '3': '紧急',
}

const PRIORITY_CODES: Record<string, string> = {
  低: '0',
  中: '1',
  高: '2',
  紧急: '3',
}

const PRIORITY_TONES: Record<string, PriorityTone> = {
  '0': 'low',
  '1': 'medium',
  '2': 'high',
  '3': 'urgent',
}

/**
 * One priority presentation shared by the list and the detail panel: short
 * text plus a tone class. Missing priority stays undefined so callers can omit
 * the badge instead of rendering an empty placeholder.
 */
export function priorityBadge(
  priorityCode?: string,
  priorityName?: string,
): { label: string; tone: PriorityTone } | undefined {
  const code = priorityCode ?? PRIORITY_CODES[priorityName ?? '']
  if (code === undefined) return priorityName ? { label: priorityName, tone: 'medium' } : undefined
  const label = PRIORITY_LABELS[code] ?? priorityName
  if (!label) return undefined
  return { label, tone: PRIORITY_TONES[code] ?? 'medium' }
}

/**
 * One-line description of the list scope, so the current batch is readable
 * without decoding a toggle that switches between two verb labels.
 */
export function issueScopeText(count: number | undefined, includeCompleted: boolean): string {
  return `共 ${count === undefined ? '…' : count} 项 · ${includeCompleted ? '含已结束' : '不含已结束'}`
}

export function relativeTime(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return `${Math.floor(diff / 86_400_000)} 天前`
}

export function commentTime(timestamp?: number): string {
  if (!timestamp) return '-'
  if (Date.now() - timestamp < 86_400_000) return relativeTime(timestamp)
  return new Date(timestamp).toLocaleString()
}

/**
 * Iteration labels use the display name; the code stays an API identity and
 * only appears as a short suffix when two iterations share the same name.
 */
export function formatIterationLabel(iterations: IterationSummary[], code?: string): string {
  if (!code) return '全部迭代'
  const target = iterations.find((item) => item.code === code)
  if (!target) return code
  const name = target.name?.trim() || target.code
  const duplicated = iterations.filter((item) => (item.name?.trim() || item.code) === name).length > 1
  if (!duplicated) return name
  const suffix = target.code.length > 8 ? target.code.slice(-6) : target.code
  return `${name} · ${suffix}`
}

/**
 * Default iteration when a project is opened: the most recently created one,
 * preferring iterations that are already running over waiting/finished ones.
 *
 * - `createdAt` (CODING `CreatedAt`) decides; a missing/unparsable value ranks
 *   below every iteration that has one, so stale rows never win by accident.
 * - Equal or absent creation times fall back to the iteration code, which
 *   increases over time in CODING, then to the payload order. The pick is
 *   therefore deterministic for the same payload and does not depend on the
 *   API's ordering.
 */
export function pickDefaultIteration(iterations: IterationSummary[]): IterationSummary | undefined {
  const processing = iterations.filter((item) => item.status === 'PROCESSING')
  const pool = processing.length > 0 ? processing : iterations
  let best: IterationSummary | undefined
  for (const candidate of pool) {
    if (best === undefined || compareCreation(candidate, best) > 0) best = candidate
  }
  return best
}

/** One iteration pick, plus the default iteration it was validated against. */
export interface IterationChoice {
  code?: string
  /** `pickDefaultIteration` result when `code` was picked. */
  defaultCode?: string
}

/**
 * Decide which iteration to show when a project's list arrives.
 *
 * A remembered pick wins over the default, so reopening the panel or refreshing
 * the data keeps the user's place. The memory is not absolute: once the default
 * rule points at a different iteration — a newer iteration was created, or the
 * running iteration was replaced — the default takes over again, so an old pick
 * never pins the panel to an iteration the project has moved past. A remembered
 * code that disappeared from the payload also falls back to the default.
 *
 * The returned `defaultCode` is the default for this payload; callers persist it
 * next to the pick so the next load can tell "user chose this" apart from "the
 * default moved on".
 */
export function resolveIterationSelection(
  iterations: IterationSummary[],
  remembered: IterationChoice = {},
): IterationChoice {
  const defaultCode = pickDefaultIteration(iterations)?.code
  const code = remembered.code
  if (code === undefined || !iterations.some((item) => item.code === code)) {
    return { code: defaultCode, defaultCode }
  }
  if (
    remembered.defaultCode !== undefined &&
    defaultCode !== undefined &&
    remembered.defaultCode !== defaultCode
  ) {
    return { code: defaultCode, defaultCode }
  }
  return { code, defaultCode }
}

/** Positive when `left` was created later; 0 keeps the caller's order. */
function compareCreation(left: IterationSummary, right: IterationSummary): number {
  const leftTime = creationTime(left)
  const rightTime = creationTime(right)
  if (leftTime !== undefined && rightTime !== undefined) {
    return leftTime === rightTime ? compareCodes(left, right) : leftTime > rightTime ? 1 : -1
  }
  if (leftTime !== undefined) return 1
  if (rightTime !== undefined) return -1
  return compareCodes(left, right)
}

function creationTime(iteration: IterationSummary): number | undefined {
  const parsed = Date.parse(iteration.createdAt ?? '')
  return Number.isNaN(parsed) ? undefined : parsed
}

/** Tie-break for identical creation times; non-numeric codes keep payload order. */
function compareCodes(left: IterationSummary, right: IterationSummary): number {
  const leftCode = Number(left.code)
  const rightCode = Number(right.code)
  if (!Number.isFinite(leftCode) || !Number.isFinite(rightCode) || leftCode === rightCode) return 0
  return leftCode > rightCode ? 1 : -1
}

export interface AssigneeOption {
  value: string
  label: string
}

/** Label used when the payload carries an id but no name for that assignee. */
export const UNNAMED_ASSIGNEE_PREFIX = '用户 #'

interface AssigneeEntry {
  name?: string
  /** `UpdatedAt` of the issue the name was read from; the newest one wins. */
  updatedAt: number
}

/**
 * Build the `负责人` dropdown options from issue data.
 *
 * - One option per user id, even when several issues (or a multi-assignee
 *   issue) repeat it.
 * - Each id is labelled with its own name, never with another member's name.
 * - When the same id is seen with different names, the name from the most
 *   recently updated issue wins, so the label does not flip between loads.
 * - Two accounts sharing a name keep two options; the id is appended so the
 *   rows stay distinguishable.
 *
 * `previous` is the option list cached for the same project+iteration; callers
 * must pass an empty array when the scope changed so nothing leaks across.
 */
export function assigneeOptionsFrom(
  issues: IssueSummary[],
  previous: AssigneeOption[] = [],
): AssigneeOption[] {
  const directory = new Map<string, AssigneeEntry>()
  for (const option of previous) {
    if (!isUserId(option.value)) continue
    const label = stripDisambiguation(option.label, option.value)
    const named = label !== '' && !label.startsWith(UNNAMED_ASSIGNEE_PREFIX)
    directory.set(option.value, { ...(named ? { name: label } : {}), updatedAt: 0 })
  }
  for (const issue of issues) {
    const ids = issue.assigneeIds ?? (issue.assigneeId ? [issue.assigneeId] : [])
    if (ids.length === 0) continue
    const names = new Map<string, string>()
    for (const member of issue.assignees ?? []) {
      if (member.name) names.set(member.id, member.name)
    }
    for (const id of ids) {
      if (!isUserId(id)) continue
      rememberAssignee(directory, id, names.get(id), issue.updatedAt ?? 0)
    }
  }
  return renderAssigneeOptions(directory)
}

function rememberAssignee(
  directory: Map<string, AssigneeEntry>,
  id: string,
  name: string | undefined,
  updatedAt: number,
): void {
  const current = directory.get(id)
  if (!current) {
    directory.set(id, name ? { name, updatedAt } : { updatedAt })
    return
  }
  if (name !== undefined) {
    // A real name always beats the fallback; newer data beats older data.
    if (current.name === undefined || updatedAt > current.updatedAt) {
      directory.set(id, { name, updatedAt })
    }
    return
  }
  if (current.name === undefined && updatedAt > current.updatedAt) {
    directory.set(id, { updatedAt })
  }
}

function renderAssigneeOptions(directory: Map<string, AssigneeEntry>): AssigneeOption[] {
  const labels = [...directory].map(([id, entry]) => ({
    id,
    label: entry.name ?? `${UNNAMED_ASSIGNEE_PREFIX}${id}`,
  }))
  const counts = new Map<string, number>()
  for (const item of labels) counts.set(item.label, (counts.get(item.label) ?? 0) + 1)
  return labels
    .sort((left, right) => left.label.localeCompare(right.label, 'zh-Hans-CN') || compareIds(left.id, right.id))
    .map(({ id, label }) => ({
      value: id,
      label: (counts.get(label) ?? 0) > 1 ? `${label} · #${id}` : label,
    }))
}

function stripDisambiguation(label: string, id: string): string {
  const suffix = ` · #${id}`
  return label.endsWith(suffix) ? label.slice(0, -suffix.length) : label
}

function isUserId(value: string): boolean {
  return /^[1-9]\d*$/.test(value)
}

function compareIds(left: string, right: string): number {
  return left.length - right.length || left.localeCompare(right)
}
