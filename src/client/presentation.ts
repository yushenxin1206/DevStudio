import type { IterationSummary } from '../domain.js'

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
