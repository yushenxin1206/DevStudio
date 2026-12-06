import type { RunStage } from './domain.js'

export type AuthMode = 'token' | 'oauth'
export type CodingMode = 'mock' | 'real'
export type AgentMode = 'auto' | 'mock' | 'real'

export interface CodingConfig {
  /**
   * `mock` serves deterministic fixtures so the workbench is fully usable
   * without a token. Switch to `real` only after `coding.tokenRef` is set.
   */
  mode: CodingMode
  gateway: string
  team: string
  authMode: AuthMode
  tokenRef: string
  pageSize: number
  maxPages: number
  timeoutMs: number
}

export interface CacheConfig {
  projectsTtlMs: number
  iterationsTtlMs: number
  issuesTtlMs: number
  detailTtlMs: number
  relationsTtlMs: number
}

export interface WorkspaceConfig {
  root: string
  projectMap: Record<string, string>
}

export interface AgentConfig {
  /**
   * `auto` uses the mock stage runner when CODING itself is mocked, and falls
   * back to it if a real agent cannot be created.
   */
  mode: AgentMode
  readOnly: boolean
  stageOrder: RunStage[]
  maxFileBytes: number
}

export interface Config {
  version: string
  coding: CodingConfig
  cache: CacheConfig
  workspace: WorkspaceConfig
  agent: AgentConfig
}

export const DEFAULT_STAGE_ORDER: RunStage[] = ['analyze', 'testcases', 'design', 'verify']

export function normalizeConfig(raw: unknown): Config {
  const input = (raw ?? {}) as Record<string, any>
  const coding = (input.coding ?? {}) as Record<string, any>
  const cache = (input.cache ?? {}) as Record<string, any>
  const workspace = (input.workspace ?? {}) as Record<string, any>
  const agent = (input.agent ?? {}) as Record<string, any>

  return {
    version: typeof input.version === 'string' ? input.version : '0.1.0',
    coding: {
      mode: coding.mode === 'real' ? 'real' : 'mock',
      gateway: stringOr(coding.gateway, 'https://{team}.coding.net/open-api'),
      team: stringOr(coding.team, ''),
      authMode: coding.authMode === 'oauth' ? 'oauth' : 'token',
      tokenRef: stringOr(coding.tokenRef, 'CODING_ACCESS_TOKEN'),
      pageSize: intOr(coding.pageSize, 50),
      maxPages: intOr(coding.maxPages, 10),
      timeoutMs: intOr(coding.timeoutMs, 15000),
    },
    cache: {
      projectsTtlMs: intOr(cache.projectsTtlMs, 600_000),
      iterationsTtlMs: intOr(cache.iterationsTtlMs, 300_000),
      issuesTtlMs: intOr(cache.issuesTtlMs, 120_000),
      detailTtlMs: intOr(cache.detailTtlMs, 60_000),
      relationsTtlMs: intOr(cache.relationsTtlMs, 300_000),
    },
    workspace: {
      root: stringOr(workspace.root, '.'),
      projectMap: isRecord(workspace.projectMap) ? workspace.projectMap : {},
    },
    agent: {
      mode: agent.mode === 'mock' || agent.mode === 'real' ? agent.mode : 'auto',
      readOnly: agent.readOnly !== false,
      stageOrder: Array.isArray(agent.stageOrder)
        ? agent.stageOrder.filter((stage: unknown): stage is RunStage => DEFAULT_STAGE_ORDER.includes(stage as RunStage))
        : [...DEFAULT_STAGE_ORDER],
      maxFileBytes: intOr(agent.maxFileBytes, 1_048_576),
    },
  }
}

/** Resolve the team placeholder so a config copied from docs stays usable. */
export function resolveGateway(config: Config): string {
  return config.coding.gateway.replace('{team}', config.coding.team).replace(/\/$/, '')
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function intOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
}

function isRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
