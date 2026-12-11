/**
 * Image references in CODING descriptions/comments are not uniform: they may be
 * absolute signed URLs, protocol-relative URLs, paths relative to the CODING
 * host, or a host without a scheme. These helpers normalize the reference
 * without decoding the signed query string, so it can be rendered directly or
 * forwarded to the image proxy unchanged.
 */
export interface ImageReference {
  /** Normalized reference; absolute URLs keep their original encoding. */
  value: string
  absolute: boolean
  scheme?: string
}

const SCHEME = /^([a-z][a-z0-9+.-]*):/i
const CODING_IMAGE_SUFFIXES = ['coding.net', 'coding.udp.cntaiping.com']

export function normalizeImageReference(input: string): ImageReference | undefined {
  let raw = decodeHtmlEntities(input).trim()
  if (!raw) return undefined
  if (raw.startsWith('<') && raw.endsWith('>')) raw = raw.slice(1, -1).trim()
  if (!raw) return undefined

  if (raw.startsWith('//')) {
    return { value: `https:${raw}`, absolute: true, scheme: 'https' }
  }

  const scheme = SCHEME.exec(raw)?.[1]?.toLowerCase()
  if (scheme) {
    if (scheme === 'http' || scheme === 'https' || scheme === 'data' || scheme === 'blob') {
      return { value: raw, absolute: true, scheme }
    }
    return undefined
  }

  // A host without a scheme (`thumbor.example.com/...`) is completed with
  // https; a bare filename such as `logo.png` stays a relative path.
  if (looksLikeSchemeLessHost(raw)) {
    return { value: `https://${raw}`, absolute: true, scheme: 'https' }
  }

  return { value: raw, absolute: false }
}

/** Signed URLs (including thumbor paths with an encoded inner signature) need no header. */
export function isPresignedImageUrl(url: string): boolean {
  const decoded = safeDecode(url).toLowerCase()
  if (decoded.includes('x-amz-signature=') || decoded.includes('x-amz-credential=')) return true
  return /(?:^|[?&])(?:signature|expires)=/.test(decoded)
}

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/** CODING-owned hosts may require the OpenAPI token, so the client proxies them. */
export function isCodingImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return CODING_IMAGE_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  )
}

function looksLikeSchemeLessHost(raw: string): boolean {
  if (raw.startsWith('/') || raw.startsWith('.') || raw.startsWith('#')) return false
  const slash = raw.search(/[/?#]/)
  if (slash <= 0) return false
  const hostPort = raw.slice(0, slash)
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(hostPort)) return false
  const labels = hostPort.split(':')[0]!.split('.').filter(Boolean)
  if (labels.length < 2) return false
  const tld = labels[labels.length - 1]!.toLowerCase()
  return labels.length >= 3 || /^(com|net|org|cn|io|dev|app|co|me|xyz|top|site)$/.test(tld)
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
