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
  /** Original CODING `Response.Error.Code` (e.g. `ResourceNotFound`). */
  readonly upstreamCode?: string
  /** Upstream request id, kept on failures for support and retry correlation. */
  requestId?: string

  constructor(code: CodingErrorCode, message: string, retryAfter?: number, upstreamCode?: string) {
    super(message)
    this.name = 'CodingError'
    this.code = code
    if (retryAfter !== undefined) this.retryAfter = retryAfter
    if (upstreamCode !== undefined) this.upstreamCode = upstreamCode
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code]
  }
}

export function isCodingError(error: unknown): error is CodingError {
  return error instanceof CodingError
}

/** Map a non-2xx upstream response to one of the documented error codes. */
export function mapUpstreamStatus(status: number, body: string, requestId?: string): CodingError {
  const error =
    status === 401
      ? new CodingError('AUTH_EXPIRED', 'CODING 令牌已失效')
      : status === 403
        ? new CodingError('FORBIDDEN', '无项目权限')
        : status === 404
          ? new CodingError('NOT_FOUND', '资源不存在')
          : status === 429
            ? new CodingError('RATE_LIMITED', '请求过于频繁', 1)
            : new CodingError('UPSTREAM_ERROR', `CODING ${status}: ${truncate(body, 300)}`)
  if (requestId) error.requestId = requestId
  return error
}

/** Map the CODING envelope `Error` object (HTTP 200 + business error). */
export function mapEnvelopeError(error: unknown, requestId?: string): CodingError {
  const record = (error ?? {}) as Record<string, unknown>
  const code = String(record.Code ?? record.code ?? '')
  const message = String(record.Message ?? record.message ?? 'CODING 返回错误')
  const mapped =
    code === 'UnauthorizedOperation' || code === 'AuthFailure'
      ? new CodingError('AUTH_EXPIRED', message, undefined, code)
      : code === 'ResourceNotFound'
        ? new CodingError('NOT_FOUND', message, undefined, code)
        : code === 'RequestLimitExceeded' || code === 'LimitExceeded'
          ? new CodingError('RATE_LIMITED', message, 1, code)
          : code === 'InvalidParameter' || code === 'InvalidParameterValue' || code === 'MissingParameter'
            ? new CodingError('INVALID_ARGUMENT', message, undefined, code)
            : code === 'OperationDenied'
              ? new CodingError('FORBIDDEN', message, undefined, code)
              : new CodingError('UPSTREAM_ERROR', `${code || 'UPSTREAM'} ${message}`.trim(), undefined, code || undefined)
  if (requestId) mapped.requestId = requestId
  return mapped
}

export function toErrorPayload(error: unknown): { status: number; body: unknown } {
  if (isCodingError(error)) {
    return {
      status: error.httpStatus,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.upstreamCode ? { upstreamCode: error.upstreamCode } : {}),
          ...(error.requestId ? { requestId: error.requestId } : {}),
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
