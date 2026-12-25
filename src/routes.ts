import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Config } from './config.js'
import type { IssueQuery, SessionScope } from './domain.js'
import { CodingError, toErrorPayload } from './coding/errors.js'
import type { Logger } from './logging.js'
import { getBindingBySession } from './runs/bindings.js'
import { ensureIssueSession, ensureIterationSession, adoptSession, type SessionRuntime } from './runs/launcher.js'
import type { CodingService } from './service.js'
import { SkillOperationError } from './skills.js'
import type { BundledSkillCatalog, SkillUploadFile, SkillUploadPolicy } from './skills.js'
import type { Context } from './types.js'

const MAX_BODY_BYTES = 1_048_576
const MAX_SKILL_UPLOAD_BYTES = 12 * 1024 * 1024

interface Reply {
  status: number
  body?: unknown
  /** Binary/text payloads (mock attachment/image previews, image proxy) bypass the JSON envelope. */
  raw?: { contentType: string; data: string | Buffer }
}

/** Register every `/devstudio/api/*` route on the DSH web server. */
export function registerRoutes(
  ctx: Context,
  service: CodingService,
  runtime: SessionRuntime,
  config: Config,
  logger: Logger,
  skills?: BundledSkillCatalog,
): void {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/devstudio',
      // No explicit auth rule: DSH 0.3.0 defaults routes to `required`, and the
      // host's own `webserver/authorize` rejects unauthenticated requests before
      // this handler runs. Re-checking `connection.admit()` here would duplicate
      // that fence and requires an `inject` the plugin does not need.
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const reply = await dispatch(ctx, service, runtime, config, logger, req, skills)
        if (reply.raw) {
          res.writeHead(reply.status, {
            'content-type': reply.raw.contentType,
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          })
          res.end(reply.raw.data)
          return
        }
        res.writeHead(reply.status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        })
        res.end(JSON.stringify(reply.body))
      },
    })
    return typeof dispose === 'function' ? (dispose as () => void) : undefined
  })
}

/** Exported for route-level tests; the server only calls it through the registration. */
export async function dispatch(
  ctx: Context,
  service: CodingService,
  runtime: SessionRuntime,
  config: Config,
  logger: Logger,
  req: IncomingMessage,
  skills?: BundledSkillCatalog,
): Promise<Reply> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (!url.pathname.startsWith('/devstudio')) {
    return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'unknown route' } } }
  }
  const path = url.pathname.slice('/devstudio'.length) || '/'
  const segments = path.split('/').filter(Boolean).map(safeDecode)
  const method = req.method ?? 'GET'
  const refresh = url.searchParams.get('refresh') === '1'

  try {
    if (method === 'GET' && path === '/api/health') {
      return ok({
        ok: true,
        version: config.version,
        mode: service.mode,
        auth: await service.authState(),
        configError: service.configError,
      })
    }

    if (method === 'GET' && path === '/api/templates') {
      return ok(config.templates)
    }

    if (method === 'GET' && path === '/api/skills') {
      if (skills === undefined) throw new CodingError('NOT_FOUND', '技能目录不可用')
      return ok(await skills.list())
    }

    if (method === 'POST' && path === '/api/skills/upload') {
      if (skills === undefined) throw new CodingError('NOT_FOUND', '技能目录不可用')
      const body = await readJson(req, MAX_SKILL_UPLOAD_BYTES)
      if (!Array.isArray(body.files) || body.files.length === 0) {
        throw new CodingError('INVALID_ARGUMENT', 'files 必填')
      }
      const files: SkillUploadFile[] = body.files.map((file) => {
        const record = (file ?? {}) as Record<string, unknown>
        return {
          path: typeof record.path === 'string' ? record.path : '',
          content: typeof record.content === 'string' ? record.content : '',
          encoding: record.encoding === 'base64' ? 'base64' : 'utf8',
        }
      })
      const policy: SkillUploadPolicy =
        body.policy === 'overwrite' || body.policy === 'skip' ? body.policy : 'fail'
      return ok(await skills.upload(files, policy))
    }

    if (method === 'POST' && path === '/api/skills/update') {
      if (skills === undefined) throw new CodingError('NOT_FOUND', '技能目录不可用')
      const body = await readJson(req)
      const name = requireString(body.name, 'name')
      if (typeof body.content !== 'string') {
        throw new CodingError('INVALID_ARGUMENT', 'content 必填')
      }
      return ok(await skills.update(name, body.content))
    }

    if (method === 'POST' && path === '/api/skills/delete') {
      if (skills === undefined) throw new CodingError('NOT_FOUND', '技能目录不可用')
      const body = await readJson(req)
      return ok(await skills.remove(requireString(body.name, 'name')))
    }

    if (method === 'GET' && path === '/api/credentials/status') {
      const ref = url.searchParams.get('ref')
      if (!ref) throw new CodingError('INVALID_ARGUMENT', 'ref 必填')
      return ok(await service.credentialStatus(ref))
    }

    if (method === 'POST' && path === '/api/credentials') {
      const body = await readJson(req)
      const ref = requireString(body.ref, 'ref')
      const value = typeof body.value === 'string' ? body.value : ''
      const username = typeof body.username === 'string' ? body.username : undefined
      return ok(await service.setCredential(ref, value, username))
    }

    if (method === 'POST' && path === '/api/credentials/clear') {
      const body = await readJson(req)
      const ref = requireString(body.ref, 'ref')
      return ok(await service.clearCredential(ref))
    }

    if (
      method === 'GET' &&
      segments[0] === 'api' &&
      segments[1] === 'mock' &&
      segments[2] === 'attachments' &&
      segments[3]
    ) {
      const content = service.attachmentPreview(segments[3])
      if (content === undefined) throw new CodingError('NOT_FOUND', 'Mock 附件不存在')
      return { status: 200, raw: { contentType: 'text/plain; charset=utf-8', data: content } }
    }

    if (
      method === 'GET' &&
      segments[0] === 'api' &&
      segments[1] === 'mock' &&
      segments[2] === 'images' &&
      segments[3]
    ) {
      const image = service.mockImage(segments[3])
      if (image === undefined) throw new CodingError('NOT_FOUND', 'Mock 图片不存在')
      return { status: 200, raw: image }
    }

    if (method === 'GET' && path === '/api/images/diagnose') {
      const source = url.searchParams.get('src')
      if (!source) throw new CodingError('INVALID_ARGUMENT', 'src 必填')
      return ok(await service.diagnoseImage(source))
    }

    if (method === 'GET' && path === '/api/images') {
      const source = url.searchParams.get('src')
      if (!source) throw new CodingError('INVALID_ARGUMENT', 'src 必填')
      return { status: 200, raw: await service.fetchImage(source) }
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'projects' && segments.length === 2) {
      const team = url.searchParams.get('team') ?? config.coding.team
      return cacheReply(await service.listProjects(team, refresh))
    }

    if (segments[0] === 'api' && segments[1] === 'projects' && segments[3] === 'iterations' && segments.length === 4) {
      if (method !== 'GET') return notFound()
      return cacheReply(await service.listIterations(segments[2]!, refresh))
    }

    if (segments[0] === 'api' && segments[1] === 'projects' && segments[3] === 'issues') {
      const project = segments[2]!
      if (segments.length === 4 && method === 'GET') {
        const query: IssueQuery = {
          iteration: url.searchParams.get('iteration') ?? undefined,
          types: listParam(url.searchParams, 'type'),
          statusIds: listParam(url.searchParams, 'status'),
          statusTypes: listParam(url.searchParams, 'statusType'),
          assignees: listParam(url.searchParams, 'assignee'),
          priorities: listParam(url.searchParams, 'priority'),
          keyword: url.searchParams.get('keyword') ?? undefined,
          limit: numberParam(url.searchParams.get('limit')),
        }
        return cacheReply(await service.listIssues(project, query, refresh))
      }

      const code = Number(segments[4])
      if (!Number.isFinite(code) || code <= 0) {
        throw new CodingError('INVALID_ARGUMENT', '事项编号无效')
      }

      if (segments.length === 5 && method === 'GET') {
        return cacheReply(await service.getIssue(project, code, refresh))
      }
      if (segments[5] === 'comments' && segments.length === 6 && method === 'GET') {
        return cacheReply(await service.getComments(project, code, refresh))
      }
      if (segments[5] === 'relations' && segments.length === 6 && method === 'GET') {
        return cacheReply(await service.getRelations(project, code, refresh))
      }
      if (segments[5] === 'attachments' && segments[7] === 'url' && method === 'GET') {
        const urlValue = await service.getAttachmentUrl(project, code, segments[6]!)
        return ok({ url: urlValue })
      }
    }

    if (method === 'POST' && path === '/api/sessions/iteration') {
      const body = await readJson(req)
      const project = requireString(body.project, 'project')
      const iterationCode = requireString(body.iterationCode, 'iterationCode')
      const result = await ensureIterationSession(
        ctx,
        service,
        runtime,
        config,
        { project, iterationCode },
        logger,
      )
      return ok(result)
    }

    if (method === 'POST' && path === '/api/sessions') {
      const body = await readJson(req)
      const project = requireString(body.project, 'project')
      const result = await ensureIssueSession(
        ctx,
        service,
        runtime,
        config,
        { project, issueCode: requireIssueCode(body.issueCode) },
        logger,
      )
      return ok(result)
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'sessions' && segments[2]) {
      // A Session without a binding is the common case, not an error: the
      // composer actions hide themselves on `null` and must not log a failure
      // every time the user opens an ordinary conversation. Those actions are
      // issue-specific, so an iteration conversation answers `null` as well.
      const binding = await getBindingBySession(service.kvStore, segments[2])
      return ok(binding?.kind === 'issue' ? binding : null)
    }

    // The client reports the conversation the host opened when the user moved a
    // still-blank scope conversation to another Workspace; DSH creates a new
    // Session there, so the binding has to be handed over explicitly. The body
    // names the scope: an issue code or an iteration code.
    if (
      method === 'POST' &&
      segments[0] === 'api' &&
      segments[1] === 'sessions' &&
      segments[2] &&
      segments[3] === 'adopt' &&
      segments.length === 4
    ) {
      const body = await readJson(req)
      const project = requireString(body.project, 'project')
      const iterationCode = typeof body.iterationCode === 'string' ? body.iterationCode.trim() : ''
      const scope: SessionScope = iterationCode
        ? { kind: 'iteration', project, iterationCode }
        : { kind: 'issue', project, issueCode: requireIssueCode(body.issueCode) }
      return ok(await adoptSession(ctx, service, config, { scope, sessionId: segments[2] }, logger))
    }

    return notFound()
  } catch (error) {
    if (error instanceof SkillOperationError) {
      logger.warn(`${req.method} ${path} rejected`, { code: error.code })
      return {
        status: error.status,
        body: {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
        },
      }
    }
    const payload = toErrorPayload(error)
    logger.warn(`${req.method} ${path} failed`, { code: (payload.body as any)?.error?.code })
    return { status: payload.status, body: payload.body }
  }
}

function ok(data: unknown, meta?: Record<string, unknown>): Reply {
  return { status: 200, body: { data, meta: { stale: false, fetchedAt: Date.now(), source: 'upstream', ...meta } } }
}

function cacheReply<T>(result: { value: T; stale: boolean; fetchedAt: number }): Reply {
  return {
    status: 200,
    body: { data: result.value, meta: { stale: result.stale, fetchedAt: result.fetchedAt, source: result.stale ? 'stale' : 'upstream' } },
  }
}

function notFound(): Reply {
  return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'unknown route' } } }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function numberParam(value: string | null): number | undefined {
  if (!value) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** Repeated query keys accumulate; a single key stays backward compatible. */
function listParam(params: URLSearchParams, key: string): string[] | undefined {
  const values = params.getAll(key).map((value) => value.trim()).filter(Boolean)
  return values.length ? values : undefined
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CodingError('INVALID_ARGUMENT', `${field} 必填`)
  }
  return value
}

/** CODING issue codes are positive integers; anything else is a client bug. */
function requireIssueCode(value: unknown): number {
  const issueCode = Number(value)
  if (!Number.isFinite(issueCode) || issueCode <= 0) {
    throw new CodingError('INVALID_ARGUMENT', 'issueCode 无效')
  }
  return issueCode
}

async function readJson(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > maxBytes) throw new CodingError('INVALID_ARGUMENT', '请求体过大')
    chunks.push(buffer)
  }
  if (!size) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  } catch {
    throw new CodingError('INVALID_ARGUMENT', '请求体不是合法 JSON')
  }
}
