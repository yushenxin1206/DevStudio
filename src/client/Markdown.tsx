import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { decodeHtmlEntities, isCodingImageHost, isPresignedImageUrl, normalizeImageReference } from '../coding/image-url.js'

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

/** Resolve a reference to something an `<img>` may load without exposing tokens. */
export function resolveClientImageSource(input: string): { src: string; proxied: boolean } | undefined {
  const reference = normalizeImageReference(input)
  if (!reference) return undefined
  if (reference.scheme === 'data' || reference.scheme === 'blob') {
    return { src: reference.value, proxied: false }
  }
  if (reference.absolute) {
    if (isPresignedImageUrl(reference.value)) return { src: reference.value, proxied: false }
    const origin = typeof window === 'undefined' ? undefined : window.location.origin
    try {
      const url = new URL(reference.value)
      if (origin && url.origin === origin) return { src: reference.value, proxied: false }
      // Public hosts load directly; CODING-owned hosts may need the token and
      // therefore go through the authenticated proxy.
      if (!isCodingImageHost(url.hostname)) return { src: reference.value, proxied: false }
    } catch {
      return undefined
    }
    return { src: proxyUrl(reference.value), proxied: true }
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
  const [failed, setFailed] = useState(!target)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    setFailed(!target)
    setLoaded(false)
    setOpen(false)
  }, [target])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!target || failed) {
    return (
      <span className="ds-md-image-error" role="img" aria-label={`${alt || '图片'}加载失败`}>
        <span className="ds-md-image-error-icon" aria-hidden="true">
          !
        </span>
        <span className="ds-md-image-error-text">图片加载失败</span>
        {alt ? <span className="ds-md-image-error-alt">{alt}</span> : null}
      </span>
    )
  }

  return (
    <>
      <span className={`ds-md-image${loaded ? ' is-loaded' : ''}`}>
        <img
          src={target.src}
          alt={alt || '图片'}
          title={title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          role="button"
          tabIndex={0}
          aria-label={`放大预览：${alt || '图片'}`}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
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
      {open ? (
        <span
          className="ds-md-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={alt || '图片预览'}
          onClick={() => setOpen(false)}
        >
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
          <img
            src={target.src}
            alt={alt || '图片'}
            title={title}
            onClick={(event) => event.stopPropagation()}
          />
        </span>
      ) : null}
    </>
  )
}
