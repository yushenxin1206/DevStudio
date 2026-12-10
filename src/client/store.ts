import type { Comment, IssueDetail, IssueRelation, IssueSummary, IterationSummary, ProjectSummary } from '../domain.js'
import { ApiError, api } from './api.js'

export type Scope = 'projects' | 'iterations' | 'issues' | 'detail' | 'open' | 'health'
export type ColumnKey = 'scope' | 'issues'

export interface ColumnLayout {
  collapsed: Record<ColumnKey, boolean>
}

export interface IssueFilters {
  keyword: string
  type: string
  status: string
  assignee: string
  priority: string
}

export interface FilterOption {
  value: string
  label: string
}

const COLUMN_KEYS: ColumnKey[] = ['scope', 'issues']

export const EMPTY_FILTERS: IssueFilters = {
  keyword: '',
  type: 'ALL',
  status: '',
  assignee: '',
  priority: '',
}

export interface ApiErrorView {
  scope: Scope
  code: string
  message: string
}

export interface ViewState {
  health?: { configured: boolean; version: string; mode: 'mock' | 'real' }
  layout: ColumnLayout
  filters: IssueFilters
  projects: ProjectSummary[]
  project?: string
  iterations: IterationSummary[]
  iteration?: string
  issues: IssueSummary[]
  statusOptions: string[]
  assigneeOptions: FilterOption[]
  issueCode?: number
  detail?: IssueDetail
  comments: Comment[]
  relations: IssueRelation[]
  loading: Partial<Record<Scope, boolean>>
  errors: Partial<Record<Scope, ApiErrorView>>
  meta: Partial<Record<Scope, { stale: boolean; fetchedAt: number }>>
  opening: boolean
}

const SELECTION_KEY = 'devstudio.selection.v1'
const LAYOUT_KEY = 'devstudio.layout.v2'

const initial: ViewState = {
  layout: { collapsed: { scope: false, issues: false } },
  filters: { ...EMPTY_FILTERS },
  projects: [],
  iterations: [],
  issues: [],
  statusOptions: [],
  assigneeOptions: [],
  comments: [],
  relations: [],
  loading: {},
  errors: {},
  meta: {},
  opening: false,
}

let state: ViewState = { ...initial, ...restoreSelection(), ...restoreLayout() }
const listeners = new Set<() => void>()

let issueSeq = 0
let detailSeq = 0
let filterTimer: ReturnType<typeof setTimeout> | undefined
let optionsScope = ''

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSnapshot(): ViewState {
  return state
}

function set(patch: Partial<ViewState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function setLoading(scope: Scope, value: boolean): void {
  set({ loading: { ...state.loading, [scope]: value } })
}

function setError(scope: Scope, error: unknown): void {
  const view =
    error instanceof ApiError
      ? { scope, code: error.code, message: error.message }
      : { scope, code: 'UPSTREAM_ERROR', message: String((error as Error)?.message ?? error) }
  set({ errors: { ...state.errors, [scope]: view } })
}

function clearError(scope: Scope): void {
  if (!state.errors[scope]) return
  const next = { ...state.errors }
  delete next[scope]
  set({ errors: next })
}

function setMeta(scope: Scope, meta: { stale?: boolean; fetchedAt?: number } | undefined): void {
  set({
    meta: {
      ...state.meta,
      [scope]: { stale: meta?.stale ?? false, fetchedAt: meta?.fetchedAt ?? Date.now() },
    },
  })
}

export async function hydrate(): Promise<void> {
  try {
    const health = await api.health()
    set({
      health: { configured: health.data.auth.configured, version: health.data.version, mode: health.data.mode },
    })
  } catch (error) {
    setError('health', error)
  }
  await loadProjects(false)
  if (state.project) {
    await loadIterations(state.project, false)
  }
  if (state.project && state.iteration) {
    await loadIssues(state.project, state.iteration, false)
  }
}

export async function loadProjects(refresh: boolean): Promise<void> {
  setLoading('projects', true)
  clearError('projects')
  try {
    const result = await api.projects(refresh)
    const project = result.data.some((item) => item.name === state.project)
      ? state.project
      : result.data[0]?.name
    set({ projects: result.data, project })
    persistSelection()
    setMeta('projects', result.meta)
  } catch (error) {
    setError('projects', error)
  } finally {
    setLoading('projects', false)
  }
}

export async function loadIterations(project: string, refresh: boolean): Promise<void> {
  setLoading('iterations', true)
  clearError('iterations')
  try {
    const result = await api.iterations(project, refresh)
    const current = state.project === project ? state.iteration : undefined
    const iteration = result.data.some((item) => item.code === current)
      ? current
      : pickDefaultIteration(result.data)?.code
    set({ iterations: result.data, iteration })
    persistSelection()
    setMeta('iterations', result.meta)
  } catch (error) {
    setError('iterations', error)
  } finally {
    setLoading('iterations', false)
  }
}

export async function loadIssues(
  project: string,
  iteration: string | undefined,
  refresh: boolean,
  filters: IssueFilters = state.filters,
): Promise<void> {
  const seq = ++issueSeq
  setLoading('issues', true)
  clearError('issues')
  const scopeKey = `${project}::${iteration ?? ''}`
  try {
    const result = await api.issues(
      project,
      {
        iteration,
        type: filters.type !== 'ALL' ? filters.type : undefined,
        status: filters.status || undefined,
        assignee: filters.assignee || undefined,
        priority: filters.priority || undefined,
        keyword: filters.keyword.trim() || undefined,
      },
      refresh,
    )
    if (seq !== issueSeq) return

    const resetOptions = scopeKey !== optionsScope
    optionsScope = scopeKey
    const statuses = unique(
      result.data.map((issue) => issue.statusName).filter((value): value is string => Boolean(value)),
    )
    const assignees = assigneeOptionsFrom(result.data)
    const currentCode = state.issueCode
    const issueCode = result.data.some((item) => item.code === currentCode)
      ? currentCode
      : result.data[0]?.code
    const selectionChanged = issueCode !== currentCode

    set({
      issues: result.data,
      issueCode,
      statusOptions: resetOptions ? statuses : unique([...state.statusOptions, ...statuses]),
      assigneeOptions: resetOptions
        ? assignees
        : mergeOptions(state.assigneeOptions, assignees),
      ...(issueCode === undefined || selectionChanged
        ? { detail: undefined, comments: [], relations: [] }
        : {}),
    })
    persistSelection()
    setMeta('issues', result.meta)
    if (issueCode !== undefined && (selectionChanged || !state.detail)) {
      void loadDetail(project, issueCode)
    }
  } catch (error) {
    if (seq === issueSeq) setError('issues', error)
  } finally {
    if (seq === issueSeq) setLoading('issues', false)
  }
}

export async function loadDetail(project: string, code: number): Promise<void> {
  const seq = ++detailSeq
  setLoading('detail', true)
  clearError('detail')
  try {
    const [detail, comments, relations] = await Promise.all([
      api.issue(project, code),
      api.comments(project, code).catch(() => undefined),
      api.relations(project, code).catch(() => undefined),
    ])
    if (seq !== detailSeq) return
    set({
      detail: detail.data,
      comments: comments?.data ?? [],
      relations: relations?.data ?? [],
    })
    setMeta('detail', detail.meta)
  } catch (error) {
    if (seq === detailSeq) setError('detail', error)
  } finally {
    if (seq === detailSeq) setLoading('detail', false)
  }
}

export async function selectProject(project: string): Promise<void> {
  if (state.project === project) return
  invalidateIssueLoad()
  detailSeq += 1
  optionsScope = ''
  set({
    project,
    iterations: [],
    iteration: undefined,
    issues: [],
    issueCode: undefined,
    detail: undefined,
    comments: [],
    relations: [],
    filters: { ...EMPTY_FILTERS },
    statusOptions: [],
    assigneeOptions: [],
  })
  persistSelection()
  await loadIterations(project, false)
  if (state.iteration) await loadIssues(project, state.iteration, false)
}

export async function selectIteration(iteration: string | undefined): Promise<void> {
  if (state.iteration === iteration) return
  invalidateIssueLoad()
  detailSeq += 1
  set({ iteration, issues: [], issueCode: undefined, detail: undefined, comments: [], relations: [] })
  persistSelection()
  if (state.project) await loadIssues(state.project, iteration, false)
}

export async function selectIssue(code: number): Promise<void> {
  set({ issueCode: code, detail: undefined, comments: [], relations: [] })
  clearError('open')
  persistSelection()
  if (state.project) await loadDetail(state.project, code)
}

export function updateIssueFilter<K extends keyof IssueFilters>(
  key: K,
  value: IssueFilters[K],
  immediate = false,
): void {
  set({ filters: { ...state.filters, [key]: value } })
  scheduleIssueLoad(immediate)
}

export function clearIssueFilters(): void {
  set({ filters: { ...EMPTY_FILTERS } })
  scheduleIssueLoad(true)
}

export async function refreshCurrent(): Promise<void> {
  await loadProjects(true)
  if (state.project) await loadIterations(state.project, true)
  if (state.project && state.iteration) await loadIssues(state.project, state.iteration, true)
  if (state.project && state.issueCode) await loadDetail(state.project, state.issueCode)
}

/**
 * Create or reuse the issue's single conversation. Returns the session id so
 * the panel can hand off to DSH's native chat.
 */
export async function openConversation(): Promise<string | undefined> {
  if (!state.project || !state.issueCode) return undefined
  set({ opening: true })
  clearError('open')
  try {
    const result = await api.openSession(state.project, state.issueCode)
    return result.data.sessionId
  } catch (error) {
    setError('open', error)
    return undefined
  } finally {
    set({ opening: false })
  }
}

function scheduleIssueLoad(immediate: boolean): void {
  if (!state.project) return
  if (filterTimer) {
    clearTimeout(filterTimer)
    filterTimer = undefined
  }
  if (immediate) {
    invalidateIssueLoad(false)
    void loadIssues(state.project, state.iteration, false)
    return
  }
  filterTimer = setTimeout(() => {
    filterTimer = undefined
    if (state.project) void loadIssues(state.project, state.iteration, false)
  }, 220)
}

function invalidateIssueLoad(clearTimer = true): void {
  issueSeq += 1
  if (clearTimer && filterTimer) {
    clearTimeout(filterTimer)
    filterTimer = undefined
  }
}

function persistLayout(): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(state.layout))
  } catch {
    // storage may be unavailable
  }
}

/** Toggle a sidebar; `solo` keeps only one sidebar open on narrow screens. */
export function toggleColumn(key: ColumnKey, solo = false): void {
  const collapsed = { ...state.layout.collapsed }
  const expanding = collapsed[key]
  collapsed[key] = !collapsed[key]
  if (expanding && solo) {
    for (const other of COLUMN_KEYS) {
      if (other !== key) collapsed[other] = true
    }
  }
  set({ layout: { collapsed } })
  persistLayout()
}

export function collapseColumns(keys: ColumnKey[]): void {
  const collapsed = { ...state.layout.collapsed }
  let changed = false
  for (const key of keys) {
    if (!collapsed[key]) {
      collapsed[key] = true
      changed = true
    }
  }
  if (!changed) return
  set({ layout: { collapsed } })
  persistLayout()
}

export function hasActiveFilters(filters: IssueFilters): boolean {
  return (
    filters.keyword.trim() !== '' ||
    filters.type !== 'ALL' ||
    filters.status !== '' ||
    filters.assignee !== '' ||
    filters.priority !== ''
  )
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

/** Prefer the active iteration, then the one with the latest start date. */
function pickDefaultIteration(iterations: IterationSummary[]): IterationSummary | undefined {
  if (iterations.length === 0) return undefined
  const active = iterations.filter((item) => item.status === 'PROCESSING')
  const pool = active.length > 0 ? active : iterations
  return [...pool].sort((left, right) => iterationTime(right) - iterationTime(left))[0] ?? iterations[0]
}

function iterationTime(iteration: IterationSummary): number {
  const start = Date.parse(iteration.startDate ?? '')
  if (!Number.isNaN(start)) return start
  const end = Date.parse(iteration.endDate ?? '')
  return Number.isNaN(end) ? 0 : end
}

function mergeOptions(previous: FilterOption[], next: FilterOption[]): FilterOption[] {
  const map = new Map(previous.map((option) => [option.value, option]))
  for (const option of next) map.set(option.value, option)
  return [...map.values()]
}

function assigneeOptionsFrom(issues: IssueSummary[]): FilterOption[] {
  const map = new Map<string, string>()
  for (const issue of issues) {
    if (!issue.assigneeId || issue.assigneeId === '0') continue
    map.set(issue.assigneeId, issue.assigneeName || `用户 #${issue.assigneeId}`)
  }
  return [...map.entries()].map(([value, label]) => ({ value, label }))
}

function persistSelection(): void {
  try {
    localStorage.setItem(
      SELECTION_KEY,
      JSON.stringify({ project: state.project, iteration: state.iteration, issueCode: state.issueCode }),
    )
  } catch {
    // storage may be unavailable
  }
}

function restoreSelection(): Partial<ViewState> {
  try {
    const raw = localStorage.getItem(SELECTION_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { project?: string; iteration?: string; issueCode?: number }
    return {
      project: parsed.project,
      iteration: parsed.iteration,
      issueCode: typeof parsed.issueCode === 'number' ? parsed.issueCode : undefined,
    }
  } catch {
    return {}
  }
}

function restoreLayout(): Partial<ViewState> {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { collapsed?: Partial<Record<ColumnKey, boolean>> }
    const collapsed = { ...initial.layout.collapsed }
    for (const key of COLUMN_KEYS) {
      if (typeof parsed.collapsed?.[key] === 'boolean') collapsed[key] = parsed.collapsed[key] as boolean
    }
    return { layout: { collapsed } }
  } catch {
    return {}
  }
}
