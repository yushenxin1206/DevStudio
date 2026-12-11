import type { Config } from '../config.js'
import { resolveGateway } from '../config.js'
import { CodingError } from './errors.js'
import { isCodingImageHost, isPresignedImageUrl, normalizeImageReference } from './image-url.js'

export interface CodingImageTarget {
  /** Exact absolute URL to request; existing percent-encoding is never rewritten. */
  url: string
  /** False for a pre-signed URL, which must be fetched without an Authorization header. */
  requiresAuth: boolean
  host: string
  protocol: string
  port: string
}

export type ImageFailureKind =
  | 'expired'
  | 'not-found'
  | 'forbidden'
  | 'host-rejected'
  | 'invalid'
  | 'not-image'
  | 'upstream'
  | 'network'

export interface ImageDiagnosis {
  ok: boolean
  kind: 'ok' | ImageFailureKind
  message: string
  status?: number
  host?: string
  expired?: boolean
  /** Original reference from the issue body. */
  requestedUrl?: string
  /** Absolute URL that the proxy actually requested. */
  upstreamUrl?: string
  /** Upstream response content-type, when a response was received. */
  contentType?: string
  /** Error code from a JSON failure body (`{"Response":{"Error":{"Code":..}}}`). */
  upstreamCode?: string
  /** Error message from the same JSON failure body. */
  upstreamMessage?: string
  /** Whitespace-collapsed prefix of a non-image upstream body. */
  upstreamBody?: string
  /** The URL is a CODING web-app route, which needs a browser session, not a token. */
  requiresWebSession?: boolean
}

/**
 * Convert a Markdown/HTML image reference into an upstream URL. Relative paths
 * resolve against the CODING host; only CODING-owned hosts are allowed so the
 * proxy cannot be used as an open SSRF relay.
 */
export function resolveCodingImageTarget(source: string, config: Config): CodingImageTarget {
  const reference = normalizeImageReference(source)
  if (!reference) throw new CodingError('INVALID_ARGUMENT', '图片地址无效')
  if (reference.scheme === 'data' || reference.scheme === 'blob') {
    throw new CodingError('INVALID_ARGUMENT', '代理不支持 data/blob 图片')
  }

  let url: URL
  try {
    if (reference.absolute) {
      url = new URL(reference.value)
    } else {
      const base = codingBaseUrl(config)
      if (!base) {
        throw new CodingError('INVALID_ARGUMENT', '无法确定 CODING 图床基址，请配置 coding.team 或完整 gateway')
      }
      url = new URL(reference.value, withTrailingSlash(base))
    }
  } catch (error) {
    if (error instanceof CodingError) throw error
    throw new CodingError('INVALID_ARGUMENT', '图片地址无效')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CodingError('INVALID_ARGUMENT', '图片地址只支持 http(s)')
  }
  if (!isAllowedCodingImageHost(url.hostname, config)) {
    throw new CodingError('FORBIDDEN', `图片域名 ${url.hostname} 不在允许列表`)
  }

  // Keep the original absolute string for signed URLs. `URL.toString()` can
  // normalize escaping, and changing even one escape invalidates SigV4.
  const original = reference.absolute ? reference.value : url.toString()
  return {
    url: original,
    requiresAuth: !isPresignedImageUrl(reference.value),
    host: url.hostname,
    protocol: url.protocol,
    port: url.port,
  }
}

/**
 * Build upstream headers. Pre-signed requests deliberately contain no
 * Authorization header; object storage rejects a signature combined with one.
 * Referer mimics the CODING web origin because some image gateways hotlink-check
 * that value instead of accepting a DSH page referer.
 */
export function imageRequestHeaders(
  target: CodingImageTarget,
  config: Config,
  token?: string,
): Record<string, string> {
  const referer = codingBaseUrl(config) ?? new URL(target.url).origin
  const headers: Record<string, string> = {
    Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    'Accept-Encoding': 'identity',
    Referer: withTrailingSlash(referer),
    'User-Agent': `DevStudio/${config.version}`,
  }
  if (target.requiresAuth && token) {
    headers.Authorization = config.coding.authMode === 'oauth' ? `Bearer ${token}` : `token ${token}`
  }
  return headers
}

export function classifyImageFailure(status: number, signed: boolean): { kind: ImageFailureKind; message: string } {
  if (status === 401 || status === 403) {
    return signed
      ? { kind: 'expired', message: '图片已过期，请刷新事项后重试' }
      : { kind: 'forbidden', message: '没有权限查看这张图片，请确认 CODING 登录状态' }
  }
  if (status === 404) return { kind: 'not-found', message: '图片不存在或已被删除' }
  if (status === 429) return { kind: 'upstream', message: '图片服务繁忙，请稍后重试' }
  if (status >= 500) return { kind: 'upstream', message: '图片服务暂时不可用，请稍后重试' }
  return { kind: 'upstream', message: '图片加载失败，请稍后重试' }
}

/**
 * A 200 response is only success when it actually carries an image. A login or
 * SSO page served with text/html is a failure, not "image accessible".
 */
export function classifyImageResponse(
  status: number,
  contentType: string | null,
  signed: boolean,
): { ok: boolean; kind: 'ok' | ImageFailureKind; message: string } {
  if (status >= 200 && status < 300) {
    const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase()
    if (type.startsWith('image/')) return { ok: true, kind: 'ok', message: '图片可访问' }
    return {
      ok: false,
      kind: 'not-image',
      message: '图片地址返回的不是图片，请重新登录 CODING 后再试',
    }
  }
  return { ok: false, ...classifyImageFailure(status, signed) }
}

export interface UpstreamBodyInfo {
  /** CODING error code from a JSON failure body, when present. */
  code?: string
  /** CODING error message from the same body, when present. */
  message?: string
  /** Whitespace-collapsed prefix of the raw body; safe to show in the UI. */
  snippet: string
}

const SNIPPET_LIMIT = 240
const MESSAGE_LIMIT = 300

/**
 * CODING web routes answer failures with a 200 and a JSON envelope such as
 * `{"Response":{"Error":{"Code":..,"Message":..}}}`. The HTTP status alone says
 * nothing, so the body is the only evidence of why an image cannot be read.
 */
export function parseUpstreamBody(text: string): UpstreamBodyInfo | undefined {
  const raw = text.trim()
  if (!raw) return undefined
  const info: UpstreamBodyInfo = { snippet: collapseWhitespace(raw).slice(0, SNIPPET_LIMIT) }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // A truncated or non-JSON body: keep whatever the regexes can still find.
    parsed = undefined
  }

  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>
    const response = asRecord(record.Response) ?? asRecord(record.response)
    const error = asRecord(response?.Error) ?? asRecord(response?.error)
    const topError = error ?? asRecord(record.Error) ?? asRecord(record.error)
    const code = firstText(topError?.Code, topError?.code, record.Code, record.code)
    const message = firstText(
      topError?.Message,
      topError?.message,
      response?.Message,
      response?.message,
      record.Message,
      record.message,
      record.errorMessage,
      typeof record.error === 'string' ? record.error : undefined,
    )
    if (code) info.code = code.slice(0, 80)
    if (message) info.message = message.slice(0, MESSAGE_LIMIT)
    return info
  }

  const code = /"Code"\s*:\s*"?([^",}\s]+)/i.exec(raw)?.[1]
  const message = /"Message"\s*:\s*"((?:[^"\\]|\\.)*)(?:"|$)/i.exec(raw)?.[1]
  if (code) info.code = code.slice(0, 80)
  if (message) info.message = unescapeJsonString(message).slice(0, MESSAGE_LIMIT)
  return info
}

/** Read at most `limit` bytes of a response body, then cancel the stream. */
export async function readResponsePrefix(response: Response, limit = 2048): Promise<string> {
  const body = response.body
  if (!body) return (await response.text().catch(() => '')).slice(0, limit)

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (size < limit) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.length) continue
      chunks.push(value)
      size += value.length
    }
  } catch {
    // Keep the bytes that did arrive; a reset body is still evidence.
  } finally {
    await reader.cancel().catch(() => undefined)
  }

  const merged = new Uint8Array(Math.min(size, limit))
  let offset = 0
  for (const chunk of chunks) {
    if (offset >= merged.length) break
    const slice = chunk.subarray(0, merged.length - offset)
    merged.set(slice, offset)
    offset += slice.length
  }
  return new TextDecoder().decode(merged)
}

/** OpenAPI actions live under `/open-api`; `/api/...` is the CODING web app. */
export function isWebAppImageRoute(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith('/api/')
  } catch {
    return false
  }
}

/** `/api/project/{id}/files/{fileId}/imagePreview` is a project-file preview. */
export function isProjectFilePreviewUrl(url: string): boolean {
  try {
    return /^\/api\/project\/[^/]+\/files\/[^/]+\/imagePreview$/.test(new URL(url).pathname)
  } catch {
    return false
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return undefined
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ')
}

function unescapeJsonString(value: string): string {
  return value.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
}

export function isAllowedCodingImageHost(hostname: string, config: Config): boolean {
  const host = hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return false

  const exact = new Set<string>()
  try {
    exact.add(new URL(resolveGateway(config)).hostname.toLowerCase())
  } catch {
    // A malformed gateway is reported when the client is built; keep the suffix rules.
  }
  if (config.coding.team) exact.add(`${config.coding.team.toLowerCase()}.coding.net`)
  if (exact.has(host)) return true

  return isCodingImageHost(host)
}

/** Relative image paths are relative to the CODING web host, not the DSH host. */
export function codingBaseUrl(config: Config): string | undefined {
  if (config.coding.gateway.includes('{team}') && !config.coding.team) return undefined
  try {
    const url = new URL(resolveGateway(config))
    if (!url.hostname || url.hostname.startsWith('.')) return undefined
    return url.origin
  } catch {
    return undefined
  }
}

function withTrailingSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`
}
