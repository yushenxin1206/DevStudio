import { normalizeConfig } from './config.js'
import { createLogger } from './logging.js'
import { CodingService } from './service.js'
import { registerRoutes } from './routes.js'
import { SessionRuntime } from './runs/launcher.js'
import { registerBrowseTools } from './tools/browse.js'
import { registerArtifactTool } from './tools/artifact.js'
import { registerCommands } from './commands.js'
import { registerSkills, registerSystemPrompt } from './skills.js'

export const name = 'devstudio'

/**
 * Required services. `credentials`, `connection` and `systemPrompt` are used
 * opportunistically: the plugin still loads when a deployment omits them.
 */
export const inject = ['tools', 'agents', 'commands', 'skills', 'webServer']

export function apply(ctx: any, rawConfig: unknown): void {
  const config = normalizeConfig(rawConfig)
  const logger = createLogger(ctx.get('logger'))
  const service = new CodingService(ctx, config, logger)
  const runtime = new SessionRuntime(ctx, logger)

  ctx.effect(() => () => {
    service.dispose()
    void runtime.dispose()
  })

  registerRoutes(ctx, service, runtime, config, logger)
  registerBrowseTools(ctx, service)
  registerArtifactTool(ctx, service, config)
  registerCommands(ctx, service, config, logger)
  registerSkills(ctx, logger)
  registerSystemPrompt(ctx)

  logger.info(`plugin loaded v${config.version} (gateway=${redactGateway(config.coding.gateway)})`)
}

function redactGateway(gateway: string): string {
  return gateway.replace('{team}', '<team>')
}

// Testable seams (also handy for other plugins that want the same adapters).
export { normalizeConfig } from './config.js'
export { MockCodingClient, mockAttachmentContent } from './coding/mock.js'
export { applyMockStageAction, renderMockArtifact, useMockAgent } from './runs/mock-agent.js'
export { readArtifact, readManifest, saveArtifact } from './runs/artifacts.js'
export { getBindingBySession, putBinding } from './runs/bindings.js'
export { normalizeComments, normalizeIssueDetail, normalizeIssues, normalizeIterations, normalizeProjects, normalizeRelations } from './coding/normalize.js'
export { TtlCache } from './coding/cache.js'
export { CodingError, mapEnvelopeError, mapUpstreamStatus, toErrorPayload } from './coding/errors.js'
export { escapeUntrusted, renderContextPack } from './runs/context-pack.js'
export { dispatch } from './routes.js'
