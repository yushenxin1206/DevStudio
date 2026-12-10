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
