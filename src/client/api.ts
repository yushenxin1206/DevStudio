import type {
  ArtifactEntry,
  Comment,
  IssueBinding,
  IssueDetail,
  IssueRelation,
  IssueSummary,
  IterationSummary,
  ProjectSummary,
  RunStage,
} from '../domain.js'

export interface RunView {
  binding: IssueBinding
  manifest: { stages: ArtifactEntry[] }
}

export interface ArtifactView extends ArtifactEntry {
  content: string
}

export type StageAction = 'start' | 'approve' | 'reject' | 'retry'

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
    request<{ ok: boolean; version: string; mode: 'mock' | 'real'; auth: { configured: boolean } }>('/api/health'),
  projects: (refresh = false) => request<ProjectSummary[]>(`/api/projects?refresh=${refresh ? 1 : 0}`),
  iterations: (project: string, refresh = false) =>
    request<IterationSummary[]>(`/api/projects/${encodeURIComponent(project)}/iterations?refresh=${refresh ? 1 : 0}`),
  issues: (project: string, query: { iteration?: string; type?: string; status?: string; keyword?: string }, refresh = false) =>
    request<IssueSummary[]>(
      `/api/projects/${encodeURIComponent(project)}/issues?${new URLSearchParams({
        ...(query.iteration ? { iteration: query.iteration } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.status ? { status: query.status } : {}),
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
  startRun: (project: string, issueCode: number, stage = 'analyze') =>
    request<{ sessionId: string; created: boolean; stage: string }>('/api/runs', {
      method: 'POST',
      body: JSON.stringify({ project, issueCode, stage }),
    }),
  run: (sessionId: string) => request<RunView>(`/api/runs/${encodeURIComponent(sessionId)}`),
  artifact: (sessionId: string, stage: RunStage) =>
    request<ArtifactView>(`/api/runs/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(stage)}`),
  stageAction: (sessionId: string, action: StageAction, stage: RunStage, note?: string) =>
    request<{ binding: IssueBinding }>(`/api/runs/${encodeURIComponent(sessionId)}/stage`, {
      method: 'POST',
      body: JSON.stringify({ action, stage, note }),
    }),
} as const
