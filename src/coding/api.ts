import type { CodingEnvelope } from './envelope.js'

/**
 * The single seam between the service layer and an upstream implementation.
 * Both `CodingClient` (live gateway) and `MockCodingClient` (document.yaml
 * fixtures) return the documented envelope, so switching implementations is a
 * config change only.
 */
export interface CodingApi {
  call<T>(
    action: string,
    body?: Record<string, unknown>,
    options?: { retry?: boolean },
  ): Promise<CodingEnvelope<T>>
}
