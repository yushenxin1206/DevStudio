import type { Comment, IssueDetail, IssueRelation, IssueSummary, IterationSummary, ProjectSummary } from '../domain.js'
import { assigneeOptionsFrom, pickDefaultIteration, resolveIterationSelection } from './presentation.js'
import { ApiError, api } from './api.js'
import { takeIssueReveal } from './reveal.js'

export type Scope = 'projects' | 'iterations' | 'issues' | 'detail' | 'relations' | 'open' | 'health'
export type ColumnKey = 'scope' | 'issues'

/** One visited issue in the detail panel's navigation stack. */
export interface TrailNode {
  code: number
  type: string
  title?: string
  statusName?: string
}

export const MAX_TRAIL = 5

export interface ColumnLayout {
  collapsed: Record<ColumnKey, boolean>
}

export interface IssueFilters {
  keyword: string
  types: string[]
  statusIds: string[]
  assignees: string[]
  priorities: string[]
}

export interface FilterOption {
  value: string
  label: string
  /** Status options only: finished statuses stay hidden until explicitly shown. */
  completed?: boolean
}

const COLUMN_KEYS: ColumnKey[] = ['scope', 'issues']

export const EMPTY_FILTERS: IssueFilters = {
  keyword: '',
  types: [],
  statusIds: [],
  assignees: [],
  priorities: [],
}

export type ApiErrorKind =
  | 'permission'
  | 'network'
  | 'not_found'
  | 'rate_limit'
  | 'upstream'

export interface ApiErrorView {
  scope: Scope
  code: string
  message: string
  kind: ApiErrorKind
}

/** The one-click remedy matching the reason the list hides a revealed issue. */
export type RevealNoticeAction = 'show-completed' | 'clear-filters' | 'refresh-issues'

/** Why a revealed issue is not in the list around it, in the user's own terms. */
export interface RevealNotice {
  text: string
  action?: RevealNoticeAction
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
  statusOptions: FilterOption[]
  assigneeOptions: FilterOption[]
  /** Whether the iteration list includes finished iterations. */
  showCompletedIterations: boolean
  /** Whether the issue list includes finished issues. */
  showCompletedIssues: boolean
  issueCode?: number
  detail?: IssueDetail
  comments: Comment[]
  relations: IssueRelation[]
  /** True when the issue type has no readable relation source in CODING. */
  relationsUnsupported: boolean
  /** Detail navigation stack; the active node is `trail[trailIndex]`. */
  trail: TrailNode[]
  trailIndex: number
  /** Short-lived toast copy, e.g. after a scope switch resets the path. */
  notice?: string
  /** Persistent explanation after a conversation shortcut lands off-list. */
  revealNotice?: RevealNotice
  loading: Partial<Record<Scope, boolean>>
  errors: Partial<Record<Scope, ApiErrorView>>
  meta: Partial<Record<Scope, { stale: boolean; fetchedAt: number }>>
  opening: boolean
  /** True while a manual "refresh all" sweep runs; the panel stays read-only until it ends. */
  refreshing: boolean
}

const SELECTION_KEY = 'devstudio.selection.v2'
const LAYOUT_KEY = 'devstudio.layout.v2'
const FILTERS_KEY = 'devstudio.filters.v1'
const ITERATION_FILTER_KEY = 'devstudio.iteration-filter.v1'
const ISSUE_FILTER_KEY = 'devstudio.issue-filter.v1'
const TRAIL_KEY = 'devstudio.trail.v1'

/**
 * Project+iteration whose option labels are currently cached. Declared before
 * `state` because `restoreFilters()` runs while the initial state is built.
 */
let optionScope = ''

/** Last project/iteration pick; `sessionStorage`-backed, see `persistSelection`. */
interface SelectionMemory {
  project?: string
  iteration?: string
  /** Default iteration when `iteration` was picked, so a newer default can win. */
  defaultIteration?: string
}

/**
 * Session-scoped selection memory. A page refresh and panel remounts keep it,
 * quitting the app clears it, and deactivating the plugin drops it explicitly
 * through `clearSelectionMemory`. Declared before `state` because the initial
 * state and `restoreFilters()` read it.
 */
let memory: SelectionMemory = readSelection()

const initial: ViewState = {
  layout: { collapsed: { scope: false, issues: false } },
  filters: { ...EMPTY_FILTERS },
  projects: [],
  iterations: [],
  issues: [],
  statusOptions: [],
  assigneeOptions: [],
  showCompletedIterations: false,
  showCompletedIssues: false,
  comments: [],
  relations: [],
  relationsUnsupported: false,
  trail: [],
  trailIndex: 0,
  loading: {},
  errors: {},
  meta: {},
  opening: false,
  refreshing: false,
}

let state: ViewState = {
  ...initial,
  ...restoreSelection(),
  ...restoreLayout(),
  ...restoreFilters(),
  ...restoreIterationFilter(),
  ...restoreIssueFilter(),
  ...restoreTrail(),
}
const listeners = new Set<() => void>()

let issueSeq = 0
let detailSeq = 0
let relationsSeq = 0
let filterTimer: ReturnType<typeof setTimeout> | undefined
let noticeTimer: ReturnType<typeof setTimeout> | undefined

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
  const code = error instanceof ApiError ? error.code : 'UPSTREAM_ERROR'
  const message =
    error instanceof ApiError ? error.message : String((error as Error)?.message ?? error)
  set({
    errors: {
      ...state.errors,
      [scope]: { scope, code, message, kind: errorKind(code) },
    },
  })
}

/** Group upstream failures so the UI can tell "not supported" apart from network/auth. */
function errorKind(code: string): ApiErrorKind {
  switch (code) {
    case 'FORBIDDEN':
    case 'AUTH_REQUIRED':
    case 'AUTH_EXPIRED':
      return 'permission'
    case 'NOT_FOUND':
      return 'not_found'
    case 'RATE_LIMITED':
      return 'rate_limit'
    case 'NETWORK_OFFLINE':
    case 'DSH_UNAVAILABLE':
      return 'network'
    default:
      return 'upstream'
  }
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
  // Panel remounts and page refreshes both keep the restored path stack: the
  // active node stays selected and its ancestors stay in the breadcrumb.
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
    const projectChanged = project !== state.project
    const pathInvalid = state.trail.length > 0 && projectChanged
    set({
      projects: result.data,
      project,
      // A project that vanished falls back to the first one; its iteration must
      // not leak into the new project.
      ...(projectChanged ? { iteration: undefined } : {}),
      ...(pathInvalid
        ? { trail: [], trailIndex: 0, issueCode: undefined, detail: undefined, comments: [], relations: [] }
        : {}),
    })
    if (pathInvalid) persistTrail()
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
    // Reopen and refresh keep the remembered pick; the default rule only takes
    // over when nothing was picked, the pick disappeared, or a newer default
    // iteration replaced it (see `resolveIterationSelection`).
    const remembered =
      memory.project === project ? { code: memory.iteration, defaultCode: memory.defaultIteration } : {}
    const choice = resolveIterationSelection(result.data, remembered)
    const iteration = choice.code
    const pathInvalid = state.trail.length > 0 && iteration !== state.iteration
    set({
      iterations: result.data,
      iteration,
      ...(pathInvalid
        ? { trail: [], trailIndex: 0, issueCode: undefined, detail: undefined, comments: [], relations: [] }
        : {}),
    })
    if (pathInvalid) persistTrail()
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
  try {
    const result = await api.issues(
      project,
      {
        iteration,
        types: filters.types,
        statusIds: filters.statusIds,
        statusTypes: state.showCompletedIssues ? undefined : ['TODO', 'PROCESSING'],
        assignees: filters.assignees,
        priorities: filters.priorities,
        keyword: filters.keyword.trim() || undefined,
      },
      refresh,
    )
    if (seq !== issueSeq) return

    const statuses = optionsFrom(
      result.data.map((issue) =>
        issue.statusId !== undefined && issue.statusName
          ? {
              value: String(issue.statusId),
              label: issue.statusName,
              completed: issue.statusType === 'COMPLETED',
            }
          : undefined,
      ),
    )
    // Options belong to one project+iteration scope. Reusing them across scopes
    // would keep stale user ids that CODING silently ignores.
    const scope = scopeKey(project, iteration)
    const sameScope = scope === optionScope
    optionScope = scope
    const assignees = assigneeOptionsFrom(result.data, sameScope ? state.assigneeOptions : [])
    const trailNode = state.trail[state.trailIndex]
    const trailActive = state.trail.length > 0
    const currentCode = state.issueCode
    const issueCode = trailActive
      ? currentCode
      : result.data.some((item) => item.code === currentCode)
        ? currentCode
        : result.data[0]?.code
    const selectionChanged = issueCode !== currentCode
    // A restored path selects its active node even when that node is outside the
    // current list scope (e.g. a related defect), so the detail must follow the
    // trail rather than the list selection.
    const detailCode = trailActive ? trailNode?.code : issueCode

    set({
      issues: result.data,
      issueCode,
      statusOptions: mergeOptions(sameScope ? state.statusOptions : [], statuses),
      assigneeOptions: assignees,
      ...(!trailActive && (issueCode === undefined || selectionChanged)
        ? { detail: undefined, comments: [], relations: [] }
        : {}),
      // The explanation only describes why the list lacks the issue; once a
      // reload brings it back (filters cleared, finished list shown) it is stale.
      ...(state.revealNotice !== undefined &&
      state.issueCode !== undefined &&
      result.data.some((item) => item.code === state.issueCode)
        ? { revealNotice: undefined }
        : {}),
    })
    persistSelection()
    persistFilters()
    setMeta('issues', result.meta)
    if (
      detailCode !== undefined &&
      (trailActive ? state.detail?.code !== detailCode : selectionChanged || !state.detail)
    ) {
      void loadDetail(project, detailCode)
    }
  } catch (error) {
    if (seq === issueSeq) setError('issues', error)
  } finally {
    if (seq === issueSeq) setLoading('issues', false)
  }
}

export async function loadDetail(project: string, code: number): Promise<void> {
  const seq = ++detailSeq
  relationsSeq += 1
  setLoading('detail', true)
  setLoading('relations', false)
  clearError('detail')
  clearError('relations')
  try {
    const [detail, comments] = await Promise.all([
      api.issue(project, code),
      api.comments(project, code).catch(() => undefined),
    ])
    if (seq !== detailSeq) return
    // CODING only exposes a requirement-side read API, so only requirements
    // are allowed to issue the relation request.
    const relationsSupported = detail.data.type === 'REQUIREMENT'
    set({
      detail: detail.data,
      comments: comments?.data ?? [],
      relations: [],
      relationsUnsupported: !relationsSupported,
    })
    setMeta('detail', detail.meta)
    syncTrailWithDetail(code, detail.data)
    if (relationsSupported) await loadRelationsFor(project, code, seq)
  } catch (error) {
    if (seq === detailSeq) setError('detail', error)
  } finally {
    if (seq === detailSeq) setLoading('detail', false)
  }
}

/** Load the requirement-side relation list; callers must verify the issue type. */
async function loadRelationsFor(project: string, code: number, detailSeqAtStart: number): Promise<void> {
  const seq = ++relationsSeq
  setLoading('relations', true)
  clearError('relations')
  try {
    const result = await api.relations(project, code)
    if (seq !== relationsSeq || detailSeqAtStart !== detailSeq) return
    set({ relations: result.data, relationsUnsupported: false })
  } catch (error) {
    if (seq === relationsSeq && detailSeqAtStart === detailSeq) setError('relations', error)
  } finally {
    if (seq === relationsSeq) setLoading('relations', false)
  }
}

/** Reload only the relation section of the active node, bypassing the TTL cache. */
export async function retryRelations(): Promise<void> {
  const node = activeTrailNode()
  if (!node || !state.project) return
  if (state.detail?.type !== 'REQUIREMENT') {
    set({ relations: [], relationsUnsupported: true })
    clearError('relations')
    return
  }
  const seq = ++relationsSeq
  setLoading('relations', true)
  clearError('relations')
  try {
    const result = await api.relations(state.project, node.code, true)
    if (seq !== relationsSeq || activeTrailNode()?.code !== node.code) return
    set({ relations: result.data, relationsUnsupported: false })
  } catch (error) {
    if (seq === relationsSeq) setError('relations', error)
  } finally {
    if (seq === relationsSeq) setLoading('relations', false)
  }
}

export async function selectProject(project: string): Promise<void> {
  if (state.project === project) return
  invalidateIssueLoad()
  detailSeq += 1
  const resetPath = state.trail.length > 1
  // A new project invalidates the cached option labels entirely.
  optionScope = ''
  set({
    project,
    iterations: [],
    iteration: undefined,
    issues: [],
    issueCode: undefined,
    detail: undefined,
    comments: [],
    relations: [],
    trail: [],
    trailIndex: 0,
    filters: { ...EMPTY_FILTERS },
    statusOptions: [],
    assigneeOptions: [],
    revealNotice: undefined,
  })
  persistSelection()
  persistFilters()
  persistTrail()
  if (resetPath) notify('已重置浏览路径')
  await loadIterations(project, false)
  if (state.iteration) await loadIssues(project, state.iteration, false)
}

export async function selectIteration(iteration: string | undefined): Promise<void> {
  if (state.iteration === iteration) return
  invalidateIssueLoad()
  detailSeq += 1
  const resetPath = state.trail.length > 1
  // Options are scope-bound; drop them before the next list arrives.
  optionScope = ''
  set({
    iteration,
    issues: [],
    issueCode: undefined,
    detail: undefined,
    comments: [],
    relations: [],
    trail: [],
    trailIndex: 0,
    statusOptions: [],
    assigneeOptions: [],
    revealNotice: undefined,
  })
  persistSelection()
  persistTrail()
  if (resetPath) notify('已重置浏览路径')
  if (state.project) await loadIssues(state.project, iteration, false)
}

/** Show or hide finished iterations; the choice survives a page refresh. */
export function toggleCompletedIterations(): void {
  const showCompletedIterations = !state.showCompletedIterations
  set({ showCompletedIterations })
  try {
    localStorage.setItem(ITERATION_FILTER_KEY, showCompletedIterations ? 'all' : 'active')
  } catch {
    // storage may be unavailable
  }
}

/** Show or hide finished issues; the choice survives a page refresh. */
export async function toggleCompletedIssues(): Promise<void> {
  const showCompletedIssues = !state.showCompletedIssues
  set({ showCompletedIssues })
  try {
    localStorage.setItem(ISSUE_FILTER_KEY, showCompletedIssues ? 'all' : 'active')
  } catch {
    // storage may be unavailable
  }
  await scheduleIssueLoad(true)
}

export async function selectIssue(code: number): Promise<void> {
  const summary = state.issues.find((item) => item.code === code)
  set({
    issueCode: code,
    detail: undefined,
    comments: [],
    relations: [],
    trail: [
      {
        code,
        type: summary?.type ?? 'REQUIREMENT',
        title: summary?.title,
        statusName: summary?.statusName,
      },
    ],
    trailIndex: 0,
    revealNotice: undefined,
  })
  persistTrail()
  clearError('open')
  persistSelection()
  if (state.project) await loadDetail(state.project, code)
}

/** Push a related issue onto the path stack and load its detail. */
export async function openRelated(relation: IssueRelation): Promise<void> {
  const current = activeTrailNode()
  if (!current || !state.project) return
  if (relation.code === current.code) return
  if (state.trail.length >= MAX_TRAIL) return

  const trail = [
    ...state.trail.slice(0, state.trailIndex + 1),
    {
      code: relation.code,
      type: relation.type,
      title: relation.title,
      statusName: relation.statusName,
    },
  ]
  const trailIndex = trail.length - 1
  // Highlight follows only when the target is part of the current list scope.
  const issueCode = state.issues.some((item) => item.code === relation.code)
    ? relation.code
    : state.issueCode
  detailSeq += 1
  clearError('detail')
  clearError('relations')
  set({ trail, trailIndex, issueCode, detail: undefined, comments: [], relations: [], revealNotice: undefined })
  persistTrail()
  persistSelection()
  await loadDetail(state.project, relation.code)
}

export async function goBackTrail(): Promise<void> {
  await goToTrail(state.trailIndex - 1)
}

/** Pop back to an earlier breadcrumb; later nodes are discarded. */
export async function goToTrail(index: number): Promise<void> {
  if (index < 0 || index >= state.trail.length || index === state.trailIndex) return
  const node = state.trail[index]!
  const trail = state.trail.slice(0, index + 1)
  detailSeq += 1
  clearError('detail')
  clearError('relations')
  set({
    trail,
    trailIndex: index,
    issueCode: node.code,
    detail: undefined,
    comments: [],
    relations: [],
    revealNotice: undefined,
  })
  persistTrail()
  persistSelection()
  if (state.project) await loadDetail(state.project, node.code)
}

export function updateIssueFilter<K extends keyof IssueFilters>(
  key: K,
  value: IssueFilters[K],
  immediate = false,
): void {
  const nextValue = key === 'assignees' ? (sanitizeAssignees(value) as IssueFilters[K]) : value
  set({ filters: { ...state.filters, [key]: nextValue } })
  persistFilters()
  void scheduleIssueLoad(immediate)
}

/** One canonical assignee filter value: user ids, or the exclusive UNSPECIFIC. */
function sanitizeAssignees(value: unknown): string[] {
  const unique = new Set<string>()
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = String(item).trim()
      if (text === 'UNSPECIFIC') {
        unique.add(text)
        continue
      }
      const id = canonicalUserId(text)
      if (id) unique.add(id)
    }
  }
  const ids = [...unique].filter((item) => item !== 'UNSPECIFIC')
  if (ids.length > 0) return ids
  return unique.has('UNSPECIFIC') ? ['UNSPECIFIC'] : []
}

/** `12`, `" 12"` and `"0012"` all address the same user. */
function canonicalUserId(value: string): string | undefined {
  const text = value.trim().replace(/^0+(?=\d)/, '')
  return /^[1-9]\d*$/.test(text) ? text : undefined
}

export async function clearIssueFilters(): Promise<void> {
  set({ filters: { ...EMPTY_FILTERS } })
  persistFilters()
  await scheduleIssueLoad(true)
}

/** Refresh every visible scope; the flag keeps the panel locked until the sweep ends. */
export async function refreshCurrent(): Promise<void> {
  if (state.refreshing) return
  set({ refreshing: true })
  try {
    await loadProjects(true)
    if (state.project) await loadIterations(state.project, true)
    if (state.project && state.iteration) await loadIssues(state.project, state.iteration, true)
    if (state.project && state.issueCode) await loadDetail(state.project, state.issueCode)
  } finally {
    set({ refreshing: false })
  }
}

/**
 * Create or reuse the issue's single conversation. Returns the Session id and
 * the issue's own title, so the panel can both hand off to DSH's native chat
 * and name the issue when it later asks whether to carry it to a new Workspace.
 */
export async function openConversation(): Promise<{ sessionId: string; title: string } | undefined> {
  if (!state.project || !state.issueCode) return undefined
  set({ opening: true })
  clearError('open')
  try {
    const result = await api.openSession(state.project, state.issueCode)
    return { sessionId: result.data.sessionId, title: result.data.issue.title }
  } catch (error) {
    setError('open', error)
    return undefined
  } finally {
    set({ opening: false })
  }
}

/**
 * Create or reuse the iteration's single conversation. The review panel has no
 * per-entry error surface for this action, so a failure is reported as a toast
 * where the button was clicked. The name comes back with it: a Workspace switch
 * asks the person whether to continue this iteration, and the prompt names it.
 */
export async function openIterationConversation(): Promise<{ sessionId: string; title: string } | undefined> {
  if (!state.project || !state.iteration) return undefined
  set({ opening: true })
  try {
    const result = await api.openIterationSession(state.project, state.iteration)
    return { sessionId: result.data.sessionId, title: result.data.iteration.name }
  } catch (error) {
    notify(error instanceof ApiError ? error.message : String((error as Error)?.message ?? error))
    return undefined
  } finally {
    set({ opening: false })
  }
}

/**
 * Navigate the panel to one issue, in the order project → iteration → issue.
 * The detail is read first because it names the iteration the issue belongs to,
 * while the list endpoint only answers for the scope currently selected.
 */
export async function revealIssue(project: string, issueCode: number): Promise<void> {
  if (state.revealNotice !== undefined) set({ revealNotice: undefined })
  if (state.project !== project) {
    await selectProject(project)
  } else if (state.iterations.length === 0) {
    await loadIterations(project, false)
  }

  let detail: IssueDetail
  try {
    detail = (await api.issue(project, issueCode)).data
  } catch (error) {
    // Cancel whatever the project switch started, then surface this failure in
    // the detail pane instead of leaving the old issue selected behind it.
    invalidateIssueLoad()
    detailSeq += 1
    set({ issueCode, detail: undefined, comments: [], relations: [], trail: [], trailIndex: 0 })
    setLoading('detail', false)
    reportRevealFailure(project, issueCode, error)
    return
  }

  const iteration = detail.iterationCode
  const iterationVisible = isIterationVisible(iteration)
  if (iterationVisible && iteration !== state.iteration) {
    await selectIteration(iteration)
  }
  await selectIssue(issueCode)
  explainRevealPlacement(project, issueCode, detail)
}

/** Whether the project's iteration list holds this code, whatever its status. */
function isIterationVisible(code: string | undefined): boolean {
  return code !== undefined && state.iterations.some((item) => item.code === code)
}

/**
 * The issue is still readable by code even when the list scope no longer holds
 * it. Name the actual reason instead of one sentence for every cause: a hidden
 * finished issue and an active filter need different remedies, and a failed
 * list request is reported by the issue pane rather than explained here.
 */
function explainRevealPlacement(project: string, issueCode: number, detail: IssueDetail): void {
  set({ revealNotice: describeRevealPlacement(project, issueCode, detail) })
}

function describeRevealPlacement(
  project: string,
  issueCode: number,
  detail: IssueDetail,
): RevealNotice | undefined {
  // The list never arrived, so nothing can be said about the issue's place in
  // it; `errors.issues` already tells the user the load failed.
  if (state.errors.issues) return undefined
  const iteration = detail.iterationCode
  if (iteration === undefined) {
    return { text: '该事项不在当前迭代列表中：它未关联迭代；仍按编号显示详情。' }
  }
  const label = detail.iterationName?.trim() || iteration
  if (!isIterationVisible(iteration)) {
    const projectLabel =
      state.projects.find((item) => item.name === project)?.displayName || project
    return {
      text: `该事项不在当前迭代列表中：所属迭代「${label}」已不可见，已保留项目「${projectLabel}」范围，仍按编号显示详情。`,
    }
  }
  if (state.issues.some((item) => item.code === issueCode)) return undefined
  if (detail.statusType === 'COMPLETED' && !state.showCompletedIssues) {
    return {
      text: `该事项已结束，事项列表默认不含已结束事项（迭代「${label}」）；仍按编号显示详情。`,
      action: 'show-completed',
    }
  }
  if (hasActiveFilters(state.filters)) {
    return {
      text: `该事项被当前筛选条件隐藏（迭代「${label}」）；仍按编号显示详情。`,
      action: 'clear-filters',
    }
  }
  return {
    text: `该事项不在当前迭代列表中（迭代「${label}」）：列表未返回它，可能是分页范围或权限所致；仍按编号显示详情。`,
    action: 'refresh-issues',
  }
}

/** Apply the remedy shown with the placement explanation, then re-explain. */
export async function runRevealNoticeAction(action: RevealNoticeAction): Promise<void> {
  if (action === 'show-completed') {
    if (!state.showCompletedIssues) await toggleCompletedIssues()
  } else if (action === 'clear-filters') {
    await clearIssueFilters()
  } else if (state.project) {
    await loadIssues(state.project, state.iteration, false)
  }
  // The remedy may still leave the issue filtered out (finished *and* filtered),
  // so the explanation is rebuilt from the state the list just settled into.
  if (state.project && state.issueCode !== undefined && state.detail) {
    explainRevealPlacement(state.project, state.issueCode, state.detail)
  }
}

/** Hide the placement explanation once the user has read it. */
export function dismissRevealNotice(): void {
  if (state.revealNotice === undefined) return
  set({ revealNotice: undefined })
}

/**
 * Explain a reveal whose detail could not be read. A deleted issue is a normal
 * outcome (the conversation can outlive it), so the detail pane must say what
 * the button tried to open instead of staying on a loading placeholder.
 */
function reportRevealFailure(project: string, issueCode: number, error: unknown): void {
  const notFound = error instanceof ApiError && error.code === 'NOT_FOUND'
  const code = error instanceof ApiError ? error.code : 'UPSTREAM_ERROR'
  const message = notFound
    ? `目标事项（${project}#${issueCode}）不存在或已被删除，可能已在 CODING 中删除或无权访问。`
    : `无法加载事项（${project}#${issueCode}）：${String((error as Error)?.message ?? error)}`
  set({
    errors: {
      ...state.errors,
      detail: { scope: 'detail', code, message, kind: notFound ? 'not_found' : errorKind(code) },
    },
  })
}

/** Apply the issue a bound conversation asked to reveal, once per click. */
export async function revealPendingIssue(): Promise<void> {
  const reveal = takeIssueReveal()
  if (reveal === undefined) return
  await revealIssue(reveal.project, reveal.issueCode)
}

/**
 * The conversation exists but the native chat refused to open it — typically a
 * session id the client catalog does not list. Shown in the detail panel, so a
 * click can never look like a dead button again; an entry outside the detail
 * pane asks for the toast instead.
 */
export function reportOpenFailure(error: unknown, surface: 'detail' | 'toast' = 'detail'): void {
  const message = `会话已创建，但 DSH 没有打开它：${String((error as Error)?.message ?? error)}`
  if (surface === 'toast') {
    notify(message)
    return
  }
  setError('open', new ApiError(0, 'DSH_UNAVAILABLE', message))
}

async function scheduleIssueLoad(immediate: boolean): Promise<void> {
  if (!state.project) return
  if (filterTimer) {
    clearTimeout(filterTimer)
    filterTimer = undefined
  }
  if (immediate) {
    invalidateIssueLoad(false)
    await loadIssues(state.project, state.iteration, false)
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

function activeTrailNode(): TrailNode | undefined {
  return state.trail[state.trailIndex]
}

/** Keep the active trail node's labels in sync with the loaded detail. */
function syncTrailWithDetail(code: number, detail: IssueDetail): void {
  const index = state.trailIndex
  const node = state.trail[index]
  if (!node) {
    set({
      trail: [{ code, type: detail.type, title: detail.title, statusName: detail.statusName }],
      trailIndex: 0,
    })
    persistTrail()
    return
  }
  if (node.code !== code) return
  if (node.type === detail.type && node.title === detail.title && node.statusName === detail.statusName) {
    return
  }
  const trail = state.trail.slice()
  trail[index] = { ...node, type: detail.type, title: detail.title, statusName: detail.statusName }
  set({ trail })
  persistTrail()
}

function notify(message: string): void {
  if (noticeTimer) clearTimeout(noticeTimer)
  set({ notice: message })
  noticeTimer = setTimeout(() => {
    noticeTimer = undefined
    set({ notice: undefined })
  }, 2400)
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
    filters.types.length > 0 ||
    filters.statusIds.length > 0 ||
    filters.assignees.length > 0 ||
    filters.priorities.length > 0
  )
}

/** Stable option list from records that may repeat the same id. */
function optionsFrom(items: Array<FilterOption | undefined>): FilterOption[] {
  const map = new Map<string, FilterOption>()
  for (const item of items) {
    if (item && !map.has(item.value)) map.set(item.value, item)
  }
  return [...map.values()]
}

function mergeOptions(previous: FilterOption[], next: FilterOption[]): FilterOption[] {
  const map = new Map(previous.map((option) => [option.value, option]))
  for (const option of next) map.set(option.value, option)
  return [...map.values()]
}

function scopeKey(project: string | undefined, iteration: string | undefined): string {
  return `${project ?? ''}::${iteration ?? ''}`
}

function persistTrail(): void {
  try {
    if (state.trail.length === 0 || !state.project) {
      sessionStorage.removeItem(TRAIL_KEY)
      return
    }
    sessionStorage.setItem(
      TRAIL_KEY,
      JSON.stringify({
        project: state.project,
        iteration: state.iteration,
        nodes: state.trail,
        index: state.trailIndex,
      }),
    )
  } catch {
    // storage may be unavailable
  }
}

/** Restore a refresh; a mismatched project or iteration invalidates the path. */
function restoreTrail(): Partial<ViewState> {
  try {
    const raw = sessionStorage.getItem(TRAIL_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as {
      project?: unknown
      iteration?: unknown
      nodes?: unknown
      index?: unknown
    }
    if (typeof parsed.project !== 'string' || !Array.isArray(parsed.nodes)) return {}
    const nodes = parsed.nodes.flatMap(toTrailNode)
    if (nodes.length === 0) return {}
    const index = Math.min(
      Math.max(0, typeof parsed.index === 'number' ? Math.trunc(parsed.index) : 0),
      nodes.length - 1,
    )
    return {
      project: parsed.project,
      iteration: typeof parsed.iteration === 'string' ? parsed.iteration : undefined,
      trail: nodes,
      trailIndex: index,
      issueCode: nodes[index]!.code,
    }
  } catch {
    return {}
  }
}

function toTrailNode(value: unknown): TrailNode[] {
  const record = value as {
    code?: unknown
    type?: unknown
    title?: unknown
    statusName?: unknown
  } | null
  const code = Number(record?.code)
  if (!Number.isFinite(code) || code <= 0) return []
  return [
    {
      code,
      type: typeof record?.type === 'string' ? record.type : 'REQUIREMENT',
      title: typeof record?.title === 'string' ? record.title : undefined,
      statusName: typeof record?.statusName === 'string' ? record.statusName : undefined,
    },
  ]
}

/**
 * Persist the project and iteration pick in `sessionStorage`, next to the
 * default iteration the pick was validated against. The issue path lives in
 * `TRAIL_KEY`; filters and layout have their own keys.
 */
function persistSelection(): void {
  const defaultCode =
    state.iterations.length > 0
      ? pickDefaultIteration(state.iterations)?.code
      : memory.iteration === state.iteration
        ? memory.defaultIteration
        : undefined
  const payload: SelectionMemory = {
    ...(state.project !== undefined ? { project: state.project } : {}),
    ...(state.iteration !== undefined
      ? {
          iteration: state.iteration,
          ...(defaultCode !== undefined ? { defaultIteration: defaultCode } : {}),
        }
      : {}),
  }
  memory = payload
  try {
    sessionStorage.setItem(SELECTION_KEY, JSON.stringify(payload))
  } catch {
    // storage may be unavailable
  }
}

function readSelection(): SelectionMemory {
  try {
    const raw = sessionStorage.getItem(SELECTION_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const selection: SelectionMemory = {}
    if (typeof parsed.project === 'string') selection.project = parsed.project
    if (typeof parsed.iteration === 'string') selection.iteration = parsed.iteration
    if (typeof parsed.defaultIteration === 'string') selection.defaultIteration = parsed.defaultIteration
    return selection
  } catch {
    return {}
  }
}

function restoreSelection(): Partial<ViewState> {
  const selection: Partial<ViewState> = {}
  if (memory.project !== undefined) selection.project = memory.project
  if (memory.iteration !== undefined) selection.iteration = memory.iteration
  return selection
}

/**
 * Drop the remembered project/iteration/issue. Called when the plugin is
 * deactivated or uninstalled; quitting the app clears the same storage by
 * itself because the memory lives in `sessionStorage`.
 */
export function clearSelectionMemory(): void {
  memory = {}
  state = {
    ...state,
    project: undefined,
    iterations: [],
    iteration: undefined,
    issues: [],
    issueCode: undefined,
    detail: undefined,
    comments: [],
    relations: [],
    trail: [],
    trailIndex: 0,
  }
  try {
    sessionStorage.removeItem(SELECTION_KEY)
    sessionStorage.removeItem(TRAIL_KEY)
  } catch {
    // storage may be unavailable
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

/** Filters, their option labels and the scope those labels belong to. */
function persistFilters(): void {
  try {
    localStorage.setItem(
      FILTERS_KEY,
      JSON.stringify({
        filters: state.filters,
        statusOptions: state.statusOptions,
        assigneeOptions: state.assigneeOptions,
        optionScope,
      }),
    )
  } catch {
    // storage may be unavailable
  }
}

function restoreFilters(): Partial<ViewState> {
  try {
    const raw = localStorage.getItem(FILTERS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as {
      filters?: Partial<IssueFilters>
      statusOptions?: unknown
      assigneeOptions?: unknown
      optionScope?: unknown
    }
    const filters = parsed.filters ?? {}
    const selection = restoreSelection()
    const scope = scopeKey(selection.project, selection.iteration)
    // Option labels are only valid for the scope they were aggregated in.
    const scoped = parsed.optionScope === scope
    if (scoped) optionScope = scope
    return {
      filters: {
        keyword: typeof filters.keyword === 'string' ? filters.keyword : '',
        types: stringArray(filters.types),
        statusIds: stringArray(filters.statusIds),
        assignees: stringArray(filters.assignees).flatMap((value) => {
          if (value === 'UNSPECIFIC') return ['UNSPECIFIC']
          const id = canonicalUserId(value)
          return id ? [id] : []
        }),
        priorities: stringArray(filters.priorities),
      },
      statusOptions: scoped ? optionsArray(parsed.statusOptions) : [],
      assigneeOptions: scoped ? optionsArray(parsed.assigneeOptions) : [],
    }
  } catch {
    return {}
  }
}

function restoreIterationFilter(): Partial<ViewState> {
  try {
    return { showCompletedIterations: localStorage.getItem(ITERATION_FILTER_KEY) === 'all' }
  } catch {
    return {}
  }
}

function restoreIssueFilter(): Partial<ViewState> {
  try {
    return { showCompletedIssues: localStorage.getItem(ISSUE_FILTER_KEY) === 'all' }
  } catch {
    return {}
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function optionsArray(value: unknown): FilterOption[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const record = item as { value?: unknown; label?: unknown; completed?: unknown } | null
    return typeof record?.value === 'string' && typeof record?.label === 'string'
      ? [{
          value: record.value,
          label: record.label,
          ...(typeof record.completed === 'boolean' ? { completed: record.completed } : {}),
        }]
      : []
  })
}
