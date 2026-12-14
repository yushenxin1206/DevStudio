import z from '@deepseek-ai/schemastery'
import { normalizeActionWhitelist } from './actions.js'
import {
  DEFAULT_CACHE,
  DEFAULT_CODING,
  defaultInstructionTemplates,
  normalizeInstructionTemplates,
  type InstructionTemplateMap,
} from './defaults.js'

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
  /** Composer instruction templates, keyed by issue type. */
  templates: InstructionTemplateMap
}

/**
 * Host-facing schema. Only fields marked volatile appear in the plugin
 * settings form; ordinary fields stay editable only through the profile patch.
 */
export const Config = z.object({
  version: z.string().default('0.1.6'),
  coding: z.object({
    mode: z.union(['mock', 'real'] as const).default(DEFAULT_CODING.mode).volatile(),
    gateway: z.string().min(1).default(DEFAULT_CODING.gateway).volatile(),
    team: z.string().default(DEFAULT_CODING.team).volatile(),
    authMode: z.union(['token', 'oauth'] as const).default(DEFAULT_CODING.authMode).volatile(),
    tokenRef: z.string().min(1).default(DEFAULT_CODING.tokenRef).volatile(),
    pageSize: z.number().step(1).min(1).max(200).default(DEFAULT_CODING.pageSize).volatile(),
    maxPages: z.number().step(1).min(1).max(100).default(DEFAULT_CODING.maxPages).volatile(),
    timeoutMs: z.number().step(1).min(1000).max(120_000).default(DEFAULT_CODING.timeoutMs).volatile(),
    actionWhitelist: z.array(z.string()).default([...DEFAULT_CODING.actionWhitelist]).volatile(),
    maxResultChars: z.number().step(1).min(1_000).max(10_000_000).default(DEFAULT_CODING.maxResultChars).volatile(),
    gitHost: z.string().default(DEFAULT_CODING.gitHost).volatile(),
    gitRoot: z.string().default(DEFAULT_CODING.gitRoot).volatile(),
  }).default({}),
  cache: z.object({
    projectsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(DEFAULT_CACHE.projectsTtlMs).volatile(),
    iterationsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(DEFAULT_CACHE.iterationsTtlMs).volatile(),
    issuesTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(DEFAULT_CACHE.issuesTtlMs).volatile(),
    detailTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(DEFAULT_CACHE.detailTtlMs).volatile(),
    relationsTtlMs: z.number().step(1).min(1_000).max(604_800_000).default(DEFAULT_CACHE.relationsTtlMs).volatile(),
  }).default({}),
  workspace: z.object({
    root: z.string().default('.'),
    projectMap: z.dict(z.string()).default({}),
  }).default({}),
  skills: z.object({
    disabled: z.array(z.string()).default([]).volatile(),
  }).default({}),
  templates: z
    .dict(z.array(z.object({
      label: z.string().default(''),
      text: z.string().default(''),
    })))
    .default(defaultInstructionTemplates())
    .volatile(),
})

export function normalizeConfig(raw: unknown): Config {
  const input = (raw ?? {}) as Record<string, any>
  const coding = (input.coding ?? {}) as Record<string, any>
  const cache = (input.cache ?? {}) as Record<string, any>
  const workspace = (input.workspace ?? {}) as Record<string, any>
  const skills = (input.skills ?? {}) as Record<string, any>

  return {
    version: stringOr(input.version, '0.1.6'),
    coding: {
      mode: readValue(coding.mode) === 'real' ? 'real' : DEFAULT_CODING.mode,
      gateway: stringOr(coding.gateway, DEFAULT_CODING.gateway),
      team: stringOr(coding.team, DEFAULT_CODING.team),
      authMode: readValue(coding.authMode) === 'oauth' ? 'oauth' : DEFAULT_CODING.authMode,
      tokenRef: stringOr(coding.tokenRef, DEFAULT_CODING.tokenRef),
      pageSize: intOr(coding.pageSize, DEFAULT_CODING.pageSize),
      maxPages: intOr(coding.maxPages, DEFAULT_CODING.maxPages),
      timeoutMs: intOr(coding.timeoutMs, DEFAULT_CODING.timeoutMs),
      actionWhitelist: normalizeActionWhitelist(readValue(coding.actionWhitelist)),
      maxResultChars: intOr(coding.maxResultChars, DEFAULT_CODING.maxResultChars),
      gitHost: stringOr(coding.gitHost, DEFAULT_CODING.gitHost),
      gitRoot: stringOr(coding.gitRoot, DEFAULT_CODING.gitRoot),
    },
    cache: {
      projectsTtlMs: intOr(cache.projectsTtlMs, DEFAULT_CACHE.projectsTtlMs),
      iterationsTtlMs: intOr(cache.iterationsTtlMs, DEFAULT_CACHE.iterationsTtlMs),
      issuesTtlMs: intOr(cache.issuesTtlMs, DEFAULT_CACHE.issuesTtlMs),
      detailTtlMs: intOr(cache.detailTtlMs, DEFAULT_CACHE.detailTtlMs),
      relationsTtlMs: intOr(cache.relationsTtlMs, DEFAULT_CACHE.relationsTtlMs),
    },
    workspace: {
      root: stringOr(workspace.root, '.'),
      projectMap: isRecord(workspace.projectMap) ? workspace.projectMap : {},
    },
    skills: {
      disabled: normalizeSkillNames(readValue(skills.disabled)),
    },
    templates: normalizeInstructionTemplates(readValue(input.templates)),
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
