import { normalizeConfig } from './config.js'
import { createLogger } from './logging.js'
import { CodingService, registerWriteCacheInvalidation } from './service.js'
import { registerRoutes } from './routes.js'
import { SessionRuntime } from './runs/launcher.js'
import { registerOpenApiApproval } from './tools/openapi-approval.js'
import { registerOpenApiAudit } from './tools/openapi-audit.js'
import { registerOpenApiTool } from './tools/openapi.js'
import { registerSystemPrompt } from './skills.js'

export const name = 'devstudio'

/**
 * Required services. `credentials`, `connection` and `systemPrompt` are used
 * opportunistically: the plugin still loads when a deployment omits them.
 */
export const inject = ['tools', 'agents', 'webServer']

export function apply(ctx: any, rawConfig: unknown): void {
  const config = normalizeConfig(rawConfig)
  const logger = createLogger(ctx.get('logger'))
  const service = new CodingService(ctx, config, logger)
  const runtime = new SessionRuntime()

  ctx.effect(() => () => {
    service.dispose()
    void runtime.dispose()
  })

  // Volatile settings edits update the live references without remounting the
  // plugin. Rebuild the data-source connection so a saved mode/gateway/team
  // change never leaves the old client silently serving data.
  if (typeof ctx.on === 'function') {
    ctx.on('loader/volatile-update', () => {
      try {
        service.reconfigure(normalizeConfig(rawConfig))
      } catch (error) {
        logger.warn('config reconfigure failed', { error: String((error as Error)?.message ?? error) })
      }
    })
  }

  registerRoutes(ctx, service, runtime, config, logger)
  registerOpenApiTool(ctx, service)
  registerOpenApiApproval(ctx, service)
  registerOpenApiAudit(ctx)
  registerWriteCacheInvalidation(ctx, service)
  registerSystemPrompt(ctx)

  logger.info(`plugin loaded v${config.version} (gateway=${redactGateway(config.coding.gateway)})`)
}

function redactGateway(gateway: string): string {
  return gateway.replace('{team}', '<team>')
}

// Testable seams (also handy for other plugins that want the same adapters).
export { DEFAULT_ACTION_WHITELIST, normalizeActionWhitelist } from './actions.js'
export { Config, normalizeConfig, resolveGateway } from './config.js'
export { MockCodingClient, mockAttachmentContent } from './coding/mock.js'
export { CodingClient } from './coding/client.js'
export { getBinding, getBindingBySession, putBinding } from './runs/bindings.js'
export { FileKV } from './kv.js'
export { ensureIssueSession, renderIssueContext, resolveWorkspaceRoot, SessionRuntime } from './runs/launcher.js'
export { normalizeComments, normalizeCurrentUser, normalizeIssueDetail, normalizeIssues, normalizeIssueStatuses, normalizeIterations, normalizeProjects, normalizeRelations } from './coding/normalize.js'
export { formatIterationLabel } from './client/presentation.js'
export { readEnvelope, readResponse, envelope } from './coding/envelope.js'
export { stringifyResult } from './coding/result.js'
export { TtlCache } from './coding/cache.js'
export { CodingError, mapEnvelopeError, mapUpstreamStatus, toErrorPayload } from './coding/errors.js'
export { dispatch } from './routes.js'
