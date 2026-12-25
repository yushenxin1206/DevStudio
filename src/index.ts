import { normalizeConfig } from './config.js'
import { createFileSink, createLogger } from './logging.js'
import { profileHome, resolveLogDir } from './paths.js'
import { CodingService, registerWriteCacheInvalidation } from './service.js'
import { registerRoutes } from './routes.js'
import { detachUnusedScopeSessions, registerScopeContextOnAgentCreate, SessionRuntime } from './runs/launcher.js'
import { registerOpenApiApproval } from './tools/openapi-approval.js'
import { registerOpenApiAudit } from './tools/openapi-audit.js'
import { registerOpenApiTool } from './tools/openapi.js'
import { registerGitTool } from './tools/git.js'
import {
  BundledSkillCatalog,
  MANAGED_SKILL_PROVIDER,
  MANAGED_SKILL_RANK,
  MANAGED_SKILL_SOURCE,
  bundledSkillsRoot,
  managedSkillsRoot,
  registerSkillProvider,
} from './skills.js'

export const name = 'devstudio'

/**
 * Required services. `credentials` and `systemPrompt` are used opportunistically:
 * the plugin still loads when a deployment omits them.
 */
export const inject = ['tools', 'agents', 'webServer', 'skills']

export function apply(ctx: any, rawConfig: unknown): void {
  const config = normalizeConfig(rawConfig)
  // Warnings, errors, and key operations also land in `<DSH_HOME>/devstudio/logs`
  // so a user report can be diagnosed without the host console.
  const logger = createLogger(ctx.get('logger'), () => [], createFileSink({ dir: resolveLogDir(profileHome(ctx)) }))
  const service = new CodingService(ctx, config, logger)
  const runtime = new SessionRuntime()
  const skillState = { disabled: new Set(config.skills.disabled) }
  const skillOptions = {
    root: bundledSkillsRoot(),
    logger,
    isDisabled: () => skillState.disabled,
  }
  const managedOptions = {
    root: managedSkillsRoot(),
    logger,
    isDisabled: () => skillState.disabled,
    providerName: MANAGED_SKILL_PROVIDER,
    source: MANAGED_SKILL_SOURCE,
    rank: MANAGED_SKILL_RANK,
  }
  const bundledSkills = registerSkillProvider(ctx, skillOptions)
  const managedSkills = registerSkillProvider(ctx, managedOptions)
  const invalidateSkills = () => {
    bundledSkills?.invalidate()
    managedSkills?.invalidate()
  }
  const skillCatalog = new BundledSkillCatalog(skillOptions, {
    root: managedOptions.root,
    invalidate: invalidateSkills,
  })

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
        const next = normalizeConfig(rawConfig)
        service.reconfigure(next)
        // Routes close over the normalized config object. Replace its fields so
        // a live settings edit (instruction templates, team, ...) is visible to
        // the HTTP layer without remounting the plugin.
        Object.assign(config, next)
        const disabled = new Set(next.skills.disabled)
        if (!sameNames(disabled, skillState.disabled)) {
          skillState.disabled = disabled
          invalidateSkills()
        }
      } catch (error) {
        logger.warn('config reconfigure failed', { error: String((error as Error)?.message ?? error) })
      }
    })
  }

  registerRoutes(ctx, service, runtime, config, logger, skillCatalog)
  registerOpenApiTool(ctx, service)
  registerGitTool(ctx, service, config)
  registerOpenApiApproval(ctx, service)
  registerOpenApiAudit(ctx)
  registerWriteCacheInvalidation(ctx, service)
  registerScopeContextOnAgentCreate(ctx, service, logger)
  // Conversations opened before membership became deferred still sit in their
  // Workspace as blank members, which the host reuses for "New Session". Undo
  // that join for every unused scope conversation; the first turn rejoins.
  detachUnusedScopeSessions(ctx, service, logger)

  logger.info(`plugin loaded v${config.version} (gateway=${redactGateway(config.coding.gateway)})`)
}

function redactGateway(gateway: string): string {
  return gateway.replace('{team}', '<team>')
}

function sameNames(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false
  for (const name of left) {
    if (!right.has(name)) return false
  }
  return true
}

// Testable seams (also handy for other plugins that want the same adapters).
export {
  ACTION_WHITELIST_WILDCARD,
  DEFAULT_ACTION_WHITELIST,
  isActionWhitelisted,
  normalizeActionWhitelist,
} from './actions.js'
export {
  DEFAULT_CACHE,
  DEFAULT_CODING,
  DEFAULT_CONFIG,
  DEFAULT_GATEWAY,
  DEFAULT_GIT_HOST,
  DEFAULT_WEB_URL,
  DEFAULT_INSTRUCTION_TEMPLATES,
  defaultFieldValue,
  defaultInstructionTemplates,
  normalizeInstructionTemplates,
  templatesForIssueType,
} from './defaults.js'
export { Config, normalizeConfig, resolveGateway } from './config.js'
export { createFileSink, createLogger, redact } from './logging.js'
export { resolveLogDir } from './paths.js'
export { formatSettingsFailure, writeSettingsWithRetry } from './settings-write.js'
export { buildConditions, encodeCredential, parseCredentialValue, CodingService } from './service.js'
export { GitRunner, redactGitOutput } from './git/runner.js'
export { resolveGitRoots } from './tools/git.js'
export {
  BUNDLED_SKILL_RANK,
  BundledSkillCatalog,
  MANAGED_SKILL_RANK,
  SkillOperationError,
  createBundledSkillProvider,
  managedSkillsRoot,
  parseSkillDocument,
  parseSkillDocumentDetailed,
  readBundledSkills,
} from './skills.js'
export { MockCodingClient, mockAttachmentContent } from './coding/mock.js'
export { CodingClient } from './coding/client.js'
export {
  normalizeImageReference,
  isPresignedImageUrl,
  isCodingImageHost,
  getSignedUrlExpiry,
  isSignedUrlExpired,
  decodeHtmlEntities,
} from './coding/image-url.js'
export {
  resolveCodingImageTarget,
  imageRequestHeaders,
  classifyImageFailure,
  classifyImageResponse,
  isAllowedCodingImageHost,
  codingBaseUrl,
  parseUpstreamBody,
  isWebAppImageRoute,
  isProjectFilePreviewUrl,
} from './coding/images.js'
export {
  getBinding,
  getBindingBySession,
  getIterationBinding,
  getScopeBinding,
  putBinding,
  putIterationBinding,
  putScopeBinding,
} from './runs/bindings.js'
export { FileKV } from './kv.js'
export {
  adoptSession,
  applyIssueTitle,
  applyIterationTitle,
  detachUnusedScopeSessions,
  ensureIssueSession,
  ensureIterationSession,
  issueSessionTitle,
  iterationSessionTitle,
  makeContextMessage,
  registerScopeContextOnAgentCreate,
  registerIssuePrompt,
  registerIterationPrompt,
  renderIssueContext,
  renderIterationContext,
  SessionRuntime,
} from './runs/launcher.js'
export { normalizeComments, normalizeCurrentUser, normalizeIssueDetail, normalizeIssues, normalizeIssueStatuses, normalizeIterations, normalizeProjectMembers, normalizeProjects, normalizeRelations } from './coding/normalize.js'
export {
  assigneeOptionsFrom,
  formatIterationLabel,
  pickDefaultIteration,
  resolveIterationSelection,
} from './client/presentation.js'
export { readEnvelope, readResponse, envelope } from './coding/envelope.js'
export { stringifyResult } from './coding/result.js'
export { codingIssueUrl } from './coding/web-url.js'
export { TtlCache } from './coding/cache.js'
export { CodingError, mapEnvelopeError, mapUpstreamStatus, toErrorPayload } from './coding/errors.js'
export { dispatch, registerRoutes } from './routes.js'
