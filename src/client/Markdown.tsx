import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  decodeHtmlEntities,
  isCodingImageHost,
  isSignedUrlExpired,
  normalizeImageReference,
} from '../coding/image-url.js'
import { api, type ImageDiagnosis } from './api.js'

/**
 * Dependency-free Markdown renderer for CODING descriptions and comments.
 * It deliberately supports only the constructs the workbench needs; code
 * blocks and inline code are parsed before images, so `![]()` inside them is
 * always treated as text.
 */
export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseBlocks(text), [text])
  return (
    <div className="ds-rich">
      {blocks.map((block, index) => {
        if (block.type === 'code') {
          return (
            <pre key={index} className="ds-rich-pre">
              <code>{block.text}</code>
            </pre>
          )
        }
        if (block.type === 'heading') {
          return (
            <h4 key={index} className="ds-rich-heading">
              {renderInline(block.text, `h-${index}`)}
            </h4>
          )
        }
        if (block.type === 'list') {
          const items = block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, `li-${index}-${itemIndex}`)}</li>
          ))
          return block.ordered ? (
            <ol key={index} className="ds-rich-list">
              {items}
            </ol>
          ) : (
            <ul key={index} className="ds-rich-list">
              {items}
            </ul>
          )
        }
        return (
          <p key={index} className="ds-rich-p">
            {renderInline(block.text, `p-${index}`)}
          </p>
        )
      })}
    </div>
  )
}

type Block =
  | { type: 'code'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'paragraph'; text: string }

function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let list: { ordered: boolean; items: string[] } | undefined

  const flushList = () => {
    if (!list) return
    blocks.push({ type: 'list', ordered: list.ordered, items: list.items })
    list = undefined
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const fence = /^\s*(```|~~~)\s*[\w-]*\s*$/.exec(line)
    if (fence) {
      flushList()
      const marker = fence[1]!
      const closing = new RegExp(`^\\s*${marker}\\s*$`)
      const code: string[] = []
      index += 1
      while (index < lines.length && !closing.test(lines[index] ?? '')) {
        code.push(lines[index] ?? '')
        index += 1
      }
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }

    if (!line.trim()) {
      flushList()
      continue
    }

    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      flushList()
      blocks.push({ type: 'heading', text: heading[1] ?? '' })
      continue
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || ordered) {
      const nextOrdered = Boolean(ordered)
      if (!list || list.ordered !== nextOrdered) {
        flushList()
        list = { ordered: nextOrdered, items: [] }
      }
      list.items.push((bullet ?? ordered)?.[1] ?? '')
      continue
    }

    flushList()
    blocks.push({ type: 'paragraph', text: line })
  }
  flushList()
  return blocks
}

const INLINE_TOKEN = /(`[^`]+`|\*\*[^*]+\*\*|!\[[^\]]*\]\([^)]*\)|<img\b[^>]*>)/gi

function renderInline(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let cursor = 0
  INLINE_TOKEN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = INLINE_TOKEN.exec(text))) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index))
    nodes.push(renderInlineToken(match[0], `${keyBase}-${match.index}`))
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

function renderInlineToken(token: string, key: string): ReactNode {
  if (token.startsWith('`') && token.endsWith('`')) {
    return <code key={key}>{token.slice(1, -1)}</code>
  }
  if (token.startsWith('**') && token.endsWith('**')) {
    return <strong key={key}>{token.slice(2, -2)}</strong>
  }
  if (token.startsWith('![')) {
    const image = parseMarkdownImage(token)
    return image ? <MarkdownImage key={key} {...image} /> : token
  }
  const htmlImage = parseHtmlImage(token)
  return htmlImage ? <MarkdownImage key={key} {...htmlImage} /> : token
}

function parseMarkdownImage(token: string): { source: string; alt: string; title?: string } | undefined {
  const open = token.indexOf('](')
  if (open < 0) return undefined
  const alt = token.slice(2, open).replace(/\\\]/g, ']')
  let target = token.slice(open + 2, -1).trim()
  let title: string | undefined
  const titled = /^(.*?)\s+["']([^"']*)["']$/.exec(target)
  if (titled) {
    target = titled[1]!.trim()
    title = titled[2]
  }
  if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1)
  target = decodeHtmlEntities(target).trim()
  return target ? { source: target, alt, ...(title ? { title } : {}) } : undefined
}

function parseHtmlImage(tag: string): { source: string; alt: string; title?: string } | undefined {
  const source = htmlAttribute(tag, 'src')
  if (!source) return undefined
  const alt = htmlAttribute(tag, 'alt') ?? ''
  const title = htmlAttribute(tag, 'title')
  return { source: decodeHtmlEntities(source).trim(), alt, ...(title ? { title } : {}) }
}

function htmlAttribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

export interface ClientImageSource {
  src: string
  proxied: boolean
  /** Original URL used when the proxy fails and direct loading is possible. */
  directSrc?: string
  expired?: boolean
}

/** Resolve a reference to something an `<img>` may load without exposing tokens. */
export function resolveClientImageSource(input: string): ClientImageSource | undefined {
  const reference = normalizeImageReference(input)
  if (!reference) return undefined
  if (reference.scheme === 'data' || reference.scheme === 'blob') {
    return { src: reference.value, proxied: false }
  }

  if (reference.absolute) {
    let url: URL
    try {
      url = new URL(reference.value)
    } catch {
      return undefined
    }
    const origin = typeof window === 'undefined' ? undefined : window.location.origin
    if (origin && url.origin === origin) {
      return { src: reference.value, proxied: false, directSrc: reference.value }
    }
    // Public hosts load directly. Every CODING-owned host goes through the
    // same-origin proxy: this avoids HTTPS pages blocking an http image, adds
    // an Authorization header only when needed, and lets us diagnose failures.
    if (!isCodingImageHost(url.hostname)) {
      return { src: reference.value, proxied: false, directSrc: reference.value }
    }
    const expired = isSignedUrlExpired(reference.value)
    return {
      src: proxyUrl(reference.value),
      proxied: true,
      directSrc: reference.value,
      ...(expired ? { expired: true } : {}),
    }
  }

  // Mock assets live on the DSH origin; real relative paths must be resolved by
  // the backend against the CODING host (and possibly with a token).
  if (reference.value.startsWith('/devstudio/')) return { src: reference.value, proxied: false }
  return { src: proxyUrl(reference.value), proxied: true }
}

function proxyUrl(source: string): string {
  return `/devstudio/api/images?src=${encodeURIComponent(source)}`
}

interface ImageProps {
  source: string
  alt: string
  title?: string
}

function MarkdownImage({ source, alt, title }: ImageProps) {
  const target = useMemo(() => resolveClientImageSource(source), [source])
  const [attempt, setAttempt] = useState<'primary' | 'direct' | 'failed'>(
    target?.expired ? 'failed' : 'primary',
  )
  const [activeSrc, setActiveSrc] = useState<string | undefined>(target?.src)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [diagnosis, setDiagnosis] = useState<ImageDiagnosis | undefined>(() =>
    target?.expired ? expiredDiagnosis(source, target.directSrc) : undefined,
  )
  const diagnosed = useRef<string | undefined>(undefined)
  const retried = useRef(false)

  useEffect(() => {
    setAttempt(target?.expired ? 'failed' : 'primary')
    setActiveSrc(target?.src)
    setLoaded(false)
    setOpen(false)
    setDiagnosis(target?.expired ? expiredDiagnosis(source, target.directSrc) : undefined)
    diagnosed.current = undefined
    retried.current = false
  }, [target])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  const handleError = () => {
    // If the proxy path fails, try the original URL once. This covers images
    // that depend on the browser's CODING login cookie and hosts that reject
    // our server-side Referer. Do not fall back from https to http.
    if (attempt === 'primary' && target?.directSrc && canUseDirect(target.directSrc)) {
      setAttempt('direct')
      setActiveSrc(target.directSrc)
      setLoaded(false)
      return
    }
    if (attempt === 'failed') return
    setAttempt('failed')

    if (!target?.proxied) {
      setDiagnosis({ ok: false, kind: 'unknown', message: '图片加载失败', requestedUrl: source })
      console.warn('[devstudio] 图片加载失败', {
        host: hostOf(source),
        reason: 'unknown',
        status: undefined,
        requestedUrl: source,
        browserUrl: target?.src ?? source,
        upstreamUrl: undefined,
      })
      return
    }
    if (diagnosed.current === source) return
    diagnosed.current = source
    void api
      .diagnoseImage(source)
      .then(({ data: result }) => {
        console.warn('[devstudio] 图片加载失败', {
          host: result.host ?? hostOf(source),
          reason: result.kind,
          status: result.status,
          contentType: result.contentType,
          requiresWebSession: result.requiresWebSession,
          upstreamCode: result.upstreamCode,
          upstreamMessage: result.upstreamMessage,
          upstreamBody: result.upstreamBody,
          requestedUrl: source,
          browserUrl: target?.src ?? source,
          upstreamUrl: result.upstreamUrl,
        })
        if (result.ok) {
          // The proxy says the bytes are an image, so the <img> failure was
          // likely transient. Retry once without showing developer text.
          if (!retried.current && target?.src) {
            retried.current = true
            setAttempt('primary')
            setActiveSrc(withRetry(target.src))
            setLoaded(false)
            setDiagnosis(undefined)
            return
          }
          setDiagnosis({ ok: false, kind: 'unknown', message: '图片加载失败，请稍后重试' })
          return
        }
        setDiagnosis(result)
      })
      .catch((error: unknown) => {
        setDiagnosis({ ok: false, kind: 'network', message: '图片加载失败（诊断不可用）' })
        console.warn('[devstudio] 图片诊断不可用', {
          host: hostOf(source),
          reason: 'network',
          status: undefined,
          requestedUrl: source,
          browserUrl: target?.src ?? source,
          upstreamUrl: undefined,
          error: String((error as Error)?.message ?? error),
        })
      })
  }

  if (!target || !activeSrc || attempt === 'failed') {
    const reason = diagnosis?.ok ? 'unknown' : diagnosis?.kind ?? 'unknown'
    const message = diagnosis?.ok
      ? '图片加载失败，请稍后重试'
      : diagnosis?.message ?? (target?.expired ? '图片已过期，请刷新事项后重试' : '图片加载失败')
    const browserUrl = target?.proxied ? target.src : target?.directSrc ?? source
    const addresses: { label: string; value: string }[] = []
    const seen = new Set<string>()
    const addAddress = (label: string, value: string | undefined) => {
      if (!value || seen.has(value)) return
      seen.add(value)
      addresses.push({ label, value })
    }
    addAddress('原图地址', source)
    if (target?.proxied) addAddress('浏览器请求', browserUrl)
    // A web-session-only image cannot be fetched by the proxy, so the absolute
    // address is labelled for the user to open in the logged-in browser.
    addAddress(diagnosis?.requiresWebSession ? '可在浏览器打开' : '上游地址', diagnosis?.upstreamUrl)
    const responseSummary = diagnosis?.status
      ? `HTTP ${diagnosis.status}${diagnosis.contentType ? ` ${diagnosis.contentType}` : ''}`
      : undefined
    return (
      <span
        className="ds-md-image-error"
        data-reason={reason}
        role="group"
        aria-label={`${alt || '图片'}加载失败：${message}`}
      >
        <span className="ds-md-image-error-head">
          <span className="ds-md-image-error-icon" aria-hidden="true">
            !
          </span>
          <span className="ds-md-image-error-text">{message}</span>
        </span>
        <span className="ds-md-image-error-details">
          {responseSummary ? <FailureAddress label="响应" value={responseSummary} /> : null}
          {diagnosis?.upstreamCode ? <FailureAddress label="错误码" value={diagnosis.upstreamCode} /> : null}
          {diagnosis?.upstreamMessage ? (
            <FailureAddress label="错误信息" value={diagnosis.upstreamMessage} />
          ) : null}
          {diagnosis?.upstreamBody ? <FailureAddress label="响应体" value={diagnosis.upstreamBody} /> : null}
          {addresses.map((address) => (
            <FailureAddress
              key={address.label}
              label={address.label}
              value={address.value}
              href={externalHref(address.value)}
            />
          ))}
          {alt ? <span className="ds-md-image-error-alt">{alt}</span> : null}
        </span>
      </span>
    )
  }

  return (
    <>
      <span className={`ds-md-image${loaded ? ' is-loaded' : ''}`}>
        <img
          src={activeSrc}
          alt={alt || '图片'}
          title={title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          role="button"
          tabIndex={0}
          aria-label={`放大预览：${alt || '图片'}`}
          onLoad={() => setLoaded(true)}
          onError={handleError}
          onClick={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setOpen(true)
            }
          }}
        />
        {!loaded ? <span className="ds-md-image-loading">加载中…</span> : null}
      </span>
      {open
        ? createPortal(
          // Portalled to the body: a fixed layer rendered inside the panel is
          // trapped in the panel's stacking context, so Host page chrome used
          // to float over the preview and cover its close button. The body
          // portal also lands after every host drag row in document order,
          // which keeps this layer's own clicks away from the window drag
          // geometry. The Host's window buttons themselves are native (macOS
          // traffic lights, the Windows caption overlay) and are painted above
          // every page layer, so the mask below starts after the strip the Host
          // publishes for them instead of trying to cover it.
          <div
            className="ds-md-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={alt || '图片预览'}
            onClick={() => setOpen(false)}
          >
            <div className="ds-md-lightbox-mask" aria-hidden="true" />
            <div className="ds-md-lightbox-stage">
              <img
                src={activeSrc}
                alt={alt || '图片'}
                title={title}
                onClick={(event) => event.stopPropagation()}
              />
            </div>
            <button
              type="button"
              className="ds-md-lightbox-close"
              aria-label="关闭预览"
              onClick={(event) => {
                event.stopPropagation()
                setOpen(false)
              }}
            >
              ×
            </button>
          </div>,
          document.body,
        )
        : null}
    </>
  )
}

function FailureAddress({ label, value, href }: { label: string; value: string; href?: string }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <span className="ds-md-image-error-field">
      <span className="ds-md-image-error-label">{label}</span>
      {href ? (
        // A new tab keeps the workbench page untouched; the desktop host hands
        // target=_blank HTTP(S) links to the system browser.
        <a
          className="ds-md-image-error-url is-link"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={href}
        >
          {value}
        </a>
      ) : (
        <span
          className={`ds-md-image-error-url${expanded ? ' is-expanded' : ''}`}
          title={value}
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setExpanded((current) => !current)
            }
          }}
        >
          {expanded ? value : middleTruncate(value)}
        </span>
      )}
    </span>
  )
}

/** Only absolute HTTP(S) addresses can be handed to the system browser. */
function externalHref(value: string): string | undefined {
  return /^https?:\/\//i.test(value) ? value : undefined
}

function middleTruncate(value: string, max = 88): string {
  if (value.length <= max) return value
  const head = Math.ceil((max - 1) * 0.62)
  const tail = max - 1 - head
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}

function expiredDiagnosis(source: string, upstreamUrl?: string): ImageDiagnosis {
  return {
    ok: false,
    kind: 'expired',
    status: 403,
    expired: true,
    message: '图片已过期，请刷新事项后重试',
    requestedUrl: source,
    ...(upstreamUrl ? { upstreamUrl } : {}),
  }
}

function withRetry(src: string): string {
  return `${src}${src.includes('?') ? '&' : '?'}retry=1`
}

function canUseDirect(source: string): boolean {
  if (typeof window === 'undefined') return true
  try {
    const url = new URL(source, window.location.href)
    return !(window.location.protocol === 'https:' && url.protocol === 'http:')
  } catch {
    return false
  }
}

function hostOf(source: string): string {
  try {
    const reference = normalizeImageReference(source)
    if (!reference) return 'invalid'
    if (!reference.absolute) return reference.value
    const url = new URL(reference.value)
    return url.host || url.protocol
  } catch {
    return 'invalid'
  }
}
