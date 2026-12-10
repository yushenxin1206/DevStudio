import type { Comment, IssueDetail, IssueRelation, IssueSummary, IterationSummary, ProjectSummary } from '../domain.js'

export interface SessionView {
  sessionId: string
  created: boolean
  issue: { code: number; type: string; title: string }
}

export interface IssueSessionView {
  sessionId: string
  team: string
  project: string
  issueCode: number
  issueType: string
  title: string
  updatedAt: number
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly retryAfter?: number

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    if (retryAfter !== undefined) this.retryAfter = retryAfter
  }
}

interface Envelope<T> {
  data: T
  meta?: { stale?: boolean; fetchedAt?: number; source?: string }
}

async function request<T>(path: string, init?: RequestInit): Promise<Envelope<T>> {
  const response = await fetch(`/devstudio${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
  })
  const json = (await response.json().catch(() => ({}))) as Envelope<T> & {
    error?: { code?: string; message?: string; retryAfter?: number }
  }
  if (!response.ok || json.error) {
    throw new ApiError(
      response.status,
      json.error?.code ?? 'UPSTREAM_ERROR',
      json.error?.message ?? `请求失败 (${response.status})`,
      json.error?.retryAfter,
    )
  }
  return json
}

export const api = {
  health: () =>
    request<{
      ok: boolean
      version: string
      mode: 'mock' | 'real'
      auth: { configured: boolean }
      configError?: string
    }>('/api/health'),
  credentialStatus: (ref: string) =>
    request<{ ref: string; configured: boolean; writable: boolean; source?: string }>(
      `/api/credentials/status?ref=${encodeURIComponent(ref)}`,
    ),
  setCredential: (ref: string, value: string) =>
    request<{ ref: string; configured: boolean; writable: boolean; source?: string }>('/api/credentials', {
      method: 'POST',
      body: JSON.stringify({ ref, value }),
    }),
  clearCredential: (ref: string) =>
    request<{ ref: string; configured: boolean; writable: boolean; source?: string }>('/api/credentials/clear', {
      method: 'POST',
      body: JSON.stringify({ ref }),
    }),
  projects: (refresh = false) => request<ProjectSummary[]>(`/api/projects?refresh=${refresh ? 1 : 0}`),
  iterations: (project: string, refresh = false) =>
    request<IterationSummary[]>(`/api/projects/${encodeURIComponent(project)}/iterations?refresh=${refresh ? 1 : 0}`),
  issues: (
    project: string,
    query: {
      iteration?: string
      type?: string
      status?: string
      assignee?: string
      priority?: string
      keyword?: string
    },
    refresh = false,
  ) =>
    request<IssueSummary[]>(
      `/api/projects/${encodeURIComponent(project)}/issues?${new URLSearchParams({
        ...(query.iteration ? { iteration: query.iteration } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.assignee ? { assignee: query.assignee } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.keyword ? { keyword: query.keyword } : {}),
        refresh: refresh ? '1' : '0',
      }).toString()}`,
    ),
  issue: (project: string, code: number) =>
    request<IssueDetail>(`/api/projects/${encodeURIComponent(project)}/issues/${code}`),
  comments: (project: string, code: number) =>
    request<Comment[]>(`/api/projects/${encodeURIComponent(project)}/issues/${code}/comments`),
  relations: (project: string, code: number) =>
    request<IssueRelation[]>(`/api/projects/${encodeURIComponent(project)}/issues/${code}/relations`),
  attachmentUrl: (project: string, code: number, fileId: string) =>
    request<{ url: string }>(
      `/api/projects/${encodeURIComponent(project)}/issues/${code}/attachments/${encodeURIComponent(fileId)}/url`,
    ),
  /** Create or reuse the single conversation bound to an issue. */
  openSession: (project: string, issueCode: number) =>
    request<SessionView>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ project, issueCode }),
    }),
  /** Session binding used by the composer template menu. */
  session: (sessionId: string) => request<IssueSessionView>(`/api/sessions/${encodeURIComponent(sessionId)}`),
} as const
