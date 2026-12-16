import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const REDACTED = '***'

/**
 * Minimal logger with token redaction. DSH injects `ctx.logger`; when it is
 * missing (tests, headless harness) this falls back to the console with the
 * same prefix so log scraping stays uniform.
 */
export interface Logger {
  info(message: string, ...args: unknown[]): void
  warn(message: string, ...args: unknown[]): void
  error(message: string, ...args: unknown[]): void
  /**
   * Key business operation (open a conversation, clone landing, skill upload,
   * ...). Console output stays at info level; the daily file sink keeps these
   * lines while plain `info` stays console-only, so the file never fills with
   * browsing chatter. Every argument goes through the same redaction as the
   * other levels.
   */
  op(message: string, ...args: unknown[]): void
}

/** Receives one formatted, already redacted log line. */
export interface LogSink {
  write(line: string): void
}

export function createLogger(
  base: Partial<Logger> | undefined,
  secrets: () => string[] = () => [],
  sink?: LogSink,
): Logger {
  const emit = (level: 'info' | 'op' | 'warn' | 'error', message: string, args: unknown[]) => {
    const text = `[devstudio] ${redact(message, secrets())}`
    const rest = args.map((arg) => sanitizeValue(arg, secrets()))
    // `op` reads as info on the console; the file keeps it under its own tag.
    const consoleLevel = level === 'op' ? 'info' : level
    if (sink !== undefined && level !== 'info') {
      try {
        sink.write(formatLine(level, text, rest))
      } catch {
        // A log sink must never break the caller's flow.
      }
    }
    const target = base?.[consoleLevel]
    if (typeof target === 'function') {
      target.call(base, text, ...rest)
      return
    }
    const consoleFn =
      consoleLevel === 'error' ? console.error : consoleLevel === 'warn' ? console.warn : console.info
    consoleFn(text, ...rest)
  }

  return {
    info: (message, ...args) => emit('info', message, args),
    warn: (message, ...args) => emit('warn', message, args),
    error: (message, ...args) => emit('error', message, args),
    op: (message, ...args) => emit('op', message, args),
  }
}

/** One line-oriented daily log file: `<dir>/devstudio-YYYY-MM-DD.log` (local day). */
export interface FileSinkOptions {
  dir: string
  /** Injectable clock so the day roll-over is testable. */
  now?: () => Date
}

/**
 * Append-only daily log file. Appends are fire-and-forget: the directory is
 * created once, and after the first failure the sink disables itself instead
 * of raising or retrying on every record, so logging can never stall or fail
 * the plugin's real work.
 */
export function createFileSink(options: FileSinkOptions): LogSink {
  const now = options.now ?? (() => new Date())
  let disabled = false
  let ready: Promise<boolean> | undefined
  const ensureDir = (): Promise<boolean> =>
    (ready ??= mkdir(options.dir, { recursive: true }).then(
      () => true,
      () => false,
    ))

  return {
    write(line: string): void {
      if (disabled) return
      try {
        const file = join(options.dir, `devstudio-${dayStamp(now())}.log`)
        void ensureDir()
          .then((ok) => {
            if (!ok) {
              disabled = true
              return
            }
            return appendFile(file, `${line}\n`, 'utf8')
          })
          .catch(() => {
            disabled = true
          })
      } catch {
        disabled = true
      }
    },
  }
}

export function redact(text: string, secrets: string[]): string {
  let output = scrubSecrets(text)
  for (const secret of secrets) {
    if (secret.length >= 8) output = output.split(secret).join(REDACTED)
  }
  return output
}

/**
 * Redact credentials whose shape is recognizable without knowing their value:
 * header/pair syntax, scheme prefixes, and presigned URL query parameters
 * (CODING image URLs carry the token in `Signature`/`X-Amz-Signature`).
 */
function scrubSecrets(text: string): string {
  return text
    .replace(/(\b(?:authorization|proxy-authorization|cookie|set-cookie)\b\s*[:=]\s*)[^\r\n]+/gi, `$1${REDACTED}`)
    .replace(/\b(Bearer|Basic|token)\s+([A-Za-z0-9._~+/=-]{8,})/gi, `$1 ${REDACTED}`)
    .replace(/([?&](?:signature|x-amz-signature|x-amz-credential|x-token|token|access_token)=)[^&\s#]*/gi, `$1${REDACTED}`)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${REDACTED}@`)
}

function sanitizeValue(value: unknown, secrets: string[]): unknown {
  if (typeof value === 'string') return redact(value, secrets)
  if (value instanceof Error) return redact(value.message, secrets)
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, secrets))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSecretKey(key) ? REDACTED : sanitizeValue(inner, secrets)
    }
    return out
  }
  return value
}

function isSecretKey(key: string): boolean {
  return /token|secret|authorization|password|credential|cookie/i.test(key)
}

function formatLine(level: 'op' | 'warn' | 'error', text: string, args: unknown[]): string {
  const tail = args.length === 0 ? '' : ` ${args.map(safeStringify).join(' ')}`
  return `${timestamp(new Date())} ${level.toUpperCase()} ${text}${tail}`
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')

/** Local ISO-like stamp with the numeric offset, so cross-machine logs stay comparable. */
function timestamp(date: Date): string {
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const zone = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  return `${dayStamp(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}${zone}`
}

function dayStamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
