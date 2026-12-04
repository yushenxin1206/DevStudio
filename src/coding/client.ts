import { CodingError, mapEnvelopeError, mapUpstreamStatus } from './errors.js'

export interface CodingClientOptions {
  gateway: string
  authMode: 'token' | 'oauth'
  resolveToken: () => Promise<string | undefined>
  timeoutMs: number
  fetchImpl?: typeof fetch
}

/**
 * CODING OpenAPI adapter. The gateway accepts a POST to the base URL with the
 * action name in the JSON body; a few historical endpoints are also exposed as
 * `/open-api/<Action>`, so a 404/405 falls back to that path once.
 */
export class CodingClient {
  private readonly fetchImpl: typeof fetch

  constructor(private readonly options: CodingClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
    const token = await this.options.resolveToken()
    if (!token) throw new CodingError('AUTH_REQUIRED', '未配置 CODING 令牌')

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: this.options.authMode === 'oauth' ? `Bearer ${token}` : `token ${token}`,
    }
    const payload = JSON.stringify({ Action: action, ...body })
    const urls = candidateUrls(this.options.gateway, action)

    let lastError: unknown
    for (let attempt = 0; attempt < 3; attempt += 1) {
      for (const url of urls) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), this.options.timeoutMs)
        try {
          const response = await this.fetchImpl(url, {
            method: 'POST',
            headers,
            body: payload,
            signal: controller.signal,
          })
          clearTimeout(timer)

          if (response.status === 404 || response.status === 405) {
            lastError = mapUpstreamStatus(response.status, await safeText(response))
            continue
          }
          if (response.status === 401) {
            const text = await safeText(response)
            throw new CodingError('AUTH_EXPIRED', `CODING 令牌已失效${text ? '' : ''}`)
          }
          if (response.status === 403) throw new CodingError('FORBIDDEN', '无项目权限')
          if (response.status === 429) {
            const retryAfter = Number(response.headers.get('retry-after') ?? 1)
            lastError = new CodingError('RATE_LIMITED', '请求过于频繁', retryAfter)
            await sleep(Math.max(1, retryAfter) * 1000)
            break
          }
          if (response.status >= 500) {
            lastError = new CodingError('UPSTREAM_ERROR', `CODING ${response.status}`)
            await sleep(300 * 3 ** attempt)
            break
          }
          if (!response.ok) throw mapUpstreamStatus(response.status, await safeText(response))

          const json = (await response.json()) as Record<string, unknown>
          const envelope = (json.Response ?? json) as Record<string, unknown>
          if (envelope.Error) throw mapEnvelopeError(envelope.Error)
          if (json.Error) throw mapEnvelopeError(json.Error)
          return envelope as T
        } catch (error) {
          clearTimeout(timer)
          if (error instanceof CodingError) {
            if (error.code === 'RATE_LIMITED' || error.code === 'UPSTREAM_ERROR') {
              lastError = error
              break
            }
            throw error
          }
          lastError = new CodingError('NETWORK_OFFLINE', String((error as Error)?.message ?? error))
          break
        }
      }
      if (attempt < 2) await sleep(300 * 3 ** attempt)
    }
    throw lastError ?? new CodingError('UPSTREAM_ERROR', '未知错误')
  }
}

function candidateUrls(gateway: string, action: string): string[] {
  const base = gateway.replace(/\/$/, '')
  const urls = [base]
  if (/\/open-api$/.test(base)) {
    urls.push(`${base}/${action}`)
    urls.push(`${base}?action=${encodeURIComponent(action)}`)
  }
  return urls
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}
