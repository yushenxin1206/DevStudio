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
