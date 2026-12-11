import z from '@deepseek-ai/schemastery'
import { DEFAULT_ACTION_WHITELIST, normalizeActionWhitelist } from './actions.js'

export type AuthMode = 'token' | 'oauth'
export type CodingMode = 'mock' | 'real'

export interface CodingConfig {
  /**
   * The only data-source switch: `mock` serves document.yaml-shaped fixtures;
   * `real` calls the CODING gateway with `tokenRef`. Agent execution is always
   * real and never falls back to a demo runner.
   */
  mode: CodingMode
  gateway: string
  team: string
  authMode: AuthMode
  tokenRef: string
  pageSize: number
  maxPages: number
  timeoutMs: number
  /** CODING Actions the generic tool may call; everything else is rejected. */
  actionWhitelist: string[]
  /** Maximum characters in the generic tool's returned JSON string. */
  maxResultChars: number
  /** Only this git host may be cloned/fetched by the read-only git tool. */
  gitHost: string
  /** Local directory (absolute, or relative to workspace.root) holding clones. */
  gitRoot: string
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

export interface SkillConfig {
  /** Names of bundled skills the user switched off in the plugin config page. */
  disabled: string[]
}

export interface Config {
  version: string
  coding: CodingConfig
  cache: CacheConfig
  workspace: WorkspaceConfig
  skills: SkillConfig
}

/**
 * Host-facing schema. Only fields marked volatile appear in the plugin
 * settings form; ordinary fields stay editable only through the profile patch.
 */
export const Config = z.object({
  version: z.string().default('0.1.4'),
  coding: z.object({
    mode: z.union(['mock', 'real'] as const).default('mock').volatile(),
    gateway: z.string().min(1).default('http://tpl.coding.udp.cntaiping.com/open-api').volatile(),
    team: z.string().default('').volatile(),
    authMode: z.union(['token', 'oauth'] as const).default('token').volatile(),
    tokenRef: z.string().min(1).default('CODING_ACCESS_TOKEN').volatile(),
    pageSize: z.number().step(1).min(1).max(200).default(50).volatile(),
    maxPages: z.number().step(1).min(1).max(100).default(10).volatile(),
    timeoutMs: z.number().step(1).min(1000).max(120_000).default(15_000).volatile(),
    actionWhitelist: z.array(z.string()).default([...DEFAULT_ACTION_WHITELIST]).volatile(),
    maxResultChars: z.number().step(1).min(1_000).max(10_000_000).default(100_000).volatile(),
    gitHost: z.string().default('e.coding.udp.cntaiping.com').volatile(),
    gitRoot: z.string().default('.devstudio/git').volatile(),
  }).default({}),
  cache: z.object({
    projectsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(600_000).volatile(),
    iterationsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(300_000).volatile(),
    issuesTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(120_000).volatile(),
    detailTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(60_000).volatile(),
    relationsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(300_000).volatile(),
  }).default({}),
  workspace: z.object({
    root: z.string().default('.'),
    projectMap: z.dict(z.string()).default({}),
  }).default({}),
  skills: z.object({
    disabled: z.array(z.string()).default([]).volatile(),
  }).default({}),
})

export function normalizeConfig(raw: unknown): Config {
  const input = (raw ?? {}) as Record<string, any>
  const coding = (input.coding ?? {}) as Record<string, any>
  const cache = (input.cache ?? {}) as Record<string, any>
  const workspace = (input.workspace ?? {}) as Record<string, any>
  const skills = (input.skills ?? {}) as Record<string, any>

  return {
    version: stringOr(input.version, '0.1.4'),
    coding: {
      mode: readValue(coding.mode) === 'real' ? 'real' : 'mock',
      gateway: stringOr(coding.gateway, 'http://tpl.coding.udp.cntaiping.com/open-api'),
      team: stringOr(coding.team, ''),
      authMode: readValue(coding.authMode) === 'oauth' ? 'oauth' : 'token',
      tokenRef: stringOr(coding.tokenRef, 'CODING_ACCESS_TOKEN'),
      pageSize: intOr(coding.pageSize, 50),
      maxPages: intOr(coding.maxPages, 10),
      timeoutMs: intOr(coding.timeoutMs, 15_000),
      actionWhitelist: normalizeActionWhitelist(readValue(coding.actionWhitelist)),
      maxResultChars: intOr(coding.maxResultChars, 100_000),
      gitHost: stringOr(coding.gitHost, 'e.coding.udp.cntaiping.com'),
      gitRoot: stringOr(coding.gitRoot, '.devstudio/git'),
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
    skills: {
      disabled: normalizeSkillNames(readValue(skills.disabled)),
    },
  }
}

/** Resolve the team placeholder so a config copied from docs stays usable. */
export function resolveGateway(config: Config): string {
  return config.coding.gateway.replace('{team}', config.coding.team).replace(/\/$/, '')
}

/** Volatile fields arrive as `{ get() }` references from the Cordis loader. */
function readValue(value: unknown): unknown {
  if (value && typeof value === 'object' && typeof (value as { get?: unknown }).get === 'function') {
    return (value as { get(): unknown }).get()
  }
  return value
}

function stringOr(value: unknown, fallback: string): string {
  const resolved = readValue(value)
  return typeof resolved === 'string' ? resolved : fallback
}

function intOr(value: unknown, fallback: number): number {
  const resolved = readValue(value)
  return typeof resolved === 'number' && Number.isFinite(resolved) ? Math.trunc(resolved) : fallback
}

function isRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeSkillNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const names: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}
