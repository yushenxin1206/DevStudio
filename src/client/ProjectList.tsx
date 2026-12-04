import type { ProjectSummary } from '../domain.js'
import { ListColumn } from './ListColumn.js'
import type { ApiErrorView } from './store.js'

export function ProjectList(props: {
  items: ProjectSummary[]
  selected?: string
  onSelect: (name: string) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  onRefresh: () => void
}) {
  return (
    <ListColumn
      title="项目"
      items={props.items}
      selected={props.selected}
      loading={props.loading}
      error={props.error}
      meta={props.meta}
      onRefresh={props.onRefresh}
      emptyText="暂无项目（检查 CODING 令牌与团队配置）"
      render={(item) => ({
        key: item.name,
        label: item.displayName || item.name,
        sub: item.archived ? '已归档' : undefined,
      })}
      onSelect={props.onSelect}
    />
  )
}
