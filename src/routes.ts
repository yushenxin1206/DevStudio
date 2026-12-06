import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Config } from './config.js'
import type { IssueQuery, IssueType, RunStage } from './domain.js'
import { CodingError, toErrorPayload } from './coding/errors.js'
import type { Logger } from './logging.js'
import { getBindingBySession, updateBinding } from './runs/bindings.js'
import { readArtifact, readManifest } from './runs/artifacts.js'
import { advanceStage, ensureIssueSession, type SessionRuntime } from './runs/launcher.js'
import { applyMockStageAction, useMockAgent, type StageAction } from './runs/mock-agent.js'
import type { CodingService } from './service.js'
import type { Context } from './types.js'
import { join } from 'node:path'

const STAGES: RunStage[] = ['analyze', 'testcases', 'design', 'verify']
const MAX_BODY_BYTES = 1_048_576

interface Reply {
  status: number
  body?: unknown
  /** Binary/text payloads (mock attachment preview) bypass the JSON envelope. */
  raw?: { contentType: string; data: string }
}

/** Register every `/devstudio/api/*` route on the DSH web server. */
export function registerRoutes(
  ctx: Context,
  service: CodingService,
  runtime: SessionRuntime,
  config: Config,
  logger: Logger,
): void {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/devstudio',
      handler: async (req: IncomingMessage, res: ServerResponse) => {
        const reply = await dispatch(ctx, service, runtime, config, logger, req)
        if (reply.raw) {
          res.writeHead(reply.status, {
            'content-type': reply.raw.contentType,
            'cache-control': 'no-store',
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
): Promise<Reply> {
  const connection = ctx.get?.<{ requestRejection(request: { headers: unknown }): number | undefined }>('connection')
  const rejection = connection?.requestRejection({ headers: req.headers })
  if (rejection) {
    return { status: rejection, body: { error: { code: rejection === 401 ? 'AUTH_REQUIRED' : 'FORBIDDEN', message: '请求被拒绝' } } }
  }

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
      return ok({ ok: true, version: config.version, mode: service.mode, auth: await service.authState() })
    }

    if (
      method === 'GET' &&
      segments[0] === 'api' &&
      segments[1] === 'mock' &&
      segments[2] === 'attachments' &&
      segments[3]
    ) {
      const content = service.attachmentPreview(segments[3])
      if (content === undefined) throw new CodingError('NOT_FOUND', '演示附件不存在')
      return { status: 200, raw: { contentType: 'text/plain; charset=utf-8', data: content } }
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
          type: (url.searchParams.get('type') as IssueType | null) ?? undefined,
          status: url.searchParams.get('status') ?? undefined,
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

    if (method === 'POST' && path === '/api/runs') {
      const body = await readJson(req)
      const project = requireString(body.project, 'project')
      const issueCode = Number(body.issueCode)
      if (!Number.isFinite(issueCode) || issueCode <= 0) {
        throw new CodingError('INVALID_ARGUMENT', 'issueCode 无效')
      }
      const stage = STAGES.includes(body.stage as RunStage) ? (body.stage as RunStage) : 'analyze'
      const result = await ensureIssueSession(ctx, service, runtime, config, {
        project,
        issueCode,
        stage,
      })
      return ok({ ...result, stage })
    }

    if (segments[0] === 'api' && segments[1] === 'runs' && segments[2]) {
      const sessionId = segments[2]
      const binding = await getBindingBySession(service.kvStore, sessionId)
      if (!binding) throw new CodingError('NOT_FOUND', '会话绑定不存在')

      if (segments.length === 3 && method === 'GET') {
        const manifest = await readManifest(join(binding.workspaceRoot, '.devstudio', 'runs', sessionId)).catch(
          () => undefined,
        )
        return ok({ binding, manifest: manifest ?? { stages: [] } })
      }

      if (segments.length === 5 && segments[3] === 'artifacts' && method === 'GET') {
        const stage = segments[4]
        if (!STAGES.includes(stage as RunStage)) {
          throw new CodingError('INVALID_ARGUMENT', '阶段无效')
        }
        const artifact = await readArtifact(
          binding.workspaceRoot,
          sessionId,
          stage as RunStage,
          numberParam(url.searchParams.get('version')),
        )
        if (!artifact) throw new CodingError('NOT_FOUND', '阶段产物不存在')
        return ok({
          stage,
          version: artifact.entry.version,
          format: artifact.entry.format,
          path: artifact.entry.path,
          sha256: artifact.entry.sha256,
          approved: artifact.entry.approved,
          createdAt: artifact.entry.createdAt,
          content: artifact.content,
        })
      }

      if (segments.length === 4 && segments[3] === 'stage' && method === 'POST') {
        const body = await readJson(req)
        const action = String(body.action ?? '')
        if (!['start', 'approve', 'reject', 'retry'].includes(action)) {
          throw new CodingError('INVALID_ARGUMENT', 'action 无效')
        }
        const stage = STAGES.includes(body.stage as RunStage) ? (body.stage as RunStage) : binding.lastStage ?? 'analyze'
        const note = typeof body.note === 'string' ? body.note : undefined

        if (useMockAgent(config)) {
          const updated = await applyMockStageAction(
            service,
            binding,
            action as StageAction,
            stage,
            config,
            note,
          )
          return ok({ binding: updated })
        }

        const delivered = await advanceStage(
          ctx,
          runtime,
          binding,
          action as 'start' | 'approve' | 'reject' | 'retry',
          stage,
          note,
        )
        if (!delivered) throw new CodingError('DSH_UNAVAILABLE', '会话当前不可用')
        const status =
          action === 'approve' ? 'approved' : action === 'reject' ? 'running' : action === 'retry' ? 'running' : 'running'
        const updated = await updateBinding(service.kvStore, sessionId, (current) => ({
          ...current,
          lastStage: stage,
          stageStatus: status,
        }))
        return ok({ binding: updated })
      }
    }

    return notFound()
  } catch (error) {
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

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CodingError('INVALID_ARGUMENT', `${field} 必填`)
  }
  return value
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new CodingError('INVALID_ARGUMENT', '请求体过大')
    chunks.push(buffer)
  }
  if (!size) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  } catch {
    throw new CodingError('INVALID_ARGUMENT', '请求体不是合法 JSON')
  }
}
