import type { OpenApiWriteEvent } from '../service.js'
import type { Context } from '../types.js'

/**
 * Audit writes that execute without a human approval. The approval request is
 * the only signal that a confirmation happened, so remember call ids and log
 * only when the corresponding write event arrives without one.
 */
export function registerOpenApiAudit(ctx: Context): void {
  const logger = ctx.get<{ info(...args: unknown[]): void }>('logger')
  const confirmed = new Map<string, number>()

  ctx.on?.('approval/request', async (request: any, next: () => Promise<any>) => {
    const callId = request?.callId
    if (typeof callId === 'string') {
      const now = Date.now()
      for (const [key, at] of confirmed) {
        if (now - at > 600_000) confirmed.delete(key)
      }
      confirmed.set(callId, now)
    }
    return next()
  })

  ctx.on?.('devstudio/openapi-write', (event: OpenApiWriteEvent) => {
    if (event.callId && confirmed.has(event.callId)) {
      confirmed.delete(event.callId)
      return
    }
    logger?.info(
      `DevStudio write allowed without confirmation: action=${event.action} at=${new Date().toISOString()}`,
    )
  })
}
