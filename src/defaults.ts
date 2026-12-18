import { DEFAULT_ACTION_WHITELIST } from './actions.js'

/**
 * The single source of shipped configuration defaults. The Host schema, the
 * runtime normalizer, the settings form and the packaged `cordis.patch.yml`
 * all derive from these values, so changing a default once cannot leave one
 * of those paths serving a stale value.
 */
export const DEFAULT_GATEWAY = 'http://tpl.coding.udp.cntaiping.com/open-api'
/** Browser root of the CODING web console, used to build issue links. */
export const DEFAULT_WEB_URL = 'http://tpl.coding.udp.cntaiping.com'
export const DEFAULT_GIT_HOST = 'e.coding.udp.cntaiping.com'

export const DEFAULT_CODING = {
  mode: 'mock' as const,
  gateway: DEFAULT_GATEWAY,
  webUrl: DEFAULT_WEB_URL,
  team: '',
  authMode: 'token' as const,
  tokenRef: 'CODING_ACCESS_TOKEN',
  pageSize: 50,
  maxPages: 10,
  timeoutMs: 15_000,
  actionWhitelist: [...DEFAULT_ACTION_WHITELIST],
  maxResultChars: 100_000,
  gitHost: DEFAULT_GIT_HOST,
}

export const DEFAULT_CACHE = {
  projectsTtlMs: 600_000,
  iterationsTtlMs: 300_000,
  issuesTtlMs: 120_000,
  detailTtlMs: 60_000,
  relationsTtlMs: 300_000,
}

export interface InstructionTemplate {
  /** Menu item text. */
  label: string
  /** Draft text; `{code}`, `{type}` and `{title}` are replaced by the issue. */
  text: string
}

/** Ordered templates keyed by issue type; `DEFAULT` covers other types. */
export type InstructionTemplateMap = Record<string, InstructionTemplate[]>

/**
 * Shipped composer templates. The plugin config page edits a copy of this map,
 * and the composer menu falls back to it when no override was saved.
 */
export const DEFAULT_INSTRUCTION_TEMPLATES: InstructionTemplateMap = {
  DEFECT: [
    { label: '分析根因', text: '请查询事项 #{code}（{type}）的详情、评论和关联，分析根因、复现条件与影响范围，并给出修复建议。' },
    { label: '生成回归用例', text: '请为事项 #{code}（{type}）生成回归测试用例，覆盖异常与边界场景。' },
    { label: '汇总当前进展', text: '请汇总事项 #{code}「{title}」的描述与评论，列出待确认问题和下一步行动。' },
  ],
  REQUIREMENT: [
    { label: '梳理验收标准', text: '请查询事项 #{code}（{type}）的详情与评论，梳理验收标准、边界条件和待确认问题。' },
    { label: '生成测试用例', text: '请为事项 #{code}（{type}）生成测试用例，包含前置条件、操作步骤和预期结果。' },
    { label: '评估改动范围', text: '请评估事项 #{code}「{title}」的改动范围、风险和回归点。' },
  ],
  MISSION: [
    { label: '拆解执行步骤', text: '请查询事项 #{code}（{type}）的详情，拆解执行步骤、依赖和风险。' },
    { label: '检查完成情况', text: '请检查事项 #{code}「{title}」的当前进展，指出阻塞项和下一步。' },
  ],
  EPIC: [
    { label: '梳理子事项', text: '请查询事项 #{code}（{type}）的详情与关联，梳理子事项和整体进展。' },
  ],
  SUB_TASK: [
    { label: '检查执行步骤', text: '请查询事项 #{code}（{type}）的详情，检查执行步骤和阻塞项。' },
  ],
  DEFAULT: [
    { label: '总结事项', text: '请查询事项 #{code} 的详情、评论和关联，总结当前状态和下一步。' },
  ],
}

/** Deep copy so a settings draft never mutates the shipped map. */
export function defaultInstructionTemplates(): InstructionTemplateMap {
  return Object.fromEntries(
    Object.entries(DEFAULT_INSTRUCTION_TEMPLATES).map(([type, list]) => [
      type,
      list.map((item) => ({ ...item })),
    ]),
  )
}

/**
 * Normalize a stored template map. Entries without a label or text are
 * dropped. Issue types missing from the stored map keep their shipped list,
 * so a partial config never silently removes the other types' templates.
 */
export function normalizeInstructionTemplates(value: unknown): InstructionTemplateMap {
  if (!isPlainRecord(value)) return defaultInstructionTemplates()
  const result = defaultInstructionTemplates()
  for (const [rawType, rawList] of Object.entries(value)) {
    const type = rawType.trim()
    if (!type || !Array.isArray(rawList)) continue
    result[type] = rawList.flatMap((entry) => {
      if (!isPlainRecord(entry)) return []
      const label = typeof entry.label === 'string' ? entry.label.trim() : ''
      const text = typeof entry.text === 'string' ? entry.text.trim() : ''
      return label && text ? [{ label, text }] : []
    })
  }
  return result
}

/** Templates shown for one issue type, falling back to the `DEFAULT` list. */
export function templatesForIssueType(
  templates: InstructionTemplateMap,
  issueType: string,
): InstructionTemplate[] {
  return templates[issueType] ?? templates.DEFAULT ?? []
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const DEFAULT_CONFIG = {
  coding: DEFAULT_CODING,
  cache: DEFAULT_CACHE,
  templates: DEFAULT_INSTRUCTION_TEMPLATES,
}

/** Value the settings form's "恢复默认" restores for one field path. */
export function defaultFieldValue(path: readonly string[]): unknown {
  let current: unknown = DEFAULT_CONFIG
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}
