import type { Comment, IssueDetail, IssueRelation, IssueSummary, IterationSummary, ProjectSummary } from '../domain.js'
import { ApiError, api } from './api.js'

export type Scope = 'projects' | 'iterations' | 'issues' | 'detail' | 'analyze' | 'health'

export interface ApiErrorView {
  scope: Scope
  code: string
  message: string
}

export interface ViewState {
  health?: { configured: boolean; version: string }
  projects: ProjectSummary[]
  project?: string
  iterations: IterationSummary[]
  iteration?: string
  issues: IssueSummary[]
  issueCode?: number
  detail?: IssueDetail
  comments: Comment[]
  relations: IssueRelation[]
  loading: Partial<Record<Scope, boolean>>
  errors: Partial<Record<Scope, ApiErrorView>>
  meta: Partial<Record<Scope, { stale: boolean; fetchedAt: number }>>
  runSessionId?: string
  analyzing: boolean
}

const SELECTION_KEY = 'devstudio.selection.v1'

const initial: ViewState = {
  projects: [],
  iterations: [],
  issues: [],
  comments: [],
  relations: [],
  loading: {},
  errors: {},
  meta: {},
  analyzing: false,
}

let state: ViewState = { ...initial, ...restoreSelection() }
const listeners = new Set<() => void>()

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
    set({ health: { configured: health.data.auth.configured, version: health.data.version } })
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
  if (state.project && state.issueCode) {
    await loadDetail(state.project, state.issueCode)
  }
}

export async function loadProjects(refresh: boolean): Promise<void> {
  setLoading('projects', true)
  clearError('projects')
  try {
    const result = await api.projects(refresh)
    const project = state.projects.some((item) => item.name === state.project) ? state.project : undefined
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
    const iteration = state.iterations.some((item) => item.code === state.iteration) ? state.iteration : undefined
    set({ iterations: result.data, iteration })
    persistSelection()
    setMeta('iterations', result.meta)
  } catch (error) {
    setError('iterations', error)
  } finally {
    setLoading('iterations', false)
  }
}

export async function loadIssues(project: string, iteration: string | undefined, refresh: boolean): Promise<void> {
  setLoading('issues', true)
  clearError('issues')
  try {
    const result = await api.issues(project, iteration ? { iteration } : {}, refresh)
    const issueCode = result.data.some((item) => item.code === state.issueCode) ? state.issueCode : undefined
    set({ issues: result.data, issueCode })
    persistSelection()
    setMeta('issues', result.meta)
  } catch (error) {
    setError('issues', error)
  } finally {
    setLoading('issues', false)
  }
}

export async function loadDetail(project: string, code: number): Promise<void> {
  setLoading('detail', true)
  clearError('detail')
  try {
    const [detail, comments, relations] = await Promise.all([
      api.issue(project, code),
      api.comments(project, code).catch(() => undefined),
      api.relations(project, code).catch(() => undefined),
    ])
    set({
      detail: detail.data,
      comments: comments?.data ?? [],
      relations: relations?.data ?? [],
    })
    setMeta('detail', detail.meta)
  } catch (error) {
    setError('detail', error)
  } finally {
    setLoading('detail', false)
  }
}

export async function selectProject(project: string): Promise<void> {
  if (state.project === project) return
  set({ project, iterations: [], iteration: undefined, issues: [], issueCode: undefined, detail: undefined, comments: [], relations: [] })
  persistSelection()
  await loadIterations(project, false)
}

export async function selectIteration(iteration: string | undefined): Promise<void> {
  set({ iteration, issues: [], issueCode: undefined, detail: undefined, comments: [], relations: [] })
  persistSelection()
  if (state.project) await loadIssues(state.project, iteration, false)
}

export async function selectIssue(code: number): Promise<void> {
  set({ issueCode: code, detail: undefined, comments: [], relations: [], runSessionId: undefined })
  persistSelection()
  if (state.project) await loadDetail(state.project, code)
}

export async function refreshCurrent(): Promise<void> {
  await loadProjects(true)
  if (state.project) await loadIterations(state.project, true)
  if (state.project && state.iteration) await loadIssues(state.project, state.iteration, true)
  if (state.project && state.issueCode) await loadDetail(state.project, state.issueCode)
}

export async function analyze(): Promise<string | undefined> {
  if (!state.project || !state.issueCode) return undefined
  set({ analyzing: true })
  clearError('analyze')
  try {
    const result = await api.startRun(state.project, state.issueCode)
    set({ runSessionId: result.data.sessionId })
    return result.data.sessionId
  } catch (error) {
    setError('analyze', error)
    return undefined
  } finally {
    set({ analyzing: false })
  }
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
