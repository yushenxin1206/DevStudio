import { CodingError, mapEnvelopeError } from './errors.js'

/** Documented CODING envelope: every action returns `Response` plus `RequestId`. */
export interface CodingEnvelope<T> {
  Response: T
  RequestId?: string
}

export interface CodingErrorBody {
  Code?: string
  Message?: string
}

/**
 * Unwrap one CODING response and translate `Response.Error` into the internal
 * error model. Mock and live clients both return this envelope, so every
 * business caller exercises the same contract.
 */
export function readEnvelope<T>(payload: CodingEnvelope<T> | T): { data: T; requestId?: string } {
  const record = asRecord(payload)
  const response = asRecord(record.Response ?? payload)
  const error = response.Error ?? record.Error
  const requestId = typeof record.RequestId === 'string' ? record.RequestId : undefined
  if (error) throw mapEnvelopeError(error, requestId)
  return {
    data: response as T,
    ...(requestId ? { requestId } : {}),
  }
}

export function readResponse<T>(payload: CodingEnvelope<T> | T): T {
  return readEnvelope(payload).data
}

/** Build the exact envelope shape used by the gateway and the mock fixtures. */
export function envelope<T>(response: T, requestId: string): CodingEnvelope<T> {
  return { Response: response, RequestId: requestId }
}

/** Documented business error body (`Response.Error`). */
export function errorEnvelope(code: string, message: string, requestId: string): CodingEnvelope<never> {
  return {
    Response: { Error: { Code: code, Message: message } } as never,
    RequestId: requestId,
  }
}

export function mockError(code: string, message: string): CodingError {
  const mapped = mapEnvelopeError({ Code: code, Message: message })
  return mapped
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {}
}
