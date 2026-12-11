import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { IssueSummary } from '../domain.js'
import { SearchIcon, RefreshIcon, ChevronLeftIcon, InboxIcon } from './Icons.js'
import { relativeTime, priorityBadge, statusTone, typeLabel } from './presentation.js'
import {
  hasActiveFilters,
  type ApiErrorView,
  type FilterOption,
  type IssueFilters,
} from './store.js'

const TYPE_OPTIONS: FilterOption[] = [
  { value: 'REQUIREMENT', label: '需求' },
  { value: 'DEFECT', label: '缺陷' },
  { value: 'MISSION', label: '任务' },
  { value: 'EPIC', label: '史诗' },
  { value: 'SUB_TASK', label: '子任务' },
]

const PRIORITY_OPTIONS: FilterOption[] = [
  { value: '3', label: 'P3 · 紧急' },
  { value: '2', label: 'P2 · 高' },
  { value: '1', label: 'P1 · 中' },
  { value: '0', label: 'P0 · 低' },
]

const UNASSIGNED: FilterOption = { value: 'UNSPECIFIC', label: '未指派' }

type ArrayFilterKey = 'types' | 'statusIds' | 'assignees' | 'priorities'

export function IssueList(props: {
  items: IssueSummary[]
  selected?: number
  onSelect: (code: number) => void
  loading?: boolean
  error?: ApiErrorView
  meta?: { stale: boolean; fetchedAt: number }
  filters: IssueFilters
  statusOptions: FilterOption[]
  assigneeOptions: FilterOption[]
  showCompleted: boolean
  onFilterChange: <K extends keyof IssueFilters>(key: K, value: IssueFilters[K], immediate?: boolean) => void
  onToggleCompleted: () => void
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
  const statuses = withSelected(props.statusOptions, filters.statusIds, (value) => `状态 #${value}`)
  const assignees = withSelected(
    [UNASSIGNED, ...props.assigneeOptions.filter((option) => option.value !== UNASSIGNED.value)],
    filters.assignees,
    (value) => (value === UNASSIGNED.value ? UNASSIGNED.label : `用户 #${value}`),
  )

  const tags: Array<{ key: ArrayFilterKey; value: string; label: string }> = []
  for (const value of filters.types) tags.push({ key: 'types', value, label: optionLabel(TYPE_OPTIONS, value) })
  for (const value of filters.statusIds) tags.push({ key: 'statusIds', value, label: optionLabel(statuses, value) })
  for (const value of filters.assignees) tags.push({ key: 'assignees', value, label: optionLabel(assignees, value) })
  for (const value of filters.priorities) {
    tags.push({ key: 'priorities', value, label: optionLabel(PRIORITY_OPTIONS, value) })
  }

  const toggle = (key: ArrayFilterKey, value: string) => {
    const current = filters[key]
    const next = current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]
    props.onFilterChange(key, next, true)
  }

  /** `未指派` is exclusive: it never mixes with a concrete user id. */
  const toggleAssignee = (value: string) => {
    const current = filters.assignees
    if (value === UNASSIGNED.value) {
      props.onFilterChange('assignees', current.includes(value) ? [] : [value], true)
      return
    }
    const rest = current.filter((item) => item !== UNASSIGNED.value)
    props.onFilterChange(
      'assignees',
      rest.includes(value) ? rest.filter((item) => item !== value) : [...rest, value],
      true,
    )
  }

  const clearGroup = (key: ArrayFilterKey) => {
    props.onFilterChange(key, [], true)
    setOpenMenu(null)
  }

  const typeLabelText = groupLabel('全部类型', '类型', filters.types, (value) => optionLabel(TYPE_OPTIONS, value))
  const statusLabelText = groupLabel('全部状态', '状态', filters.statusIds, (value) => optionLabel(statuses, value))
  const assigneeLabelText = groupLabel('全部负责人', '负责人', filters.assignees, (value) =>
    optionLabel(assignees, value),
  )
  const priorityLabelText = groupLabel('全部优先级', '优先级', filters.priorities, (value) =>
    optionLabel(PRIORITY_OPTIONS, value),
  )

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
          label={typeLabelText}
          active={filters.types.length > 0}
          open={openMenu === 'type'}
          onToggle={() => setOpenMenu((value) => (value === 'type' ? null : 'type'))}
        >
          <OptionButton
            label="全部类型"
            selected={filters.types.length === 0}
            onPick={() => clearGroup('types')}
          />
          {TYPE_OPTIONS.map((option) => (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={filters.types.includes(option.value)}
              onPick={() => toggle('types', option.value)}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="status"
          label={statusLabelText}
          active={filters.statusIds.length > 0}
          open={openMenu === 'status'}
          onToggle={() => setOpenMenu((value) => (value === 'status' ? null : 'status'))}
        >
          <OptionButton
            label="全部状态"
            selected={filters.statusIds.length === 0}
            onPick={() => clearGroup('statusIds')}
          />
          {statuses.map((status) => (
            <OptionButton
              key={status.value}
              label={status.label}
              selected={filters.statusIds.includes(status.value)}
              onPick={() => {
                // Picking a finished status needs the list that contains it.
                if (status.completed && !props.showCompleted) props.onToggleCompleted()
                toggle('statusIds', status.value)
              }}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="assignee"
          label={assigneeLabelText}
          active={filters.assignees.length > 0}
          open={openMenu === 'assignee'}
          onToggle={() => setOpenMenu((value) => (value === 'assignee' ? null : 'assignee'))}
        >
          <OptionButton
            label="全部负责人"
            selected={filters.assignees.length === 0}
            onPick={() => clearGroup('assignees')}
          />
          {assignees.map((option) => (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={filters.assignees.includes(option.value)}
              onPick={() => toggleAssignee(option.value)}
            />
          ))}
        </FilterMenu>

        <FilterMenu
          id="priority"
          label={priorityLabelText}
          active={filters.priorities.length > 0}
          open={openMenu === 'priority'}
          onToggle={() => setOpenMenu((value) => (value === 'priority' ? null : 'priority'))}
        >
          <OptionButton
            label="全部优先级"
            selected={filters.priorities.length === 0}
            onPick={() => clearGroup('priorities')}
          />
          {PRIORITY_OPTIONS.map((option) => (
            <OptionButton
              key={option.value}
              label={option.label}
              selected={filters.priorities.includes(option.value)}
              onPick={() => toggle('priorities', option.value)}
            />
          ))}
        </FilterMenu>

        <button
          type="button"
          className={`ds-chip${props.showCompleted ? ' is-active' : ''}`}
          aria-pressed={props.showCompleted}
          title={props.showCompleted ? '隐藏已完成/已关闭事项' : '显示已完成/已关闭事项'}
          onClick={props.onToggleCompleted}
        >
          {props.showCompleted ? '隐藏已结束' : '显示已结束'}
        </button>

        {active ? (
          <button type="button" className="ds-chip is-clear" onClick={props.onClearFilters}>
            清除
          </button>
        ) : null}
      </div>

      {tags.length > 0 ? (
        <div className="ds-active-filters" aria-label="已选筛选条件">
          {tags.map((tag) => (
            <span key={`${tag.key}:${tag.value}`} className="ds-filter-tag">
              {tag.label}
              <button
                type="button"
                aria-label={`移除筛选 ${tag.label}`}
                onClick={() => toggle(tag.key, tag.value)}
              >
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
            const priority = priorityBadge(issue.priorityCode, issue.priority)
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
                    {/* Fixed order: type → status → priority. */}
                    <span className={`ds-type-label ${issue.type.toLowerCase()}`}>
                      {typeLabel(issue.type)}
                    </span>
                    <span className={`ds-pill ${statusTone(issue.statusType, issue.statusName)}`}>
                      <span className="ds-dot" />
                      {issue.statusName || '未知状态'}
                    </span>
                    {priority ? (
                      <span
                        className={`ds-pill ds-priority ${priority.tone}`}
                        title={`优先级：${priority.label}`}
                      >
                        {priority.label}
                      </span>
                    ) : null}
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
      role="menuitemcheckbox"
      aria-checked={props.selected}
      className={props.selected ? 'is-on' : undefined}
      onClick={props.onPick}
    >
      <span className="ds-check" aria-hidden="true">
        {props.selected ? '✓' : ''}
      </span>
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

function withSelected(
  options: FilterOption[],
  values: string[],
  fallback: (value: string) => string,
): FilterOption[] {
  const map = new Map(options.map((option) => [option.value, option]))
  for (const value of values) {
    if (!map.has(value)) map.set(value, { value, label: fallback(value) })
  }
  return [...map.values()]
}

function groupLabel(
  all: string,
  prefix: string,
  values: string[],
  labelOf: (value: string) => string,
): string {
  if (values.length === 0) return all
  if (values.length === 1) return labelOf(values[0]!)
  return `${prefix} · ${values.length}`
}


