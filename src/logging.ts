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
}

export function createLogger(base: Partial<Logger> | undefined, secrets: () => string[] = () => []): Logger {
  const emit = (level: 'info' | 'warn' | 'error', message: string, args: unknown[]) => {
    const text = `[devstudio] ${redact(message, secrets())}`
    const rest = args.map((arg) => redactValue(arg, secrets()))
    const target = base?.[level]
    if (typeof target === 'function') {
      target.call(base, text, ...rest)
      return
    }
    const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info
    consoleFn(text, ...rest)
  }

  return {
    info: (message, ...args) => emit('info', message, args),
    warn: (message, ...args) => emit('warn', message, args),
    error: (message, ...args) => emit('error', message, args),
  }
}

export function redact(text: string, secrets: string[]): string {
  let output = text
  for (const secret of secrets) {
    if (secret.length >= 8) output = output.split(secret).join(REDACTED)
  }
  return output
}

function redactValue(value: unknown, secrets: string[]): unknown {
  if (typeof value === 'string') return redact(value, secrets)
  if (Array.isArray(value)) return value.map((item) => redactValue(item, secrets))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSecretKey(key) ? REDACTED : redactValue(inner, secrets)
    }
    return out
  }
  return value
}

function isSecretKey(key: string): boolean {
  return /token|secret|authorization|password|credential/i.test(key)
}
