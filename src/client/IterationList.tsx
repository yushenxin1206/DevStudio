import type { IterationSummary } from '../domain.js'
import { ListColumn } from './ListColumn.js'
import type { ApiErrorView } from './store.js'

export function IterationList(props: {
  items: IterationSummary[]
  selected?: string
  onSelect: (code: string | undefined) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  onRefresh: () => void
}) {
  return (
    <ListColumn
      title="迭代"
      items={[{ id: '', code: '', name: '全部迭代', status: '' }, ...props.items]}
      selected={props.selected ?? ''}
      loading={props.loading}
      error={props.error}
      meta={props.meta}
      onRefresh={props.onRefresh}
      emptyText="该项目暂无迭代"
      render={(item) => ({
        key: item.code,
        label: item.name || item.code,
        sub: item.status ? `${item.status}${item.startDate ? ` · ${item.startDate}` : ''}` : undefined,
      })}
      onSelect={(code) => props.onSelect(code || undefined)}
    />
  )
}
