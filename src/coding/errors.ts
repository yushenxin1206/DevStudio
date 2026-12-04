export type CodingErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_OFFLINE'
  | 'DSH_UNAVAILABLE'
  | 'RUN_CONFLICT'
  | 'INVALID_ARGUMENT'

const HTTP_STATUS: Record<CodingErrorCode, number> = {
  AUTH_REQUIRED: 401,
  AUTH_EXPIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  NETWORK_OFFLINE: 503,
  DSH_UNAVAILABLE: 503,
  RUN_CONFLICT: 409,
  INVALID_ARGUMENT: 400,
}

export class CodingError extends Error {
  readonly code: CodingErrorCode
  readonly retryAfter?: number

  constructor(code: CodingErrorCode, message: string, retryAfter?: number) {
    super(message)
    this.name = 'CodingError'
    this.code = code
    if (retryAfter !== undefined) this.retryAfter = retryAfter
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code]
  }
}

export function isCodingError(error: unknown): error is CodingError {
  return error instanceof CodingError
}

/** Map a non-2xx upstream response to one of the documented error codes. */
export function mapUpstreamStatus(status: number, body: string): CodingError {
  if (status === 401) return new CodingError('AUTH_EXPIRED', 'CODING 令牌已失效')
  if (status === 403) return new CodingError('FORBIDDEN', '无项目权限')
  if (status === 404) return new CodingError('NOT_FOUND', '资源不存在')
  if (status === 429) return new CodingError('RATE_LIMITED', '请求过于频繁', 1)
  return new CodingError('UPSTREAM_ERROR', `CODING ${status}: ${truncate(body, 300)}`)
}

/** Map the CODING envelope `Error` object (HTTP 200 + business error). */
export function mapEnvelopeError(error: unknown): CodingError {
  const record = (error ?? {}) as Record<string, unknown>
  const code = String(record.Code ?? record.code ?? '')
  const message = String(record.Message ?? record.message ?? 'CODING 返回错误')
  if (code === 'UnauthorizedOperation' || code === 'AuthFailure') {
    return new CodingError('AUTH_EXPIRED', message)
  }
  if (code === 'ResourceNotFound') return new CodingError('NOT_FOUND', message)
  if (code === 'RequestLimitExceeded' || code === 'LimitExceeded') {
    return new CodingError('RATE_LIMITED', message, 1)
  }
  return new CodingError('UPSTREAM_ERROR', `${code || 'UPSTREAM'} ${message}`.trim())
}

export function toErrorPayload(error: unknown): { status: number; body: unknown } {
  if (isCodingError(error)) {
    return {
      status: error.httpStatus,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.retryAfter !== undefined ? { retryAfter: error.retryAfter } : {}),
        },
      },
    }
  }
  return {
    status: 500,
    body: { error: { code: 'UPSTREAM_ERROR', message: String((error as Error)?.message ?? error) } },
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}
