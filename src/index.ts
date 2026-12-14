import { normalizeConfig } from './config.js'
import { createLogger } from './logging.js'
import { CodingService, registerWriteCacheInvalidation } from './service.js'
import { registerRoutes } from './routes.js'
import { registerIssueContextOnAgentCreate, SessionRuntime } from './runs/launcher.js'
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
  instrumentSkillRegistry,
  managedSkillsRoot,
  registerSkillProvider,
  registerSystemPrompt,
} from './skills.js'
import type { AgentSkillObservation, SkillProviderRuntime, SkillRegistrationView, SkillRuntimeIdentity } from './skills.js'
import type { SkillRegistryLike } from './types.js'

export const name = 'devstudio'

/**
 * Required services. `credentials`, `connection` and `systemPrompt` are used
 * opportunistically: the plugin still loads when a deployment omits them.
 */
export const inject = ['tools', 'agents', 'webServer', 'skills']

export function apply(ctx: any, rawConfig: unknown): void {
  const config = normalizeConfig(rawConfig)
  const logger = createLogger(ctx.get('logger'))
  const service = new CodingService(ctx, config, logger)
  const runtime = new SessionRuntime()
  const skillState = { disabled: new Set(config.skills.disabled) }
  const skillOptions = {
    root: bundledSkillsRoot(),
    logger,
    isDisabled: () => skillState.disabled,
  }
  const skillRuntime: SkillProviderRuntime = {}
  const managedOptions = {
    root: managedSkillsRoot(),
    logger,
    isDisabled: () => skillState.disabled,
    providerName: MANAGED_SKILL_PROVIDER,
    source: MANAGED_SKILL_SOURCE,
    rank: MANAGED_SKILL_RANK,
    onList: (runtime: SkillProviderRuntime) => {
      Object.assign(skillRuntime, runtime)
    },
  }
  const bundledSkills = registerSkillProvider(ctx, skillOptions)
  const managedSkills = registerSkillProvider(ctx, managedOptions)
  const invalidateSkills = () => {
    bundledSkills?.invalidate()
    managedSkills?.invalidate()
  }
  const registration: SkillRegistrationView = {
    provider: managedSkills !== undefined,
    ...(managedSkills === undefined
      ? { providerError: 'skills 服务不可用或 provider 注册失败，模型目录不会包含托管 skill' }
      : {}),
    runtime: skillRuntime,
  }
  const hostIdentity = createHostIdentity(ctx)
  const skillRegistry = (): SkillRegistryLike | undefined => (ctx as { skills?: SkillRegistryLike }).skills
    ?? (ctx.get('skills') as SkillRegistryLike | undefined)
  const agentObservation: { last?: AgentSkillObservation } = {}
  instrumentSkillRegistry(
    skillRegistry(),
    ctx.tools,
    (observation) => { agentObservation.last = observation },
    logger,
  )
  const skillCatalog = new BundledSkillCatalog(
    skillOptions,
    skillRegistry,
    {
      root: managedOptions.root,
      invalidate: invalidateSkills,
      registration: () => registration,
    },
    hostIdentity,
    () => agentObservation.last,
  )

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
  registerSystemPrompt(ctx)
  registerIssueContextOnAgentCreate(ctx, service, logger)

  logger.info(`plugin loaded v${config.version} (gateway=${redactGateway(config.coding.gateway)})`)
}

/**
 * Describe the process serving the config page. The plugin cannot read the
 * agent's pid, so the page compares this identity with the process that owns
 * the session.
 */
function createHostIdentity(ctx: { get(name: string): unknown }): () => SkillRuntimeIdentity {
  const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString()
  return () => {
    let profileContext: Record<string, unknown> | undefined
    try {
      profileContext = ctx.get('profileContext') as Record<string, unknown> | undefined
    } catch {
      profileContext = undefined
    }
    let webOrigin: string | null = null
    let webServer = false
    try {
      const server = ctx.get('webServer') as { getOrigin?: () => string } | undefined
      if (typeof server?.getOrigin === 'function') {
        webOrigin = server.getOrigin()
        webServer = true
      }
    } catch {
      webOrigin = null
    }
    const contextHome = typeof profileContext?.home === 'string' ? profileContext.home : null
    const envHome = process.env.DSH_HOME?.trim() || null
    return {
      processId: process.pid,
      nodeVersion: process.version,
      startedAt,
      dshHome: contextHome ?? envHome,
      profile: typeof profileContext?.name === 'string' ? profileContext.name : null,
      profileDir: typeof profileContext?.dir === 'string' ? profileContext.dir : null,
      webOrigin,
      sources: {
        profileContext: profileContext !== undefined,
        dshHomeEnv: envHome !== null,
        webServer,
      },
    }
  }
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
export { DEFAULT_ACTION_WHITELIST, normalizeActionWhitelist } from './actions.js'
export {
  DEFAULT_CACHE,
  DEFAULT_CODING,
  DEFAULT_CONFIG,
  DEFAULT_GATEWAY,
  DEFAULT_GIT_HOST,
  defaultFieldValue,
} from './defaults.js'
export { Config, normalizeConfig, resolveGateway } from './config.js'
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
  instrumentSkillRegistry,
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
export { getBinding, getBindingBySession, putBinding } from './runs/bindings.js'
export { FileKV } from './kv.js'
export {
  ensureIssueSession,
  makeContextMessage,
  registerIssueContextOnAgentCreate,
  registerIssuePrompt,
  renderIssueContext,
  resolveWorkspaceRoot,
  SessionRuntime,
} from './runs/launcher.js'
export { normalizeComments, normalizeCurrentUser, normalizeIssueDetail, normalizeIssues, normalizeIssueStatuses, normalizeIterations, normalizeProjects, normalizeRelations } from './coding/normalize.js'
export { assigneeOptionsFrom, formatIterationLabel } from './client/presentation.js'
export { readEnvelope, readResponse, envelope } from './coding/envelope.js'
export { stringifyResult } from './coding/result.js'
export { TtlCache } from './coding/cache.js'
export { CodingError, mapEnvelopeError, mapUpstreamStatus, toErrorPayload } from './coding/errors.js'
export { dispatch } from './routes.js'
