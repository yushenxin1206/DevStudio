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

export interface SkillFileEntry {
  path: string
  size: number
}

export interface SkillFileView {
  name: string
  description: string
  whenToUse?: string
  path: string
  directory: string
  /** Markdown body without frontmatter. */
  content: string
  /** Full SKILL.md, including frontmatter. */
  document: string
  origin: 'bundled' | 'managed'
  source: 'bundled' | 'plugin'
  readonly: boolean
  editable: boolean
  deletable: boolean
  enabled: boolean
  active: { source: string; provider: string } | null
  files: SkillFileEntry[]
}

export interface SkillProviderRuntime {
  /** Last time the catalog asked the managed provider for skills. */
  lastAt?: string
  lastCount?: number
  lastError?: string
  /** Whether the last call carried an agent scope (model-side) or was a page scan. */
  lastScoped?: boolean
  /** Workspace the last call resolved project roots for. */
  lastCwd?: string | null
}

export interface SkillRegistrationView {
  /** The managed provider is registered on the host skill registry. */
  provider: boolean
  /** Registration failure reason when provider is false. */
  providerError?: string
  /** Last observed provider-list call, to explain why the agent sees nothing. */
  runtime: SkillProviderRuntime
}

export interface SkillCatalogSnapshotView {
  /** The host exposes `skills.snapshot()`. */
  available: boolean
  /** Layer observed: global, not a session or agent scope. */
  scope: 'global'
  /** Merged skills the host returned. */
  total: number
  /** Whether every provider completed discovery. */
  complete: boolean
  /** Observation time in ISO form. */
  at: string
  /** Host error while observing the catalog. */
  error?: string
  /** Why the snapshot is unavailable. */
  unavailable?: string
}

export interface SkillRuntimeIdentity {
  processId: number
  nodeVersion: string
  startedAt: string
  dshHome: string | null
  profile: string | null
  profileDir: string | null
  webOrigin: string | null
  sources: {
    profileContext: boolean
    dshHomeEnv: boolean
    webServer: boolean
  }
}

/** One model-side catalog read captured from the host's `skills.snapshot`. */
export interface AgentSkillObservation {
  at: string
  cwd: string | null
  total: number
  complete: boolean
  skills: Array<{ name: string; source: string; provider: string }>
  skillToolVisible: boolean
  error?: string
}

export interface SkillCatalogView {
  bundledRoot: string
  managedRoot: string
  registration: SkillRegistrationView
  hostCatalog: SkillCatalogSnapshotView
  /** Latest agent-scoped read, or null when no agent has looked up skills yet. */
  agentCatalog: AgentSkillObservation | null
  host: SkillRuntimeIdentity
  skills: SkillFileView[]
}

export interface SkillUploadFile {
  /** Path inside the selected folder, preserving relative directories. */
  path: string
  content: string
  encoding?: 'utf8' | 'base64'
}

export interface SkillConflict {
  name: string
  existing: 'bundled' | 'managed'
}

export interface SkillUploadResult {
  imported: string[]
  overwritten: string[]
  skipped: string[]
  shadowedBundled: string[]
  warnings: string[]
}

export interface ImageDiagnosis {
  ok: boolean
  kind: 'ok' | 'expired' | 'not-found' | 'forbidden' | 'host-rejected' | 'invalid' | 'not-image' | 'upstream' | 'network' | 'unknown'
  message: string
  status?: number
  host?: string
  expired?: boolean
  requestedUrl?: string
  upstreamUrl?: string
  contentType?: string
  /** Error code parsed from a JSON failure body. */
  upstreamCode?: string
  /** Error message parsed from the same body. */
  upstreamMessage?: string
  /** Whitespace-collapsed prefix of a non-image response body. */
  upstreamBody?: string
  /** CODING web-app route: a browser session is required instead of a token. */
  requiresWebSession?: boolean
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly retryAfter?: number
  readonly details?: unknown

  constructor(status: number, code: string, message: string, retryAfter?: number, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    if (retryAfter !== undefined) this.retryAfter = retryAfter
    this.details = details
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
    error?: { code?: string; message?: string; retryAfter?: number; details?: unknown }
  }
  if (!response.ok || json.error) {
    throw new ApiError(
      response.status,
      json.error?.code ?? 'UPSTREAM_ERROR',
      json.error?.message ?? `请求失败 (${response.status})`,
      json.error?.retryAfter,
      json.error?.details,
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
    request<{ ref: string; configured: boolean; writable: boolean; source?: string; username?: string }>(
      `/api/credentials/status?ref=${encodeURIComponent(ref)}`,
    ),
  setCredential: (ref: string, value: string, username?: string) =>
    request<{ ref: string; configured: boolean; writable: boolean; source?: string; username?: string }>('/api/credentials', {
      method: 'POST',
      body: JSON.stringify({ ref, value, ...(username !== undefined ? { username } : {}) }),
    }),
  clearCredential: (ref: string) =>
    request<{ ref: string; configured: boolean; writable: boolean; source?: string; username?: string }>('/api/credentials/clear', {
      method: 'POST',
      body: JSON.stringify({ ref }),
    }),
  skills: () => request<SkillCatalogView>('/api/skills'),
  uploadSkills: (files: SkillUploadFile[], policy: 'fail' | 'overwrite' | 'skip' = 'fail') =>
    request<SkillUploadResult>('/api/skills/upload', {
      method: 'POST',
      body: JSON.stringify({ files, policy }),
    }),
  updateSkill: (name: string, content: string) =>
    request<{ name: string; path: string }>('/api/skills/update', {
      method: 'POST',
      body: JSON.stringify({ name, content }),
    }),
  deleteSkill: (name: string) =>
    request<{ name: string; path: string }>('/api/skills/delete', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  projects: (refresh = false) => request<ProjectSummary[]>(`/api/projects?refresh=${refresh ? 1 : 0}`),
  iterations: (project: string, refresh = false) =>
    request<IterationSummary[]>(`/api/projects/${encodeURIComponent(project)}/iterations?refresh=${refresh ? 1 : 0}`),
  issues: (
    project: string,
    query: {
      iteration?: string
      types?: string[]
      statusIds?: string[]
      statusTypes?: string[]
      assignees?: string[]
      priorities?: string[]
      keyword?: string
    },
    refresh = false,
  ) => {
    const params = new URLSearchParams()
    if (query.iteration) params.set('iteration', query.iteration)
    for (const type of query.types ?? []) params.append('type', type)
    for (const status of query.statusIds ?? []) params.append('status', status)
    for (const statusType of query.statusTypes ?? []) params.append('statusType', statusType)
    for (const assignee of query.assignees ?? []) params.append('assignee', assignee)
    for (const priority of query.priorities ?? []) params.append('priority', priority)
    if (query.keyword) params.set('keyword', query.keyword)
    params.set('refresh', refresh ? '1' : '0')
    return request<IssueSummary[]>(
      `/api/projects/${encodeURIComponent(project)}/issues?${params.toString()}`,
    )
  },
  issue: (project: string, code: number) =>
    request<IssueDetail>(`/api/projects/${encodeURIComponent(project)}/issues/${code}`),
  comments: (project: string, code: number) =>
    request<Comment[]>(`/api/projects/${encodeURIComponent(project)}/issues/${code}/comments`),
  relations: (project: string, code: number, refresh = false) =>
    request<IssueRelation[]>(
      `/api/projects/${encodeURIComponent(project)}/issues/${code}/relations?refresh=${refresh ? 1 : 0}`,
    ),
  attachmentUrl: (project: string, code: number, fileId: string) =>
    request<{ url: string }>(
      `/api/projects/${encodeURIComponent(project)}/issues/${code}/attachments/${encodeURIComponent(fileId)}/url`,
    ),
  /** Explain why an image proxy request failed (expired signature, host, 404). */
  diagnoseImage: (source: string) =>
    request<ImageDiagnosis>(`/api/images/diagnose?src=${encodeURIComponent(source)}`),
  /** Create or reuse the single conversation bound to an issue. */
  openSession: (project: string, issueCode: number) =>
    request<SessionView>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ project, issueCode }),
    }),
  /** Session binding used by the composer template menu. */
  session: (sessionId: string) => request<IssueSessionView>(`/api/sessions/${encodeURIComponent(sessionId)}`),
} as const
