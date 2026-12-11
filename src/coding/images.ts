import type { Config } from '../config.js'
import { resolveGateway } from '../config.js'
import { CodingError } from './errors.js'
import { isCodingImageHost, isPresignedImageUrl, normalizeImageReference } from './image-url.js'

export interface CodingImageTarget {
  url: string
  /** False for a pre-signed URL, which must be fetched without an Authorization header. */
  requiresAuth: boolean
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
    url = reference.absolute
      ? new URL(reference.value)
      : new URL(reference.value, withTrailingSlash(codingBaseUrl(config)))
  } catch {
    throw new CodingError('INVALID_ARGUMENT', '图片地址无效')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CodingError('INVALID_ARGUMENT', '图片地址只支持 http(s)')
  }
  if (!isAllowedCodingImageHost(url.hostname, config)) {
    throw new CodingError('FORBIDDEN', `图片域名 ${url.hostname} 不在允许列表`)
  }
  return { url: url.toString(), requiresAuth: !isPresignedImageUrl(url.toString()) }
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
export function codingBaseUrl(config: Config): string {
  try {
    return new URL(resolveGateway(config)).origin
  } catch {
    return 'https://coding.net'
  }
}

function withTrailingSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`
}
