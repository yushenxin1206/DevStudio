/**
 * The single seam between the service layer and an upstream implementation.
 * `CodingClient` talks to the real gateway; `MockCodingClient` serves the
 * deterministic demo fixtures. Switching is a config change only.
 */
export interface CodingApi {
  call<T>(action: string, body?: Record<string, unknown>): Promise<T>
}
