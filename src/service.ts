import { join } from 'node:path'
import type { CodingMode, Config } from './config.js'
import { isActionWhitelisted, isReadAction, isValidActionName } from './actions.js'
import { resolveGateway } from './config.js'
import type { CodingApi } from './coding/api.js'
import { CodingClient } from './coding/client.js'
import { readEnvelope, readResponse } from './coding/envelope.js'
import { MockCodingClient } from './coding/mock.js'
import { TtlCache, type CacheResult } from './coding/cache.js'
import { CodingError, isCodingError } from './coding/errors.js'
import {
  classifyImageResponse,
  imageRequestHeaders,
  isAllowedCodingImageHost,
  isProjectFilePreviewUrl,
  isWebAppImageRoute,
  parseUpstreamBody,
  readResponsePrefix,
  resolveCodingImageTarget,
  type CodingImageTarget,
  type ImageDiagnosis,
  type UpstreamBodyInfo,
} from './coding/images.js'
import { isSignedUrlExpired } from './coding/image-url.js'
import {
  normalizeAttachmentUrlFrom,
  normalizeComments,
  normalizeCurrentUser,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjectMembers,
  normalizeProjects,
  normalizeRelations,
} from './coding/normalize.js'
import { stringifyResult } from './coding/result.js'
import { codingIssueUrl } from './coding/web-url.js'
import type {
  Comment,
  IssueDetail,
  IssueQuery,
  IssueRelation,
  IssueSummary,
  IterationSummary,
  ProjectMember,
  ProjectSummary,
} from './domain.js'
import { FileKV } from './kv.js'
import type { Logger } from './logging.js'
import { profileHome, resolveDevstudioHome, shortHash } from './paths.js'
import type { Context } from './types.js'

/** Minimal metadata emitted after a successful raw write; never contains params. */
export interface OpenApiWriteEvent {
  action: string
  callId?: string
  project?: string
  issueCode?: number
  requirementCode?: number
}

/** Upper bound for proxied images; protects the DSH process from huge bodies. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export class CodingService {
  private client: CodingApi
  private mock?: MockCodingClient
  private config: Config
  private cacheScope: string
  private configurationError?: string
  private readonly cache: TtlCache
  private readonly kv: FileKV
  /** DescribeCodingCurrentUser result, scoped so a connection change refetches. */
  private cachedUserId?: number
  private cachedUsername?: string
  private cachedUserIdScope?: string

  constructor(private readonly ctx: Context, config: Config, private readonly logger: Logger) {
    this.config = config
    this.kv = new FileKV(join(resolveDevstudioHome(profileHome(ctx)), 'cache'))
    this.cache = new TtlCache(this.kv)
    const built = createCodingClient(config, () => this.resolveToken())
    this.client = built.client
    this.mock = built.mock
    this.cacheScope = cacheScopeFor(config)
  }

  get mode(): CodingMode {
    return this.config.coding.mode
  }

  /** Last volatile reconfiguration failure, surfaced through health. */
  get configError(): string | undefined {
    return this.configurationError
  }

  /**
   * Live Action allowlist; edits take effect without remounting the plugin.
   * A `*` entry allows every Action.
   */
  get allowedActions(): readonly string[] {
    return this.config.coding.actionWhitelist
  }

  /** Live truncation limit for the generic tool result. */
  get maxResultChars(): number {
    return this.config.coding.maxResultChars
  }

  /**
   * One raw CODING OpenAPI call. Reads keep the client's retry and URL
   * fallback; writes make exactly one request because they are not idempotent.
   * The result is always a string; truncation and its marker are applied here.
   */
  async callOpenApi(
    action: string,
    params: Record<string, unknown>,
    callId?: string,
  ): Promise<{ action: string; data: string; truncated?: boolean }> {
    if (!isValidActionName(action) || !isActionWhitelisted(this.allowedActions, action)) {
      throw new CodingError('INVALID_ARGUMENT', `Action ${action} 不在允许列表`)
    }
    const write = !isReadAction(action)
    try {
      const result = readEnvelope(await this.client.call<unknown>(action, params, { retry: !write }))
      const text = stringifyResult(result.data, this.maxResultChars)
      if (write) {
        const event = writeEvent(action, params, callId)
        if (this.ctx.parallel) await this.ctx.parallel('devstudio/openapi-write', event)
        else this.ctx.emit?.('devstudio/openapi-write', event)
      }
      return { action, ...text }
    } catch (error) {
      // Action name only: raw params may carry issue content and must stay out
      // of the log file.
      this.logger.warn('coding open api call failed', {
        action,
        ...(callId ? { callId } : {}),
        ...(isCodingError(error) ? { code: error.code, requestId: error.requestId } : {}),
        error: String((error as Error)?.message ?? error),
      })
      throw toolError(error)
    }
  }

  /**
   * Apply a volatile settings change. Structural connection fields rebuild the
   * client; cache TTL and list limits are read live from `this.config`.
   */
  reconfigure(next: Config): void {
    const previous = {
      config: this.config,
      client: this.client,
      mock: this.mock,
      cacheScope: this.cacheScope,
    }
    const rebuild = connectionChanged(previous.config, next)
    try {
      this.config = next
      this.cacheScope = cacheScopeFor(next)
      this.cachedUserId = undefined
      this.cachedUsername = undefined
      this.cachedUserIdScope = undefined
      if (rebuild) {
        const built = createCodingClient(next, () => this.resolveToken())
        this.client = built.client
        this.mock = built.mock
        this.cache.clear()
      }
      this.configurationError = undefined
    } catch (error) {
      this.config = previous.config
      this.client = previous.client
      this.mock = previous.mock
      this.cacheScope = previous.cacheScope
      this.configurationError = String((error as Error)?.message ?? error)
      throw error
    }
  }

  async authState(): Promise<{ configured: boolean }> {
    try {
      const credentials = this.credentials()
      if (!credentials) return { configured: Boolean(await this.resolveToken()) }
      const info = (await credentials.describe(this.config.coding.tokenRef as never)) as {
        configured?: boolean
      }
      return { configured: Boolean(info?.configured) }
    } catch {
      try {
        return { configured: Boolean(await this.resolveToken()) }
      } catch {
        return { configured: false }
      }
    }
  }

  /** Read-only credential presence for a reference name; never returns a secret. */
  async credentialStatus(ref: string): Promise<{
    ref: string
    configured: boolean
    writable: boolean
    source?: string
    username?: string
  }> {
    const credentials = this.credentials()
    if (!credentials) return { ref, configured: false, writable: false }
    try {
      const info = (await credentials.describe(ref as never)) as
        | { configured?: boolean; writable?: boolean; source?: string }
        | undefined
      const parsed = await this.readCredential(ref)
      return {
        ref,
        configured: Boolean(info?.configured),
        writable: Boolean(info?.writable),
        ...(info?.source ? { source: info.source } : {}),
        ...(parsed.username ? { username: parsed.username } : {}),
      }
    } catch {
      return { ref, configured: false, writable: false }
    }
  }

  /** Store the token and its non-secret username under one credential ref. */
  async setCredential(
    ref: string,
    value: string,
    username?: string,
  ): Promise<{ ref: string; configured: boolean; writable: boolean; source?: string; username?: string }> {
    assertCredentialRef(ref)
    const credentials = this.credentials()
    if (!credentials) throw new CodingError('DSH_UNAVAILABLE', '凭据服务不可用')
    const info = (await credentials.describe(ref as never)) as { writable?: boolean } | undefined
    if (info?.writable === false) throw new CodingError('FORBIDDEN', '当前凭据来源不可写')
    const existing = await this.readCredential(ref)
    const token = value.trim() || existing.token || ''
    const nextUsername = (username ?? existing.username ?? '').trim()
    if (!token) throw new CodingError('INVALID_ARGUMENT', '令牌不能为空')
    if (this.config.coding.mode === 'real' && !nextUsername) {
      throw new CodingError('INVALID_ARGUMENT', '令牌用户名不能为空')
    }
    try {
      await credentials.set(ref as never, encodeCredential(nextUsername, token))
    } catch (error) {
      throw new CodingError('UPSTREAM_ERROR', String((error as Error)?.message ?? error))
    }
    return this.credentialStatus(ref)
  }

  /**
   * Username + token for the git credential helper; never exposed to tools.
   * Legacy credentials store only the token. CODING git still needs a basic-auth
   * username, so fall back to the current user's GlobalKey from the working API
   * session instead of failing the clone.
   */
  async gitCredential(): Promise<{
    username?: string
    token?: string
    ref: string
    source?: string
    usernameSource?: 'credential' | 'current-user'
    error?: string
  }> {
    const ref = this.config.coding.tokenRef
    const detail = await this.readCredentialDetailed(ref)
    if (detail.token && !detail.username) {
      try {
        const identity = await this.resolveCurrentUser()
        if (identity.username) {
          return { ref, ...detail, username: identity.username, usernameSource: 'current-user' }
        }
      } catch {
        // Keep the missing username; the AUTH_REQUIRED message explains it.
      }
    }
    return { ref, ...detail }
  }

  /** Live view of the effective config for tools that resolve paths per call. */
  get liveConfig(): Config {
    return this.config
  }

  /** Remove a stored token from the provider-managed credential store. */
  async clearCredential(ref: string): Promise<{ ref: string; configured: boolean; writable: boolean; source?: string }> {
    assertCredentialRef(ref)
    const credentials = this.credentials()
    if (!credentials) throw new CodingError('DSH_UNAVAILABLE', '凭据服务不可用')
    try {
      await credentials.unset(ref as never)
    } catch (error) {
      throw new CodingError('UPSTREAM_ERROR', String((error as Error)?.message ?? error))
    }
    return this.credentialStatus(ref)
  }

  async listProjects(team: string, force = false): Promise<CacheResult<ProjectSummary[]>> {
    return this.cache.get(
      `devstudio.cache.projects:${this.cacheScope}`,
      this.config.cache.projectsTtlMs,
      () => this.fetchProjects(),
      force,
    )
  }

  async listIterations(project: string, force = false): Promise<CacheResult<IterationSummary[]>> {
    return this.cache.get(
      `devstudio.cache.iterations:${this.cacheScope}:${project}`,
      this.config.cache.iterationsTtlMs,
      () => this.fetchIterations(project),
      force,
    )
  }

  async listIssues(project: string, query: IssueQuery, force = false): Promise<CacheResult<IssueSummary[]>> {
    const key = `devstudio.cache.issues:${this.cacheScope}:${project}:${query.iteration ?? ''}:${shortHash(JSON.stringify(query))}`
    return this.cache.get(
      key,
      this.config.cache.issuesTtlMs,
      () => this.fetchIssues(project, query),
      force,
    )
  }

  async getIssue(project: string, code: number, force = false): Promise<CacheResult<IssueDetail>> {
    return this.cache.get(
      `devstudio.cache.issue:${this.cacheScope}:${project}:${code}`,
      this.config.cache.detailTtlMs,
      async () => {
        const detail = normalizeIssueDetail(await this.call('DescribeIssue', {
          ProjectName: project,
          IssueCode: code,
          ShowImageOutUrl: true,
        }))
        // `Creator` is normally expanded; when only `CreatorId` arrives, resolve
        // the name the same way comments do.
        let result = detail
        if (detail.creatorName === undefined && detail.creatorId !== undefined) {
          const names = await this.resolveUserNames(project, [detail.creatorId])
          const creatorName = names.get(detail.creatorId)
          if (creatorName !== undefined) result = { ...detail, creatorName }
        }
        const codingUrl = codingIssueUrl(this.config.coding.webUrl, project, result)
        return codingUrl === undefined ? result : { ...result, codingUrl }
      },
      force,
    )
  }

  async getComments(project: string, code: number, force = false): Promise<CacheResult<Comment[]>> {
    return this.cache.get(
      `devstudio.cache.comments:${this.cacheScope}:${project}:${code}`,
      this.config.cache.detailTtlMs,
      async () => {
        const comments = normalizeComments(await this.call('DescribeIssueCommentList', {
          ProjectName: project,
          IssueCode: code,
          ShowFileId: true,
        }))
        // CODING returns `CreatorId` only; label comments with the member's
        // display name and keep the id as the fallback when it cannot be read.
        const names = await this.resolveUserNames(project, comments.map((comment) => comment.creatorId))
        return comments.map((comment) => {
          if (comment.author !== undefined) return comment
          const name = comment.creatorId === undefined ? undefined : names.get(String(comment.creatorId))
          return name ? { ...comment, author: name } : comment
        })
      },
      force,
    )
  }

  async getRelations(project: string, code: number, force = false): Promise<CacheResult<IssueRelation[]>> {
    return this.cache.get(
      `devstudio.cache.relations:${this.cacheScope}:${project}:${code}`,
      this.config.cache.relationsTtlMs,
      async () => normalizeRelations(await this.call('DescribeRequirementDefectRelation', {
        ProjectName: project,
        RequirementCode: code,
      })),
      force,
    )
  }

  async getAttachmentUrl(project: string, code: number, fileId: string): Promise<string> {
    const payload = await this.call('DescribeIssueFileUrl', {
      ProjectName: project,
      IssueCode: code,
      FileId: Number.isFinite(Number(fileId)) ? Number(fileId) : fileId,
    })
    const url = normalizeAttachmentUrlFrom(payload, fileId)
    if (!url) throw new CodingError('NOT_FOUND', '附件地址不存在')
    return url
  }

  /** Cache-side subscriber: invalidate entries touched by a raw write event. */
  async invalidateWriteCache(event: OpenApiWriteEvent): Promise<void> {
    if (event.project && event.issueCode !== undefined) {
      await this.invalidateIssue(event.project, event.issueCode)
    }
    if (
      event.action === 'CreateRequirementDefectRelation' &&
      event.project &&
      event.requirementCode !== undefined
    ) {
      await this.kv.delete(
        `devstudio.cache.relations:${this.cacheScope}:${event.project}:${event.requirementCode}`,
      )
    }
  }

  private async invalidateIssue(project: string, code: number): Promise<void> {
    await this.kv.delete(`devstudio.cache.issue:${this.cacheScope}:${project}:${code}`)
    await this.kv.delete(`devstudio.cache.comments:${this.cacheScope}:${project}:${code}`)
  }

  get kvStore(): FileKV {
    return this.kv
  }

  /** Mock-only attachment preview; returns undefined in real mode. */
  attachmentPreview(fileId: string): string | undefined {
    return this.mock?.attachmentContent(fileId)
  }

  /** Mock-only image bytes; returns undefined in real mode or for unknown names. */
  mockImage(name: string): { contentType: string; data: string } | undefined {
    return this.mock?.imageContent(name)
  }

  /**
   * Fetch an upstream image for the `/api/images` proxy. Signed URLs are
   * fetched verbatim (adding Authorization would break the signature); other
   * CODING URLs receive the same token as the OpenAPI client.
   */
  async fetchImage(source: string): Promise<{ contentType: string; data: Buffer }> {
    try {
      const target = resolveCodingImageTarget(source, this.config)
      if (isSignedUrlExpired(target.url)) {
        throw new CodingError('AUTH_EXPIRED', '图片签名已过期，请刷新事项后重试')
      }
      const result = await this.requestImage(target, true)
      return { contentType: result.contentType, data: result.data }
    } catch (error) {
      // Host + code only: the source URL carries the presigned token.
      this.logger.warn('image fetch failed', {
        ...(imageHost(source) ? { host: imageHost(source) } : {}),
        ...(isCodingError(error) ? { code: error.code } : {}),
        error: String((error as Error)?.message ?? error),
      })
      throw error
    }
  }

  /**
   * Re-check a failed image so the UI can distinguish an expired signature, a
   * host outside the allowlist, and an upstream 4xx instead of showing a
   * generic broken-image state.
   */
  async diagnoseImage(source: string): Promise<ImageDiagnosis> {
    let target: CodingImageTarget
    try {
      target = resolveCodingImageTarget(source, this.config)
    } catch (error) {
      if (error instanceof CodingError) {
        return {
          ok: false,
          kind: error.code === 'FORBIDDEN' ? 'host-rejected' : 'invalid',
          message: error.message,
          requestedUrl: source,
        }
      }
      return { ok: false, kind: 'invalid', message: '图片地址无效', requestedUrl: source }
    }

    const host = target.host
    if (isSignedUrlExpired(target.url)) {
      return {
        ok: false,
        kind: 'expired',
        status: 403,
        host,
        expired: true,
        message: '图片签名已过期，请刷新事项后重试',
        requestedUrl: source,
        upstreamUrl: target.url,
      }
    }

    try {
      const response = await this.requestImage(target, false)
      const status = response.response.status
      const rawContentType = response.response.headers.get('content-type')
      const contentType = rawContentType?.split(';')[0]?.trim().toLowerCase() || undefined
      // A 200 without an image body is the interesting case: the body carries
      // the CODING error code/message that explains why the image is missing.
      const body =
        contentType?.startsWith('image/') === true
          ? undefined
          : parseUpstreamBody(await readResponsePrefix(response.response))
      if (body === undefined) {
        await response.response.body?.cancel().catch(() => undefined)
      }
      const classified = classifyImageResponse(status, rawContentType, !target.requiresAuth)
      const requiresWebSession = !classified.ok && isWebAppImageRoute(target.url)
      return {
        ...classified,
        message: diagnoseMessage(classified.message, body, target.url, requiresWebSession),
        status,
        host,
        requestedUrl: source,
        upstreamUrl: target.url,
        ...(contentType ? { contentType } : {}),
        ...(classified.kind === 'expired' ? { expired: true } : {}),
        ...(body?.code ? { upstreamCode: body.code } : {}),
        ...(body?.message ? { upstreamMessage: body.message } : {}),
        ...(body?.snippet ? { upstreamBody: body.snippet } : {}),
        ...(requiresWebSession ? { requiresWebSession: true } : {}),
      }
    } catch (error) {
      if (error instanceof CodingError) {
        const kind =
          error.code === 'FORBIDDEN'
            ? 'host-rejected'
            : error.code === 'AUTH_REQUIRED' || error.code === 'AUTH_EXPIRED'
              ? 'forbidden'
              : 'network'
        return {
          ok: false,
          kind,
          message: error.message,
          host,
          requestedUrl: source,
          upstreamUrl: target.url,
        }
      }
      return {
        ok: false,
        kind: 'network',
        message: '图片网络请求失败',
        host,
        requestedUrl: source,
        upstreamUrl: target.url,
      }
    }
  }

  /**
   * Shared upstream request. `readBody=false` is the diagnosis probe: it still
   * validates redirects and the response status but cancels the body.
   */
  private async requestImage(
    target: CodingImageTarget,
    readBody: boolean,
  ): Promise<{ contentType: string; data: Buffer; response: Response }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.coding.timeoutMs)
    try {
      let token: string | undefined
      if (target.requiresAuth) {
        token = await this.resolveToken()
        if (!token) throw new CodingError('AUTH_REQUIRED', '未配置 CODING 令牌')
      }
      const response = await fetch(target.url, {
        method: 'GET',
        headers: imageRequestHeaders(target, this.config, token),
        redirect: 'follow',
        signal: controller.signal,
      })
      if (response.redirected) {
        const finalHost = new URL(response.url).hostname
        if (!isAllowedCodingImageHost(finalHost, this.config)) {
          await response.body?.cancel().catch(() => undefined)
          throw new CodingError('FORBIDDEN', `图片重定向到不允许的域名 ${finalHost}`)
        }
      }
      if (!readBody) {
        return { contentType: '', data: Buffer.alloc(0), response }
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        if (response.status === 401 || response.status === 403) {
          throw new CodingError(
            target.requiresAuth ? 'FORBIDDEN' : 'AUTH_EXPIRED',
            `图片请求失败 (${response.status})`,
          )
        }
        if (response.status === 404) throw new CodingError('NOT_FOUND', '图片不存在 (404)')
        if (response.status === 429) throw new CodingError('RATE_LIMITED', '图片请求过于频繁 (429)', 1)
        throw new CodingError('UPSTREAM_ERROR', `图片请求失败 (${response.status})`)
      }
      const contentType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
      if (!contentType.startsWith('image/')) {
        const body = parseUpstreamBody(await readResponsePrefix(response))
        const detail = [body?.code, body?.message].filter(Boolean).join('：')
        throw new CodingError(
          'UPSTREAM_ERROR',
          detail ? `上游返回的不是图片（${detail}）` : '上游返回的不是图片',
        )
      }
      const length = Number(response.headers.get('content-length') ?? 0)
      if (Number.isFinite(length) && length > MAX_IMAGE_BYTES) {
        await response.body?.cancel().catch(() => undefined)
        throw new CodingError('UPSTREAM_ERROR', '图片超过大小限制')
      }
      const data = Buffer.from(await response.arrayBuffer())
      if (data.length > MAX_IMAGE_BYTES) {
        throw new CodingError('UPSTREAM_ERROR', '图片超过大小限制')
      }
      return { contentType, data, response }
    } catch (error) {
      if (error instanceof CodingError) throw error
      if ((error as Error)?.name === 'AbortError') {
        throw new CodingError('NETWORK_OFFLINE', '图片请求超时')
      }
      throw new CodingError('NETWORK_OFFLINE', String((error as Error)?.message ?? error))
    } finally {
      clearTimeout(timer)
    }
  }

  dispose(): void {
    this.cache.clear()
  }

  private credentials() {
    return this.ctx.get<{
      resolve(ref: unknown): Promise<{ value?: string; source?: string } | string | undefined>
      describe(ref: unknown): Promise<unknown>
      set(ref: unknown, value: string): Promise<void>
      unset(ref: unknown): Promise<void>
    }>('credentials')
  }

  private async resolveToken(): Promise<string | undefined> {
    const { token } = await this.readCredential(this.config.coding.tokenRef)
    return token || undefined
  }

  /** Credentials are a JSON envelope; legacy refs may still hold a raw token. */
  private async readCredential(ref: string): Promise<{ username?: string; token?: string }> {
    const { username, token } = await this.readCredentialDetailed(ref)
    return {
      ...(username ? { username } : {}),
      ...(token ? { token } : {}),
    }
  }

  /**
   * Detailed read used by diagnostics. It reports the provider source and read
   * failures instead of collapsing everything into "missing".
   */
  private async readCredentialDetailed(
    ref: string,
  ): Promise<{ username?: string; token?: string; source?: string; error?: string }> {
    const credentials = this.credentials()
    if (!credentials) return { error: '凭据服务不可用' }
    try {
      const resolved = (await credentials.resolve(ref as never)) as
        | { value?: string; source?: string }
        | string
        | undefined
      const raw = typeof resolved === 'string' ? resolved : resolved?.value
      const source = typeof resolved === 'string' ? undefined : resolved?.source
      const parsed = raw ? parseCredentialValue(raw) : {}
      return {
        ...parsed,
        ...(source ? { source } : {}),
      }
    } catch (error) {
      return { error: String((error as Error)?.message ?? error) }
    }
  }

  private async call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
    try {
      return readResponse(await this.client.call<T>(action, body))
    } catch (error) {
      this.logger.warn('coding gateway request failed', {
        action,
        ...(isCodingError(error) ? { code: error.code, requestId: error.requestId } : {}),
        error: String((error as Error)?.message ?? error),
      })
      throw error
    }
  }

  private async fetchProjects(): Promise<ProjectSummary[]> {
    const userId = await this.resolveUserId()
    const payload = await this.call('DescribeUserProjects', { UserId: userId })
    return normalizeProjects(payload)
  }

  /**
   * Display names for user ids that appear in payloads carrying ids only
   * (comments, and a creator without an expanded user object). The member list
   * is cached per project; any failure degrades to "no names" so the caller can
   * keep the `用户 #id` fallback instead of failing the whole request.
   */
  private async resolveUserNames(
    project: string,
    ids: Array<number | string | undefined>,
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>()
    const wanted = new Set(
      ids.filter((id): id is number | string => id !== undefined && String(id) !== '').map(String),
    )
    if (wanted.size === 0) return names
    try {
      for (const member of await this.listProjectMembers(project)) {
        if (member.name !== undefined && wanted.has(member.id)) names.set(member.id, member.name)
      }
    } catch (error) {
      this.logger.warn('project member lookup failed', {
        project,
        error: String((error as Error)?.message ?? error),
      })
    }
    return names
  }

  /** `DescribeProjectMembers` needs the numeric project id, not its name. */
  private async listProjectMembers(project: string): Promise<ProjectMember[]> {
    const result = await this.cache.get<ProjectMember[]>(
      `devstudio.cache.members:${this.cacheScope}:${project}`,
      this.config.cache.projectsTtlMs,
      async () => {
        const projects = await this.listProjects(this.config.coding.team)
        const projectId = projects.value.find((item) => item.name === project)?.id
        if (projectId === undefined) return []
        const members: ProjectMember[] = []
        for (let page = 0; page < this.config.coding.maxPages; page += 1) {
          const payload = await this.call('DescribeProjectMembers', {
            ProjectId: projectId,
            PageNumber: page + 1,
            PageSize: this.config.coding.pageSize,
          })
          const items = normalizeProjectMembers(payload)
          members.push(...items)
          if (items.length < this.config.coding.pageSize) break
        }
        return dedupeBy(members, (item) => item.id)
      },
    )
    return result.value
  }

  /**
   * Project listing needs the numeric user id, always resolved through
   * `DescribeCodingCurrentUser` once per connection and cached. The same call
   * yields the current user's GlobalKey, used as the fallback git username for
   * legacy token-only credentials.
   */
  private async resolveUserId(): Promise<number> {
    const identity = await this.resolveCurrentUser()
    return identity.id!
  }

  private async resolveCurrentUser(): Promise<{ id?: number; username?: string }> {
    if (this.cachedUserId !== undefined && this.cachedUserIdScope === this.cacheScope) {
      return {
        id: this.cachedUserId,
        ...(this.cachedUsername ? { username: this.cachedUsername } : {}),
      }
    }
    let identity: { id?: number; username?: string }
    try {
      identity = normalizeCurrentUser(await this.call('DescribeCodingCurrentUser', {}))
    } catch (error) {
      throw autoUserIdError(error)
    }
    if (identity.id === undefined) {
      throw new CodingError('UPSTREAM_ERROR', '获取当前用户失败：DescribeCodingCurrentUser 未返回 User.Id')
    }
    this.cachedUserId = identity.id
    this.cachedUsername = identity.username
    this.cachedUserIdScope = this.cacheScope
    return identity
  }

  private async fetchIterations(project: string): Promise<IterationSummary[]> {
    const collected: IterationSummary[] = []
    for (let page = 0; page < this.config.coding.maxPages; page += 1) {
      const payload = await this.call('DescribeIterationList', {
        ProjectName: project,
        Offset: page * this.config.coding.pageSize,
        Limit: this.config.coding.pageSize,
      })
      const items = normalizeIterations(payload)
      collected.push(...items)
      if (items.length < this.config.coding.pageSize) break
    }
    return dedupeBy(collected, (item) => item.code)
  }

  private async fetchIssues(project: string, query: IssueQuery): Promise<IssueSummary[]> {
    const collected: IssueSummary[] = []
    // `DescribeIssueList` is offset/limit paginated and the client asks once,
    // without a limit. Defaulting to one page (the old behaviour) returned 50
    // rows and silently hid the rest, so a list request reads every page up to
    // the configured `maxPages` bound unless the caller asks for less.
    const maxLimit = this.config.coding.pageSize * this.config.coding.maxPages
    const limit = Math.min(query.limit ?? maxLimit, maxLimit)
    const types = query.types ?? []
    // `IssueType` only accepts one value; multiple types go through a condition.
    const issueType = types.length === 1 ? types[0]! : 'ALL'
    const conditions = buildConditions({ ...query, types: types.length > 1 ? types : [] })

    for (let page = 0; page < this.config.coding.maxPages && collected.length < limit; page += 1) {
      const payload = await this.call('DescribeIssueList', {
        ProjectName: project,
        IssueType: issueType,
        Conditions: conditions,
        SortKey: 'CREATED_AT',
        SortValue: 'DESC',
        Offset: page * this.config.coding.pageSize,
        Limit: this.config.coding.pageSize,
        ShowImageOutUrl: true,
      })
      const items = normalizeIssues(payload)
      collected.push(...items)
      if (items.length < this.config.coding.pageSize) break
    }
    return dedupeBy(collected, (item) => String(item.code)).slice(0, limit)
  }
}

/** Cache owner subscribes to raw write events; the call path never invalidates directly. */
export function registerWriteCacheInvalidation(ctx: Context, service: CodingService): void {
  ctx.on?.('devstudio/openapi-write', (event: OpenApiWriteEvent) => service.invalidateWriteCache(event))
}

const MESSAGE_DETAIL_LIMIT = 200

/**
 * One sentence for the failure placeholder. The upstream code/message stay in
 * their own fields so the UI can show them verbatim.
 */
function diagnoseMessage(
  base: string,
  body: UpstreamBodyInfo | undefined,
  url: string,
  requiresWebSession: boolean,
): string {
  if (requiresWebSession) {
    return isProjectFilePreviewUrl(url)
      ? '这是 CODING 项目文件的预览图，访问令牌读不到，需要网页登录态；请在浏览器打开原图地址'
      : '这张图来自 CODING 网页接口，访问令牌读不到，需要网页登录态；请在浏览器打开原图地址'
  }
  const detail = [body?.code, body?.message].filter(Boolean).join('：')
  return detail ? `上游返回错误：${detail.slice(0, MESSAGE_DETAIL_LIMIT)}` : base
}

function writeEvent(
  action: string,
  params: Record<string, unknown>,
  callId?: string,
): OpenApiWriteEvent {
  return {
    action,
    ...(callId ? { callId } : {}),
    ...(typeof params.ProjectName === 'string' ? { project: params.ProjectName } : {}),
    ...(typeof params.IssueCode === 'number' ? { issueCode: params.IssueCode } : {}),
    ...(typeof params.RequirementCode === 'number' ? { requirementCode: params.RequirementCode } : {}),
  }
}

function toolError(error: unknown): unknown {
  if (!isCodingError(error)) return error
  const identity = [
    error.code,
    error.requestId ? `RequestId=${error.requestId}` : undefined,
  ].filter(Boolean).join(', ')
  const wrapped = new CodingError(
    error.code,
    `[${identity}] ${error.message}`,
    error.retryAfter,
    error.upstreamCode,
  )
  if (error.requestId) wrapped.requestId = error.requestId
  return wrapped
}

function autoUserIdError(error: unknown): unknown {
  const hint = '获取当前用户失败'
  if (!isCodingError(error)) {
    return new CodingError('UPSTREAM_ERROR', `${hint}：${String((error as Error)?.message ?? error)}`)
  }
  const wrapped = new CodingError(error.code, `${hint}：${error.message}`, error.retryAfter, error.upstreamCode)
  if (error.requestId) wrapped.requestId = error.requestId
  return wrapped
}

export function buildConditions(
  query: IssueQuery,
): Array<{ Key: string; Value?: string; ConstValue?: string }> {
  const conditions: Array<{ Key: string; Value?: string; ConstValue?: string }> = []
  if (query.iteration) conditions.push({ Key: 'ITERATION', Value: String(query.iteration) })
  if (query.types?.length) conditions.push({ Key: 'ISSUE_TYPE', Value: query.types.join(',') })
  // STATUS takes IssueStatusId values, not status names.
  if (query.statusIds?.length) conditions.push({ Key: 'STATUS', Value: query.statusIds.join(',') })
  if (query.statusTypes?.length) conditions.push({ Key: 'STATUS_TYPE', Value: query.statusTypes.join(',') })
  if (query.priorities?.length) conditions.push({ Key: 'PRIORITY', Value: query.priorities.join(',') })
  const assignees = query.assignees ?? []
  // `ASSIGNEE` takes comma-separated user ids. Names, member-scoped ids from
  // other contexts, or an empty value would make CODING ignore the condition
  // and return every assignee, so reject them instead of sending them.
  const assigneeIds = [
    ...new Set(
      assignees
        .filter((value) => value !== 'UNSPECIFIC')
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ]
  const invalidAssignee = assigneeIds.find((value) => !/^[1-9]\d*$/.test(value))
  if (invalidAssignee !== undefined) {
    throw new CodingError(
      'INVALID_ARGUMENT',
      `负责人筛选值必须是用户 ID，收到 ${invalidAssignee}；未指派请使用 UNSPECIFIC`,
    )
  }
  if (assigneeIds.length) conditions.push({ Key: 'ASSIGNEE', Value: assigneeIds.join(',') })
  else if (assignees.includes('UNSPECIFIC')) conditions.push({ Key: 'ASSIGNEE', ConstValue: 'UNSPECIFIC' })
  if (query.keyword) conditions.push({ Key: 'KEYWORD', Value: query.keyword })
  return conditions
}

function assertCredentialRef(ref: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) {
    throw new CodingError('INVALID_ARGUMENT', '凭据名称必须是 POSIX 标识符')
  }
}

/** `{version:1,username,token}`; a bare string is a legacy token-only value. */
export function parseCredentialValue(raw: string): { username?: string; token?: string } {
  const text = raw.trim()
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as { username?: unknown; token?: unknown }
      if (typeof parsed.token === 'string') {
        return {
          ...(typeof parsed.username === 'string' && parsed.username ? { username: parsed.username } : {}),
          token: parsed.token,
        }
      }
    } catch {
      // Fall through to the legacy raw token.
    }
  }
  return text ? { token: text } : {}
}

export function encodeCredential(username: string, token: string): string {
  return JSON.stringify({ version: 1, username, token })
}

function createCodingClient(
  config: Config,
  resolveToken: () => Promise<string | undefined>,
): { client: CodingApi; mock?: MockCodingClient } {
  if (config.coding.mode === 'mock') {
    const mock = new MockCodingClient()
    return { client: mock, mock }
  }
  return {
    client: new CodingClient({
      gateway: resolveGateway(config),
      authMode: config.coding.authMode,
      timeoutMs: config.coding.timeoutMs,
      resolveToken,
    }),
  }
}

function connectionChanged(previous: Config, next: Config): boolean {
  return (
    previous.coding.mode !== next.coding.mode ||
    previous.coding.gateway !== next.coding.gateway ||
    previous.coding.team !== next.coding.team ||
    previous.coding.authMode !== next.coding.authMode ||
    previous.coding.tokenRef !== next.coding.tokenRef ||
    previous.coding.timeoutMs !== next.coding.timeoutMs
  )
}

function cacheScopeFor(config: Config): string {
  return `${config.coding.mode}:${shortHash(
    [config.coding.gateway, config.coding.team, config.coding.authMode, config.coding.tokenRef].join('|'),
  )}`
}

/** Requested image host for diagnostics; undefined for a non-URL value. */
function imageHost(source: string): string | undefined {
  try {
    return new URL(source).host
  } catch {
    return undefined
  }
}

function dedupeBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  const output: T[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (seen.has(key)) continue
    seen.add(key)
    output.push(item)
  }
  return output
}
