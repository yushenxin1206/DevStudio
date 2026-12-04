import type { IssueSummary } from '../domain.js'
import { ListColumn } from './ListColumn.js'
import type { ApiErrorView } from './store.js'

export function IssueList(props: {
  items: IssueSummary[]
  selected?: number
  onSelect: (code: number) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  onRefresh: () => void
}) {
  return (
    <ListColumn
      title="事项"
      items={props.items}
      selected={props.selected === undefined ? undefined : String(props.selected)}
      loading={props.loading}
      error={props.error}
      meta={props.meta}
      onRefresh={props.onRefresh}
      emptyText="该项目暂无事项"
      render={(item) => ({
        key: String(item.code),
        label: `#${item.code} [${item.type}] ${item.title}`,
        sub: [item.statusName, item.assigneeName].filter(Boolean).join(' · ') || undefined,
      })}
      onSelect={(key) => props.onSelect(Number(key))}
    />
  )
}
