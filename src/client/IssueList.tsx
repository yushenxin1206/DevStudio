import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { IssueSummary } from '../domain.js'
import { SearchIcon, RefreshIcon, ChevronLeftIcon, InboxIcon } from './Icons.js'
import { relativeTime, statusTone, typeLabel } from './presentation.js'
import {
  hasActiveFilters,
  type ApiErrorView,
  type FilterOption,
  type IssueFilters,
} from './store.js'

const TYPE_OPTIONS: FilterOption[] = [
  { value: 'ALL', label: '全部类型' },
  { value: 'REQUIREMENT', label: '需求' },
  { value: 'DEFECT', label: '缺陷' },
  { value: 'MISSION', label: '任务' },
  { value: 'EPIC', label: '史诗' },
  { value: 'SUB_TASK', label: '子任务' },
]

const PRIORITY_OPTIONS: FilterOption[] = [
  { value: '', label: '全部优先级' },
  { value: '3', label: 'P3 · 紧急' },
  { value: '2', label: 'P2 · 高' },
  { value: '1', label: 'P1 · 中' },
  { value: '0', label: 'P0 · 低' },
]

const UNASSIGNED: FilterOption = { value: 'UNSPECIFIC', label: '未指派' }

type FilterKey = keyof IssueFilters

export function IssueList(props: {
  items: IssueSummary[]
  selected?: number
  onSelect: (code: number) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  filters: IssueFilters
  statusOptions: string[]
  assigneeOptions: FilterOption[]
  onFilterChange: <K extends FilterKey>(key: K, value: IssueFilters[K], immediate?: boolean) => void
  onClearFilters: () => void
  onRefresh: () => void
  onCollapse?: () => void
  controlsId?: string
}) {
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const filtersRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!openMenu) return
    const close = (event: MouseEvent) => {
      if (!filtersRef.current?.contains(event.target as Node)) setOpenMenu(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [openMenu])

  const filters = props.filters
  const active = hasActiveFilters(filters)
  const statuses = filters.status && !props.statusOptions.includes(filters.status)
    ? [filters.status, ...props.statusOptions]
    : props.statusOptions
  const assignees = withSelectedOption(
    [UNASSIGNED, ...props.assigneeOptions.filter((option) => option.value !== UNASSIGNED.value)],
    filters.assignee,
  )
  const selectedTypeLabel = optionLabel(TYPE_OPTIONS, filters.type)
  const priorityLabel = optionLabel(PRIORITY_OPTIONS, filters.priority)
  const assigneeLabel = optionLabel(assignees, filters.assignee)

  const tags: Array<{ key: FilterKey; label: string }> = []
  if (filters.type !== 'ALL') tags.push({ key: 'type', label: selectedTypeLabel })
  if (filters.status) tags.push({ key: 'status', label: filters.status })
  if (filters.assignee) tags.push({ key: 'assignee', label: assigneeLabel })
  if (filters.priority) tags.push({ key: 'priority', label: priorityLabel })

  const removeTag = (key: FilterKey) => {
    if (key === 'type') props.onFilterChange('type', 'ALL', true)
    else if (key === 'status') props.onFilterChange('status', '', true)
    else if (key === 'assignee') props.onFilterChange('assignee', '', true)
    else props.onFilterChange('priority', '', true)
  }

  const pick = <K extends FilterKey>(key: K, value: IssueFilters[K]) => {
    props.onFilterChange(key, value, true)
    setOpenMenu(null)
  }

  return (
    <div className="ds-pane-inner">
      <div className="ds-pane-head">
        <span>事项</span>
        <span className="ds-count">{props.loading ? '…' : props.items.length}</span>
        <span className="ds-spacer" />
        <button
          type="button"
          className="ds-icon-btn"
          title="刷新事项"
          aria-label="刷新事项"
          disabled={props.loading}
          onClick={props.onRefresh}
        >
          <RefreshIcon />
        </button>
        {props.onCollapse ? (
          <button
            type="button"
            className="ds-icon-btn"
            title="收起事项列表"
            aria-label="收起事项列表"
            aria-expanded
            aria-controls={props.controlsId}
            onClick={props.onCollapse}
          >
            <ChevronLeftIcon />
          </button>
        ) : null}
      </div>

      <div className="ds-search-wrap">
        <label className="ds-search-box">
          <SearchIcon />
          <input
            className="ds-search-input"
            type="search"
            value={filters.keyword}
            placeholder="搜索编号或标题…"
            aria-label="搜索事项编号或标题"
            autoComplete="off"
            onChange={(event) => props.onFilterChange('keyword', event.target.value)}
          />
          {filters.keyword ? (
            <button
              type="button"
              className="ds-search-clear"
              aria-label="清除搜索"
              onClick={() => props.onFilterChange('keyword', '', true)}
            >
              ×
            </button>
          ) : null}
        </label>
      </div>

      <div className="ds-filter-row" ref={filtersRef}>
        <FilterMenu
          id="type"
          label={selectedTypeLabel}
          active={filters.type !== 'ALL'}
          open={openMenu === 'type'}
          onToggle={() => setOpenMenu((value) => (value === 'type' ? null : 'type'))}
        >
          {TYPE_OPTIONS.map((option) => (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={filters.type === option.value}
              onPick={() => pick('type', option.value)}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="status"
          label={filters.status || '全部状态'}
          active={Boolean(filters.status)}
          open={openMenu === 'status'}
          onToggle={() => setOpenMenu((value) => (value === 'status' ? null : 'status'))}
        >
          <OptionButton label="全部状态" selected={!filters.status} onPick={() => pick('status', '')} />
          {statuses.map((status) => (
            <OptionButton
              key={status}
              label={status}
              selected={filters.status === status}
              onPick={() => pick('status', status)}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="assignee"
          label={filters.assignee ? assigneeLabel : '全部负责人'}
          active={Boolean(filters.assignee)}
          open={openMenu === 'assignee'}
          onToggle={() => setOpenMenu((value) => (value === 'assignee' ? null : 'assignee'))}
        >
          <OptionButton label="全部负责人" selected={!filters.assignee} onPick={() => pick('assignee', '')} />
          {assignees.map((option) => (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={filters.assignee === option.value}
              onPick={() => pick('assignee', option.value)}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="priority"
          label={filters.priority ? priorityLabel : '更多筛选'}
          active={Boolean(filters.priority)}
          open={openMenu === 'priority'}
          onToggle={() => setOpenMenu((value) => (value === 'priority' ? null : 'priority'))}
        >
          {PRIORITY_OPTIONS.map((option) => (
            <OptionButton
              key={option.value || 'all'}
              label={option.label}
              selected={filters.priority === option.value}
              onPick={() => pick('priority', option.value)}
            />
          ))}
        </FilterMenu>

        {active ? (
          <button type="button" className="ds-chip is-clear" onClick={props.onClearFilters}>
            清除
          </button>
        ) : null}
      </div>

      {tags.length > 0 ? (
        <div className="ds-active-filters" aria-label="已选筛选条件">
          {tags.map((tag) => (
            <span key={tag.key} className="ds-filter-tag">
              {tag.label}
              <button type="button" aria-label={`移除筛选 ${tag.label}`} onClick={() => removeTag(tag.key)}>
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {props.error ? <div className="ds-error" style={{ margin: '8px 12px 0' }}>{props.error.message}</div> : null}

      <div className="ds-list-scroll" role="listbox" aria-label="事项列表">
        {props.items.length === 0 ? (
          <ListEmpty
            loading={props.loading}
            active={active}
            keyword={filters.keyword}
            onClear={props.onClearFilters}
          />
        ) : (
          props.items.map((issue) => {
            const selected = issue.code === props.selected
            return (
              <button
                key={issue.code}
                type="button"
                role="option"
                aria-selected={selected}
                className={`ds-issue-row${selected ? ' is-selected' : ''}`}
                onClick={() => props.onSelect(issue.code)}
              >
                <span className="ds-issue-code">#{issue.code}</span>
                <span className="ds-issue-body">
                  <span className="ds-issue-title">{issue.title}</span>
                  <span className="ds-issue-meta">
                    <span className={`ds-pill ${statusTone(issue.statusType, issue.statusName)}`}>
                      <span className="ds-dot" />
                      {issue.statusName || '未知状态'}
                    </span>
                    <span className={`ds-type-label ${issue.type.toLowerCase()}`}>
                      {typeLabel(issue.type)}
                    </span>
                  </span>
                </span>
                <span className="ds-assignee">{issue.assigneeName || '未指派'}</span>
              </button>
            )
          })
        )}
      </div>

      <div className="ds-list-foot">
        <span>
          <strong>{props.items.length}</strong> 个事项
        </span>
        <span className="ds-spacer" />
        {props.meta ? (
          <span title={new Date(props.meta.fetchedAt).toLocaleString()}>
            {props.loading ? '更新中…' : props.meta.stale ? '缓存数据' : `更新于 ${relativeTime(props.meta.fetchedAt)}`}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function FilterMenu(props: {
  id: string
  label: string
  active: boolean
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <span className="ds-filter">
      <button
        type="button"
        className={`ds-chip${props.active ? ' is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={props.open}
        onClick={props.onToggle}
      >
        {props.label}
        <span className="ds-chev" aria-hidden="true">
          ▾
        </span>
      </button>
      {props.open ? (
        <div className="ds-popover" role="menu" aria-label={props.label}>
          {props.children}
        </div>
      ) : null}
    </span>
  )
}

function OptionButton(props: { label: string; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={props.selected}
      className={props.selected ? 'is-on' : undefined}
      onClick={props.onPick}
    >
      {props.label}
    </button>
  )
}

function ListEmpty(props: { loading?: boolean; active: boolean; keyword: string; onClear: () => void }) {
  if (props.loading) {
    return (
      <div className="ds-list-empty">
        <div className="ds-empty-icon">
          <InboxIcon />
        </div>
        <strong>加载中…</strong>
        <p>正在读取当前范围下的事项。</p>
      </div>
    )
  }
  if (props.active) {
    return (
      <div className="ds-list-empty">
        <div className="ds-empty-icon">
          <SearchIcon />
        </div>
        <strong>没有匹配的事项</strong>
        <p>
          {props.keyword.trim()
            ? `关键字「${props.keyword.trim()}」没有结果，换个关键字或放宽筛选。`
            : '当前筛选条件下没有结果，试试清除部分条件。'}
        </p>
        <button type="button" className="ds-empty-button" onClick={props.onClear}>
          清除筛选
        </button>
      </div>
    )
  }
  return (
    <div className="ds-list-empty">
      <div className="ds-empty-icon">
        <InboxIcon />
      </div>
      <strong>该迭代暂无事项</strong>
      <p>切换迭代或刷新后再试，也可以直接打开对话让 Agent 查询。</p>
    </div>
  )
}

function optionLabel(options: FilterOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

function withSelectedOption(options: FilterOption[], value: string): FilterOption[] {
  if (!value || options.some((option) => option.value === value)) return options
  return [...options, { value, label: value === UNASSIGNED.value ? UNASSIGNED.label : `用户 #${value}` }]
}


