import { styles } from './styles.js'
import type { ApiErrorView } from './store.js'

interface Props<T> {
  title: string
  items: T[]
  selected?: string
  render: (item: T) => { key: string; label: string; sub?: string }
  onSelect: (key: string) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  onRefresh: () => void
  emptyText: string
}

export function ListColumn<T>({ title, items, selected, render, onSelect, loading, error, meta, onRefresh, emptyText }: Props<T>) {
  return (
    <>
      <div style={styles.columnHeader}>
        <span>{title}</span>
        <span style={{ flex: 1 }} />
        {meta ? (
          <span style={{ fontWeight: 400 }} title={new Date(meta.fetchedAt).toLocaleString()}>
            {meta.stale ? '缓存' : '更新于 ' + relativeTime(meta.fetchedAt)}
          </span>
        ) : null}
        <button type="button" style={styles.buttonSecondary} onClick={onRefresh} disabled={loading} title="刷新（绕过缓存）">
          刷新
        </button>
      </div>
      {error ? <div style={styles.error}>{error.message}</div> : null}
      <div style={styles.list} role="listbox" aria-label={title}>
        {items.length === 0 ? (
          <div style={styles.empty}>{loading ? '加载中…' : emptyText}</div>
        ) : (
          items.map((item) => {
            const view = render(item)
            const isSelected = view.key === selected
            return (
              <button
                key={view.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                style={{ ...styles.item, ...(isSelected ? styles.itemSelected : {}) }}
                onClick={() => onSelect(view.key)}
              >
                {view.label}
                {view.sub ? <span style={styles.itemSub}>{view.sub}</span> : null}
              </button>
            )
          })
        )}
      </div>
    </>
  )
}

function relativeTime(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  return `${Math.floor(diff / 3_600_000)} 小时前`
}
