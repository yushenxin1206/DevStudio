import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent } from 'react'
import { ACTION_WHITELIST_WILDCARD, isValidActionName } from '../actions.js'
import { DEFAULT_CONFIG, DEFAULT_GATEWAY, DEFAULT_GIT_HOST, defaultFieldValue, defaultInstructionTemplates } from '../defaults.js'
import type { InstructionTemplate, InstructionTemplateMap } from '../defaults.js'
import { formatSettingsFailure, type SettingsRemoteFailure } from '../settings-write.js'
import {
  ApiError,
  api,
  type SkillCatalogView,
  type SkillConflict,
  type SkillFileView,
  type SkillUploadFile,
} from './api.js'
import { configCss } from './styles.js'

type JsonRecord = Record<string, unknown>

export interface PathOp {
  op: 'set' | 'unset'
  path: string[]
  value?: unknown
}

export interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value?: JsonRecord
  base?: unknown
  user?: unknown
  revision?: number
  writable: boolean
}

export type SettingsWriteResult =
  | { ok: true }
  | { ok: false; error: SettingsRemoteFailure }

export interface ConfigFormLike {
  getSnapshot(): ConfigFormSnapshot
  subscribe(listener: () => void): () => void
  mutate(ops: PathOp[], expectedRevision?: number): Promise<boolean>
  /**
   * Host Remote write that keeps the refusal reason. The Host's shared
   * `ConfigFormController` answers only `true`/`false`, which is why the page
   * cannot explain a field-level rejection through {@link mutate}.
   */
  mutateDetailed?(ops: PathOp[], expectedRevision?: number): Promise<SettingsWriteResult>
  dispose?(): void | Promise<void>
}

interface FieldDef {
  path: string[]
  label: string
  kind: 'text' | 'number' | 'select' | 'list'
  options?: Array<{ value: string; label: string }>
  placeholder?: string
  hint?: string
  min?: number
  max?: number
}

// Derived from the shipped defaults so "恢复默认" and the first render can never
// disagree with the schema, the normalizer or cordis.patch.yml.
const DEFAULTS = {
  coding: { ...DEFAULT_CONFIG.coding, actionWhitelist: DEFAULT_CONFIG.coding.actionWhitelist.join('\n') },
  cache: { ...DEFAULT_CONFIG.cache },
}

const FIELDS: FieldDef[] = [
  {
    path: ['coding', 'mode'],
    label: '数据源',
    kind: 'select',
    options: [
      { value: 'mock', label: 'Mock 数据' },
      { value: 'real', label: '真实 CODING' },
    ],
    hint: '切换后立即重建数据源连接。',
  },
  {
    path: ['coding', 'team'],
    label: '团队',
    kind: 'text',
    placeholder: 'your-coding-team',
    hint: '公有云用于替换网关中的 {team}；私有网关不含占位符时可留空。',
  },
  {
    path: ['coding', 'gateway'],
    label: '网关地址',
    kind: 'text',
    placeholder: DEFAULT_GATEWAY,
    hint: '默认指向公司内部网关；如走公有云可填 https://{team}.coding.net/open-api 并配置团队。',
  },
  {
    path: ['coding', 'authMode'],
    label: '鉴权方式',
    kind: 'select',
    options: [
      { value: 'token', label: 'Token' },
      { value: 'oauth', label: 'OAuth' },
    ],
  },
  {
    path: ['coding', 'tokenRef'],
    label: '凭据引用',
    kind: 'text',
    placeholder: 'CODING_ACCESS_TOKEN',
    hint: '这里只填 DSH 凭据名称，不保存令牌值。',
  },
  {
    path: ['coding', 'gitHost'],
    label: 'Git 主机',
    kind: 'text',
    placeholder: DEFAULT_GIT_HOST,
    hint: 'coding_git 只对该主机注入凭据；其它主机一律拒绝。',
  },
  {
    path: ['coding', 'gitRoot'],
    label: '代码存放目录',
    kind: 'text',
    placeholder: '留空自动选择',
    hint: '从 CODING 拉取的代码默认存放在这里。留空自动选择：有会话工作区就放工作区的 .devstudio/git，没有就放用户目录下的 .dsh/devstudio/git（Windows 如 C:\\Users\\<用户名>\\.dsh\\devstudio\\git，macOS/Linux 如 ~/.dsh/devstudio/git）。',
  },
  {
    path: ['coding', 'pageSize'],
    label: '分页大小',
    kind: 'number',
    min: 1,
    max: 200,
  },
  {
    path: ['coding', 'maxPages'],
    label: '最大页数',
    kind: 'number',
    min: 1,
    max: 100,
  },
  {
    path: ['coding', 'timeoutMs'],
    label: '请求超时（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 120_000,
  },
  {
    path: ['coding', 'actionWhitelist'],
    label: 'Action 白名单',
    kind: 'list',
    hint: '每行一个 CODING Action，区分大小写；白名单外的 Action 会被直接拒绝，不会发出请求。写 * 表示放行全部 Action：只写 * 全部放行，与具体 Action 混写时同样全部放行。',
  },
  {
    path: ['coding', 'maxResultChars'],
    label: '返回字符上限',
    kind: 'number',
    min: 1_000,
    max: 10_000_000,
    hint: '返回字符串超过这个长度时截断，并在末尾追加说明；修改后立即生效。',
  },
  {
    path: ['cache', 'projectsTtlMs'],
    label: '项目缓存（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 604_800_000,
  },
  {
    path: ['cache', 'iterationsTtlMs'],
    label: '迭代缓存（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 604_800_000,
  },
  {
    path: ['cache', 'issuesTtlMs'],
    label: '事项列表缓存（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 604_800_000,
  },
  {
    path: ['cache', 'detailTtlMs'],
    label: '详情缓存（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 604_800_000,
  },
  {
    path: ['cache', 'relationsTtlMs'],
    label: '关联缓存（毫秒）',
    kind: 'number',
    min: 1_000,
    max: 604_800_000,
  },
]

const FIELD_LABELS = new Map(FIELDS.map((field) => [field.path.join('.'), field.label]))
const USERNAME_ERROR = 'credential.username'
const TOKEN_ERROR = 'credential.token'
const TEMPLATE_ERROR = 'templates'

const TEMPLATE_TYPES: Array<{ value: string; label: string }> = [
  { value: 'DEFECT', label: '缺陷' },
  { value: 'REQUIREMENT', label: '需求' },
  { value: 'MISSION', label: '任务' },
  { value: 'EPIC', label: '史诗' },
  { value: 'SUB_TASK', label: '子任务' },
  { value: 'DEFAULT', label: '默认（其他类型）' },
]

const CONNECTION_FIELDS = FIELDS.filter((field) =>
  [
    'coding.mode',
    'coding.team',
    'coding.gateway',
    'coding.authMode',
    'coding.tokenRef',
    'coding.gitHost',
    'coding.gitRoot',
  ].includes(field.path.join('.')),
)
const REQUEST_FIELDS = FIELDS.filter((field) =>
  ['coding.pageSize', 'coding.maxPages', 'coding.timeoutMs'].includes(field.path.join('.')),
)
const ACTION_FIELDS = FIELDS.filter((field) =>
  ['coding.actionWhitelist', 'coding.maxResultChars'].includes(field.path.join('.')),
)
const CACHE_FIELDS = FIELDS.filter((field) => field.path[0] === 'cache')

export function ConfigPage({ form }: { form: ConfigFormLike }) {
  const snapshot = useSyncExternalStore(
    (listener) => form.subscribe(listener),
    () => form.getSnapshot(),
  )
  const [draft, setDraft] = useState<JsonRecord>(() => buildDraft(snapshot.value))
  const [dirty, setDirty] = useState(false)
  const [resetKeys, setResetKeys] = useState<Set<string>>(new Set())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [tokenDraft, setTokenDraft] = useState('')
  const [usernameDraft, setUsernameDraft] = useState('')
  const [tokenBusy, setTokenBusy] = useState(false)
  const [keepOldToken, setKeepOldToken] = useState(true)
  const [templateType, setTemplateType] = useState('DEFECT')
  const [credential, setCredential] = useState<
    | { status: 'loading' }
    | { status: 'ready'; configured: boolean; writable: boolean; source?: string; username?: string }
    | { status: 'error' }
    | null
  >(null)

  useEffect(() => {
    if (dirty || saving) return
    setDraft(buildDraft(snapshot.value))
    setErrors({})
    setResetKeys(new Set())
  }, [snapshot.revision, snapshot.status, snapshot.value, dirty, saving])

  const currentTokenRef = String(getPath(draft, ['coding', 'tokenRef']) ?? '')
  const savedTokenRef = String(getPath(snapshot.value, ['coding', 'tokenRef']) ?? '')
  const renamingTokenRef = Boolean(savedTokenRef && currentTokenRef.trim() && savedTokenRef !== currentTokenRef.trim())
  const savedUsername = credential?.status === 'ready' ? credential.username ?? '' : ''
  const hasTokenChange = tokenDraft.trim().length > 0
  const hasUsernameChange = usernameDraft.trim() !== savedUsername
  const clearOldRef = renamingTokenRef && !keepOldToken
  const hasCredentialChange = hasTokenChange || hasUsernameChange || clearOldRef
  const refreshCredential = (ref: string) => {
    if (!ref.trim()) {
      setCredential(null)
      return Promise.resolve()
    }
    setCredential({ status: 'loading' })
    return api
      .credentialStatus(ref.trim())
      .then((result) => {
        setUsernameDraft(result.data.username ?? '')
        setCredential({
          status: 'ready',
          configured: result.data.configured,
          writable: result.data.writable,
          ...(result.data.source ? { source: result.data.source } : {}),
          ...(result.data.username ? { username: result.data.username } : {}),
        })
      })
      .catch(() => setCredential({ status: 'error' }))
  }

  useEffect(() => {
    let cancelled = false
    if (!currentTokenRef.trim()) {
      setCredential(null)
      return
    }
    setCredential({ status: 'loading' })
    const timer = window.setTimeout(() => {
      api
        .credentialStatus(currentTokenRef.trim())
        .then((result) => {
          if (!cancelled) {
            setUsernameDraft(result.data.username ?? '')
            setCredential({
              status: 'ready',
              configured: result.data.configured,
              writable: result.data.writable,
              ...(result.data.source ? { source: result.data.source } : {}),
              ...(result.data.username ? { username: result.data.username } : {}),
            })
          }
        })
        .catch(() => {
          if (!cancelled) setCredential({ status: 'error' })
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [currentTokenRef])

  if (snapshot.status === 'unavailable') {
    return (
      <div className="devstudio-config">
        <style>{configCss}</style>
        <div className="devstudio-config-notice">当前部署没有提供 DevStudio 配置。</div>
      </div>
    )
  }

  const disabled = saving || tokenBusy || !snapshot.writable || snapshot.status !== 'ready'
  const mode = String(getPath(draft, ['coding', 'mode']) ?? 'mock')
  // A field the Host does not project into this namespace's form schema cannot
  // be written through settings.mutate. That happens when the Host still runs an
  // older build of this plugin after an upgrade, so show it disabled instead of
  // letting the user fill it in and fail on save.
  const unsupported = new Set(
    snapshot.value === undefined
      ? []
      : FIELDS.filter((field) => !hasPath(snapshot.value, field.path)).map((field) => field.path.join('.')),
  )
  const templatesSupported =
    snapshot.status !== 'ready' || snapshot.value === undefined || hasPath(snapshot.value, ['templates'])
  const templateDraft = templateDraftMap(getPath(draft, ['templates']))
  const activeTemplates = templateDraft[templateType] ?? []
  const templateTypeOptions = [
    ...TEMPLATE_TYPES,
    ...Object.keys(templateDraft)
      .filter((key) => !TEMPLATE_TYPES.some((option) => option.value === key))
      .map((key) => ({ value: key, label: key })),
  ]
  // The section is collapsed by default, so the summary has to carry the
  // inventory: which types exist, how many templates, and whether the last save
  // reported a template problem.
  const templateTotal = Object.values(templateDraft).reduce((sum, list) => sum + list.length, 0)
  const templateSummary = !templatesSupported
    ? '当前宿主未提供'
    : errors[TEMPLATE_ERROR]
      ? `共 ${templateTotal} 条 · 有错误待修正`
      : templateTotal === 0
        ? '还没有模板'
        : `共 ${templateTotal} 条 · ${Object.keys(templateDraft).length} 种事项类型`

  const clearError = (key: string) => {
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const setField = (path: string[], value: unknown) => {
    const key = path.join('.')
    setDraft((current) => setPath(current, path, value))
    setDirty(true)
    clearError(key)
    setResetKeys((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
    setNotice(null)
  }

  const setTemplateList = (list: InstructionTemplate[]) => {
    setField(['templates'], { ...templateDraft, [templateType]: list })
  }

  const updateTemplateItem = (index: number, patch: Partial<InstructionTemplate>) => {
    setTemplateList(activeTemplates.map((item, current) => (current === index ? { ...item, ...patch } : item)))
  }

  const moveTemplateItem = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= activeTemplates.length) return
    const next = [...activeTemplates]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item!)
    setTemplateList(next)
  }

  const addTemplate = () => {
    setTemplateList([...activeTemplates, { label: '', text: '' }])
  }

  const resetTemplates = () => {
    setField(['templates'], defaultInstructionTemplates())
  }

  const resetField = (field: FieldDef) => {
    const key = field.path.join('.')
    const reset = defaultFieldValue(field.path)
    setDraft((current) =>
      setPath(current, field.path, field.kind === 'list' ? toListText(reset) : reset),
    )
    setDirty(true)
    setResetKeys((current) => new Set(current).add(key))
    clearError(key)
    setNotice(null)
  }

  const discard = () => {
    setDraft(buildDraft(snapshot.value))
    setDirty(false)
    setResetKeys(new Set())
    setErrors({})
    setTokenDraft('')
    setUsernameDraft(savedUsername)
    setKeepOldToken(true)
    setNotice(null)
  }

  const showWriteFailure = (error: SettingsRemoteFailure, ops: PathOp[]) => {
    const summary = formatSettingsFailure(error)
    const fieldErrors: Record<string, string> = {}
    const labels = new Set<string>()
    for (const path of summary.fields) {
      const label = path === TEMPLATE_ERROR ? '指令模板' : FIELD_LABELS.get(path)
      if (label === undefined) continue
      labels.add(label)
      fieldErrors[path] = `宿主拒绝了这个值：${summary.message}`
    }
    if (labels.size === 0) {
      for (const op of ops) {
        const key = op.path.join('.')
        const label = key === TEMPLATE_ERROR ? '指令模板' : FIELD_LABELS.get(key)
        if (label !== undefined) labels.add(label)
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors((current) => ({ ...current, ...fieldErrors }))
    }
    const subject = labels.size > 0 ? `（涉及：${[...labels].join('、')}）` : ''
    setNotice({
      kind: 'error',
      text: `部署没有接受这次保存${subject}，已保留草稿供你修改。宿主原因：${summary.message}`,
    })
  }

  const save = async () => {
    if (disabled || (!dirty && !hasCredentialChange)) return
    const nextMode = String(getPath(draft, ['coding', 'mode']) ?? 'mock')
    const nextErrors = validateDraft(draft, unsupported)
    if (templatesSupported) {
      const templateError = findTemplateError(templateDraft)
      if (templateError) nextErrors[TEMPLATE_ERROR] = templateError
    }
    if (nextMode === 'real' && !usernameDraft.trim()) {
      nextErrors[USERNAME_ERROR] = '真实模式下令牌用户名必填；Mock 模式可留空。'
    }
    // 令牌留空 = 保留既有令牌；只有确实没有已保存令牌时才要求补填。
    if (hasCredentialChange && !hasTokenChange && credential?.status === 'ready' && !credential.configured) {
      nextErrors[TOKEN_ERROR] = '该凭据引用还没有保存过访问令牌；只保存用户名时请先填写令牌。'
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      setNotice({ kind: 'error', text: `请先修正：${errorLabels(nextErrors)}。` })
      return
    }
    const ops: PathOp[] = []
    for (const field of FIELDS) {
      const key = field.path.join('.')
      if (unsupported.has(key)) continue
      if (resetKeys.has(key)) {
        const reset = normalizeFieldValue(field, defaultFieldValue(field.path))
        const inherited = normalizeFieldValue(field, getPath(snapshot.base, field.path))
        const baseHasDefault = field.kind === 'list' ? sameList(reset, inherited) : sameValue(reset, inherited)
        // Drop the user layer only when the inherited layer already carries the
        // shipped default. An old profile/base layer would otherwise resurrect
        // the pre-upgrade value right after "恢复默认".
        ops.push(baseHasDefault
          ? { op: 'unset', path: field.path }
          : { op: 'set', path: field.path, value: reset })
        continue
      }
      const next = normalizeFieldValue(field, getPath(draft, field.path))
      const current = getPath(snapshot.value, field.path)
      const changed = field.kind === 'list' ? !sameList(next, current) : !sameValue(next, current)
      if (changed) {
        ops.push({ op: 'set', path: field.path, value: next })
      }
    }
    if (templatesSupported) {
      const nextTemplates = normalizeTemplateDraft(getPath(draft, ['templates']))
      const savedTemplates = normalizeTemplateDraft(getPath(snapshot.value, ['templates']))
      if (!sameTemplateMap(nextTemplates, savedTemplates)) {
        ops.push({ op: 'set', path: ['templates'], value: nextTemplates })
      }
    }
    if (ops.length === 0 && !hasCredentialChange) {
      setDirty(false)
      setNotice({ kind: 'ok', text: '没有需要保存的修改。' })
      return
    }

    const nextRef = currentTokenRef.trim()
    const oldRef = savedTokenRef.trim()
    let configSaved = false
    setSaving(true)
    setNotice(null)
    try {
      if (ops.length > 0) {
        const result = await mutateWithDetails(form, ops, snapshot.revision)
        if (!result.ok) {
          showWriteFailure(result.error, ops)
          return
        }
        configSaved = true
        setDirty(false)
        setResetKeys(new Set())
      }

      if (hasTokenChange || hasUsernameChange) {
        const result = await api.setCredential(nextRef, tokenDraft, usernameDraft.trim())
        setTokenDraft('')
        setUsernameDraft(result.data.username ?? usernameDraft.trim())
        clearError(USERNAME_ERROR)
        clearError(TOKEN_ERROR)
        await refreshCredential(nextRef)
      }
      if (clearOldRef && oldRef) {
        const cleared = await api.clearCredential(oldRef)
        if (cleared.data.configured) {
          setNotice({ kind: 'error', text: `原引用 ${oldRef} 仍由环境变量提供，无法从本地凭据库清除。` })
        }
      }
      if (renamingTokenRef && !hasTokenChange && !hasUsernameChange) {
        await refreshCredential(nextRef)
        setNotice({
          kind: 'error',
          text: `凭据引用已改为 ${nextRef}，但已有令牌不会回显；请为新引用输入访问令牌和用户名。`,
        })
      } else {
        setNotice({
          kind: 'ok',
          text: configSaved ? '已保存。' : hasTokenChange ? '令牌已保存。' : '令牌用户名已保存。',
        })
      }

      window.setTimeout(() => {
        api
          .health()
          .then((result) => {
            if (result.data.configError) {
              setNotice({ kind: 'error', text: `已保存，但数据源重建失败：${result.data.configError}` })
            } else if (result.data.mode !== nextMode) {
              setNotice({ kind: 'error', text: '已保存，但运行中的数据源尚未切换，请重试或重启插件。' })
            }
          })
          .catch(() => undefined)
      }, 300)
    } catch (error) {
      const message = String((error as Error)?.message ?? error)
      if (/用户名|username/i.test(message)) {
        setErrors((current) => ({ ...current, [USERNAME_ERROR]: message }))
      } else if (/令牌|凭据|token/i.test(message)) {
        setErrors((current) => ({ ...current, [TOKEN_ERROR]: message }))
      }
      const prefix = configSaved ? '配置已保存，但令牌操作失败：' : '保存失败：'
      setNotice({ kind: 'error', text: `${prefix}${message}` })
    } finally {
      setSaving(false)
    }
  }

  const clearToken = async () => {
    const ref = currentTokenRef.trim()
    if (!ref || tokenBusy) return
    if (!window.confirm(`从 DSH 凭据库清除 ${ref} 的令牌？`)) return
    setTokenBusy(true)
    setNotice(null)
    try {
      const result = await api.clearCredential(ref)
      setCredential({
        status: 'ready',
        configured: result.data.configured,
        writable: result.data.writable,
        ...(result.data.source ? { source: result.data.source } : {}),
        ...(result.data.username ? { username: result.data.username } : {}),
      })
      setTokenDraft('')
      setUsernameDraft('')
      setNotice(
        result.data.configured
          ? { kind: 'error', text: '本地凭据库已清除，但该名称仍由环境变量提供。' }
          : { kind: 'ok', text: '令牌已清除。' },
      )
    } catch (error) {
      setNotice({ kind: 'error', text: `清除令牌失败：${String((error as Error)?.message ?? error)}` })
    } finally {
      setTokenBusy(false)
    }
  }

  const renderField = (field: FieldDef) => {
    const key = field.path.join('.')
    const value = getPath(draft, field.path)
    const overridden = hasPath(snapshot.user, field.path)
    const unsupportedField = unsupported.has(key)
    const id = `devstudio-config-${key.replace(/\./g, '-')}`
    const error = errors[key]
    return (
      <div key={key} className="devstudio-config-field">
        <div className="devstudio-config-label-row">
          <label className="devstudio-config-label" htmlFor={id}>
            {field.label}
          </label>
          {overridden ? (
            <button
              type="button"
              className="devstudio-config-reset"
              disabled={disabled || unsupportedField}
              onClick={() => resetField(field)}
            >
              恢复默认
            </button>
          ) : null}
        </div>
        {field.kind === 'select' ? (
          <select
            id={id}
            className="devstudio-config-input devstudio-config-select"
            value={String(value ?? '')}
            disabled={disabled || unsupportedField}
            onChange={(event) => setField(field.path, event.target.value)}
          >
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : field.kind === 'list' ? (
          <textarea
            id={id}
            className="devstudio-config-input devstudio-config-textarea"
            rows={4}
            spellCheck={false}
            value={String(value ?? '')}
            disabled={disabled || unsupportedField}
            onChange={(event) => setField(field.path, event.target.value)}
          />
        ) : (
          <input
            id={id}
            className="devstudio-config-input"
            type={field.kind === 'number' ? 'number' : 'text'}
            value={value === undefined || value === null ? '' : String(value)}
            placeholder={field.placeholder}
            min={field.min}
            max={field.max}
            step={field.kind === 'number' ? 1 : undefined}
            disabled={disabled || unsupportedField}
            onChange={(event) => setField(field.path, event.target.value)}
          />
        )}
        {unsupportedField ? (
          <div className="devstudio-config-warning">
            当前宿主没有暴露这个字段。通常是宿主仍在运行旧版本的 DevStudio；完全退出并重新打开宿主，或更新插件后再设置。
          </div>
        ) : null}
        {field.hint ? <div className="devstudio-config-hint">{field.hint}</div> : null}
        {key === 'coding.tokenRef' ? (
          <div className="devstudio-config-token">
            <CredentialLine credential={credential} />
            <label className="devstudio-config-label" htmlFor="devstudio-config-coding-username">
              令牌用户名
            </label>
            <input
              id="devstudio-config-coding-username"
              className="devstudio-config-input"
              type="text"
              autoComplete="username"
              spellCheck={false}
              value={usernameDraft}
              placeholder="与访问令牌配套使用"
              disabled={disabled || tokenBusy}
              onChange={(event) => {
                setUsernameDraft(event.target.value)
                clearError(USERNAME_ERROR)
                setNotice(null)
              }}
            />
            {errors[USERNAME_ERROR] ? (
              <div className="devstudio-config-error">{errors[USERNAME_ERROR]}</div>
            ) : null}
            <div className="devstudio-config-hint">与访问令牌配套使用。</div>
            <label className="devstudio-config-label" htmlFor="devstudio-config-coding-token">
              访问令牌
            </label>
            <input
              id="devstudio-config-coding-token"
              className="devstudio-config-input"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={tokenDraft}
              placeholder={
                credential?.status === 'ready' && credential.configured
                  ? '已保存；输入新值可替换'
                  : '输入 CODING 访问令牌'
              }
              disabled={disabled || tokenBusy}
              onChange={(event) => {
                setTokenDraft(event.target.value)
                clearError(TOKEN_ERROR)
                setNotice(null)
              }}
            />
            {errors[TOKEN_ERROR] ? (
              <div className="devstudio-config-error">{errors[TOKEN_ERROR]}</div>
            ) : null}
            <div className="devstudio-config-hint">
              只写不回显，保存时写入 DSH 凭据库，不写入 cordis.patch.yml。
            </div>
            {renamingTokenRef ? (
              <div className="devstudio-config-warning">
                凭据引用已从 {savedTokenRef} 改为 {currentTokenRef.trim()}。已有令牌不会回显，
                保存时新令牌写入新引用。
                <label className="devstudio-config-check">
                  <input
                    type="checkbox"
                    checked={keepOldToken}
                    disabled={disabled || tokenBusy}
                    onChange={(event) => setKeepOldToken(event.target.checked)}
                  />
                  保留原引用 {savedTokenRef} 的令牌
                </label>
              </div>
            ) : null}
            <div className="devstudio-config-token-actions">
              <button
                type="button"
                className="devstudio-config-discard"
                disabled={disabled || tokenBusy || credential?.status !== 'ready' || !credential.configured}
                onClick={() => void clearToken()}
              >
                {tokenBusy ? '处理中…' : '清除令牌'}
              </button>
            </div>
          </div>
        ) : null}
        {error ? <div className="devstudio-config-error">{error}</div> : null}
      </div>
    )
  }

  return (
    <div className="devstudio-config">
      <style>{configCss}</style>
      {snapshot.status === 'loading' ? (
        <div className="devstudio-config-notice">正在读取配置…</div>
      ) : null}
      {!snapshot.writable ? (
        <div className="devstudio-config-notice">本部署的设置为只读，无法从这里修改。</div>
      ) : null}

      <section className="devstudio-config-section">
        <h3 className="devstudio-config-title">运行模式</h3>
        {renderField(FIELDS[0]!)}
        {mode === 'real' && credential?.status === 'ready' && !credential.configured ? (
          <div className="devstudio-config-warning">
            真实模式需要 CODING 令牌，但当前凭据引用尚未配置。
          </div>
        ) : null}
      </section>

      <section className="devstudio-config-section">
        <h3 className="devstudio-config-title">连接</h3>
        {CONNECTION_FIELDS.filter((field) => field.path[1] !== 'mode').map(renderField)}
      </section>

      <section className="devstudio-config-section">
        <h3 className="devstudio-config-title">列表与请求</h3>
        {REQUEST_FIELDS.map(renderField)}
      </section>

      <section className="devstudio-config-section">
        <h3 className="devstudio-config-title">工具与权限</h3>
        {ACTION_FIELDS.map(renderField)}
      </section>

      <details className="devstudio-config-advanced">
        <summary>
          <span>指令模板</span>
          <span className="devstudio-config-advanced-meta">{templateSummary}</span>
        </summary>
        <div className="devstudio-config-advanced-body">
          <p className="devstudio-config-hint">
            对话输入框旁「指令模板」菜单的内容，按事项类型维护；顺序即菜单顺序。「默认」用于未单独配置的事项类型。
            填入时会替换 <code>{'{code}'}</code>、<code>{'{type}'}</code> 和 <code>{'{title}'}</code>。
          </p>
          {!templatesSupported ? (
            <div className="devstudio-config-warning">
              当前宿主没有暴露指令模板配置。通常是宿主仍在运行旧版本的 DevStudio；完全退出并重新打开宿主，或更新插件后再设置。
            </div>
          ) : null}
          <div className="devstudio-config-template-toolbar">
            <label className="devstudio-config-label" htmlFor="devstudio-config-template-type">
              事项类型
            </label>
            <select
              id="devstudio-config-template-type"
              className="devstudio-config-input devstudio-config-select"
              value={templateType}
              disabled={disabled || !templatesSupported}
              onChange={(event) => setTemplateType(event.target.value)}
            >
              {templateTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <div className="devstudio-config-template-toolbar-actions">
              <button
                type="button"
                className="devstudio-config-reset"
                disabled={disabled || !templatesSupported}
                onClick={resetTemplates}
              >
                恢复默认
              </button>
              <button
                type="button"
                className="devstudio-config-reset"
                disabled={disabled || !templatesSupported}
                onClick={addTemplate}
              >
                新增模板
              </button>
            </div>
          </div>
          {errors[TEMPLATE_ERROR] ? <div className="devstudio-config-error">{errors[TEMPLATE_ERROR]}</div> : null}
          <ul className="devstudio-config-templates">
            {activeTemplates.length === 0 ? (
              <li className="devstudio-config-template-empty">这个类型还没有模板。</li>
            ) : null}
            {activeTemplates.map((template, index) => (
              <li key={index} className="devstudio-config-template">
                <div className="devstudio-config-template-head">
                  <input
                    className="devstudio-config-input"
                    type="text"
                    value={template.label}
                    placeholder="模板名称"
                    aria-label={`第 ${index + 1} 个模板名称`}
                    disabled={disabled || !templatesSupported}
                    onChange={(event) => updateTemplateItem(index, { label: event.target.value })}
                  />
                  <div className="devstudio-config-template-item-actions">
                    <button
                      type="button"
                      className="devstudio-config-reset"
                      disabled={disabled || !templatesSupported || index === 0}
                      onClick={() => moveTemplateItem(index, -1)}
                    >
                      上移
                    </button>
                    <button
                      type="button"
                      className="devstudio-config-reset"
                      disabled={disabled || !templatesSupported || index === activeTemplates.length - 1}
                      onClick={() => moveTemplateItem(index, 1)}
                    >
                      下移
                    </button>
                    <button
                      type="button"
                      className="devstudio-config-reset devstudio-config-skill-delete"
                      disabled={disabled || !templatesSupported}
                      onClick={() => setTemplateList(activeTemplates.filter((_, current) => current !== index))}
                    >
                      删除
                    </button>
                  </div>
                </div>
                <textarea
                  className="devstudio-config-input devstudio-config-textarea"
                  rows={2}
                  value={template.text}
                  placeholder="模板内容"
                  aria-label={`第 ${index + 1} 个模板内容`}
                  disabled={disabled || !templatesSupported}
                  onChange={(event) => updateTemplateItem(index, { text: event.target.value })}
                />
              </li>
            ))}
          </ul>
        </div>
      </details>

      <SkillsSection
        form={form}
        snapshot={snapshot}
        busy={saving || tokenBusy}
        onNotice={setNotice}
      />

      <details className="devstudio-config-advanced">
        <summary>高级：缓存 TTL</summary>
        <div className="devstudio-config-advanced-body">{CACHE_FIELDS.map(renderField)}</div>
      </details>

      <div className="devstudio-config-actions">
        <button
          type="button"
          className="devstudio-config-save"
          disabled={disabled || (!dirty && !hasCredentialChange)}
          onClick={() => void save()}
        >
          {saving ? '保存中…' : '保存'}
        </button>
        <button
          type="button"
          className="devstudio-config-discard"
          disabled={saving || !dirty}
          onClick={discard}
        >
          放弃修改
        </button>
        {notice ? (
          <span
            className={notice.kind === 'ok' ? 'devstudio-config-success' : 'devstudio-config-error'}
            style={{ whiteSpace: 'pre-wrap' }}
          >
            {notice.text}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function skillKey(skill: SkillFileView): string {
  return `${skill.origin}:${skill.name}`
}

function sourceLabel(source: string): string {
  if (source === 'bundled') return '内置'
  if (source === 'plugin') return '插件托管'
  if (source === 'custom') return '插件托管目录'
  if (source === 'user-dsh') return '用户目录'
  return source
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

function SkillsSection({
  form,
  snapshot,
  busy,
  onNotice,
}: {
  form: ConfigFormLike
  snapshot: ConfigFormSnapshot
  busy: boolean
  onNotice: (notice: { kind: 'ok' | 'error'; text: string } | null) => void
}) {
  const [catalog, setCatalog] = useState<{ status: 'loading' | 'ready' | 'error'; value?: SkillCatalogView }>({
    status: 'loading',
  })
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadErrors, setUploadErrors] = useState<Array<{ filename: string; reason: string }>>([])
  const [conflict, setConflict] = useState<{ files: SkillUploadFile[]; items: SkillConflict[] } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SkillFileView | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [editor, setEditor] = useState<{ key: string; name: string; content: string } | null>(null)
  const [editorError, setEditorError] = useState<string | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // The switch follows the catalog: `enabled` is the state the skill provider
  // applies, so the label stays correct after a reload even when the settings
  // snapshot has not caught up with this page's write.
  const disabledNames = useMemo(() => {
    const listed = catalog.value?.skills
    if (listed !== undefined) {
      return [...new Set(listed.filter((skill) => !skill.enabled).map((skill) => skill.name))]
    }
    const value = getPath(snapshot.value, ['skills', 'disabled'])
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }, [catalog.value, snapshot.value])

  const load = useCallback(async (): Promise<SkillCatalogView | undefined> => {
    try {
      const result = await api.skills()
      setCatalog({ status: 'ready', value: result.data })
      return result.data
    } catch {
      setCatalog({ status: 'error' })
      return undefined
    }
  }, [])

  useEffect(() => {
    fileInputRef.current?.setAttribute('webkitdirectory', '')
    fileInputRef.current?.setAttribute('directory', '')
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = async (skill: SkillFileView) => {
    if (busy || pending !== null || uploading || !snapshot.writable) return
    const enabled = !disabledNames.includes(skill.name)
    const next = enabled
      ? [...disabledNames, skill.name]
      : disabledNames.filter((name) => name !== skill.name)
    setPending(skill.name)
    onNotice(null)
    try {
      const op: PathOp = next.length === 0
        ? { op: 'unset', path: ['skills', 'disabled'] }
        : { op: 'set', path: ['skills', 'disabled'], value: next }
      const result = await mutateWithDetails(form, [op], snapshot.revision)
      if (!result.ok) {
        const summary = formatSettingsFailure(result.error)
        onNotice({ kind: 'error', text: `部署没有接受这次 Skill 更改。宿主原因：${summary.message}` })
        return
      }
      // Read the applied state back instead of trusting the write: the switch
      // must show what the provider does, not what this page asked for.
      const refreshed = await load()
      const applied = refreshed?.skills.find((entry) => entry.name === skill.name)?.enabled
      if (applied === enabled) {
        onNotice({
          kind: 'error',
          text: `配置已保存，但 ${skill.name} 的运行状态没有变化；请刷新页面后确认。`,
        })
        return
      }
      onNotice({
        kind: 'ok',
        text: enabled
          ? `已停用 ${skill.name}，模型目录将不再包含它。`
          : `已启用 ${skill.name}，模型目录会重新包含它。`,
      })
    } catch (error) {
      onNotice({ kind: 'error', text: `Skill 状态保存失败：${String((error as Error)?.message ?? error)}` })
    } finally {
      setPending(null)
    }
  }

  const sendUpload = async (files: SkillUploadFile[], policy: 'fail' | 'overwrite' | 'skip') => {
    setUploading(true)
    setUploadErrors([])
    onNotice(null)
    try {
      const result = await api.uploadSkills(files, policy)
      setConflict(null)
      const parts = [`已导入 ${result.data.imported.length} 个 skill`]
      if (result.data.overwritten.length > 0) parts.push(`覆盖 ${result.data.overwritten.length} 个`)
      if (result.data.shadowedBundled.length > 0) parts.push(`遮蔽内置 ${result.data.shadowedBundled.length} 个`)
      if (result.data.skipped.length > 0) parts.push(`跳过同名 ${result.data.skipped.length} 个`)
      const warnings = result.data.warnings.length > 0 ? ` ${result.data.warnings.join('；')}` : ''
      onNotice({ kind: 'ok', text: `${parts.join('，')}。${warnings}` })
      await load()
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const details = error.details as { conflicts?: SkillConflict[] } | undefined
        setConflict({ files, items: details?.conflicts ?? [] })
        onNotice({ kind: 'error', text: '存在同名 skill，请选择覆盖或跳过。' })
      } else if (error instanceof ApiError && error.status === 422) {
        const details = error.details as { errors?: Array<{ filename?: string; reason?: string }> } | undefined
        setUploadErrors(
          (details?.errors ?? []).map((item) => ({
            filename: item.filename ?? '文件',
            reason: item.reason ?? error.message,
          })),
        )
        onNotice({ kind: 'error', text: '上传未通过校验，文件没有写入。' })
      } else {
        onNotice({ kind: 'error', text: `上传失败：${String((error as Error)?.message ?? error)}` })
      }
    } finally {
      setUploading(false)
    }
  }

  const pickFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (picked.length === 0) return
    const files = await Promise.all(
      picked.map(async (file) => ({
        path: file.webkitRelativePath || file.name,
        content: arrayBufferToBase64(await file.arrayBuffer()),
        encoding: 'base64' as const,
      })),
    )
    await sendUpload(files, 'fail')
  }

  const removeSkill = async () => {
    if (deleteTarget === null) return
    setDeleting(true)
    onNotice(null)
    try {
      await api.deleteSkill(deleteTarget.name)
      if (openKey === skillKey(deleteTarget)) setOpenKey(null)
      if (editor?.key === skillKey(deleteTarget)) setEditor(null)
      onNotice({ kind: 'ok', text: `已删除 ${deleteTarget.name}，模型目录已同步移除。` })
      setDeleteTarget(null)
      await load()
    } catch (error) {
      onNotice({ kind: 'error', text: `删除失败：${String((error as Error)?.message ?? error)}` })
    } finally {
      setDeleting(false)
    }
  }

  const saveEdit = async () => {
    if (editor === null) return
    setSavingEdit(true)
    setEditorError(null)
    try {
      await api.updateSkill(editor.name, editor.content)
      onNotice({ kind: 'ok', text: `已保存 ${editor.name}，模型目录已刷新。` })
      setEditor(null)
      await load()
    } catch (error) {
      setEditorError(String((error as Error)?.message ?? error))
    } finally {
      setSavingEdit(false)
    }
  }

  const copyDocument = async (skill: SkillFileView) => {
    try {
      await navigator.clipboard.writeText(skill.document)
      setCopied(skillKey(skill))
      window.setTimeout(() => setCopied(null), 1600)
    } catch {
      onNotice({ kind: 'error', text: '复制失败，请在正文中手动选择后复制。' })
    }
  }

  const skills = catalog.value?.skills ?? []
  const disabledCount = skills.filter((skill) => !skill.enabled).length
  // Visible while the section is collapsed: the refresh button's label and the
  // row count tell the user what is in here without expanding.
  const catalogSummary = catalog.status === 'loading'
    ? '读取中…'
    : catalog.status === 'error'
      ? '读取失败'
      : skills.length === 0
        ? '还没有 skill'
        : disabledCount > 0
          ? `共 ${skills.length} 个 · 已停用 ${disabledCount} 个`
          : `共 ${skills.length} 个 · 全部启用`

  return (
    <details className="devstudio-config-advanced">
      <summary>
        <span>Skills</span>
        <span className="devstudio-config-advanced-meta">{catalogSummary}</span>
        <span className="devstudio-spacer" />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(event) => void pickFiles(event)}
        />
        <button
          type="button"
          className="devstudio-config-save devstudio-config-skill-upload"
          disabled={uploading || pending !== null}
          onClick={(event) => {
            event.stopPropagation()
            fileInputRef.current?.click()
          }}
        >
          {uploading ? '导入中…' : '上传文件夹'}
        </button>
        <button
          type="button"
          className="devstudio-config-reset"
          disabled={uploading || pending !== null}
          onClick={(event) => {
            event.stopPropagation()
            void load()
          }}
        >
          {catalog.status === 'loading' ? '刷新中…' : '刷新列表'}
        </button>
      </summary>
      <div className="devstudio-config-advanced-body">
        <p className="devstudio-config-hint">
          内置 skill（如有）随插件分发且只读；上传的 skill 由插件托管，可编辑或删除。启停会立即写入配置并持久化。
        </p>
        <p className="devstudio-config-hint">
          上传时选择整个 skill 文件夹，文件夹内必须包含 <code>SKILL.md</code>；其余脚本、模板和参考资料会按原目录结构保留。
          frontmatter 必填 <code>name</code>（小写字母、数字、连字符）和非空 <code>description</code>，校验不通过不会写入任何文件。
        </p>

        {catalog.status === 'loading' ? (
          <div className="devstudio-config-notice">正在读取 skill 目录…</div>
        ) : null}
        {catalog.status === 'error' ? (
          <div className="devstudio-config-error">无法读取 skill 目录，请确认插件已正常加载。</div>
        ) : null}
        {catalog.status === 'ready' && skills.length === 0 ? (
          <div className="devstudio-config-skill-empty">
            <div className="devstudio-config-skill-empty-title">还没有 skill</div>
            <div>插件当前未内置 skill。点击「上传文件夹」选择一个包含 SKILL.md 的 skill 文件夹。</div>
          </div>
        ) : null}

        {uploadErrors.length > 0 ? (
          <div className="devstudio-config-error devstudio-config-skill-errors">
            <strong>以下文件未导入：</strong>
            <ul>
              {uploadErrors.map((item, index) => (
                <li key={`${item.filename}:${index}`}>
                  <code>{item.filename}</code>：{item.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {conflict ? (
          <div className="devstudio-config-skill-conflict">
            <div>
              以下 skill 已存在：<strong>{conflict.items.map((item) => item.name).join('、')}</strong>。
              覆盖会整目录替换托管文件，旧文件不会残留；同名内置 skill 会被托管版本遮蔽，但仍保持只读。
            </div>
            <div className="devstudio-config-skill-conflict-actions">
              <button type="button" className="devstudio-config-save" disabled={uploading} onClick={() => void sendUpload(conflict.files, 'overwrite')}>
                覆盖
              </button>
              <button type="button" className="devstudio-config-reset" disabled={uploading} onClick={() => void sendUpload(conflict.files, 'skip')}>
                跳过同名
              </button>
              <button type="button" className="devstudio-config-reset" disabled={uploading} onClick={() => setConflict(null)}>
                取消
              </button>
            </div>
          </div>
        ) : null}

        <ul className="devstudio-config-skills">
          {skills.map((skill) => {
            const key = skillKey(skill)
            const enabled = !disabledNames.includes(skill.name)
            const state = enabled
              ? { tone: 'on', text: '已启用' }
              : { tone: 'off', text: '已停用' }
            const expanded = openKey === key
            return (
              <li key={key} className={enabled ? 'devstudio-config-skill' : 'devstudio-config-skill is-off'}>
                <div className="devstudio-config-skill-head">
                  <span className="devstudio-config-skill-name">{skill.name}</span>
                  <span className={`devstudio-config-skill-state is-${state.tone}`}>{state.text}</span>
                  <span className="devstudio-config-skill-source">
                    来源：{sourceLabel(skill.source)}{skill.readonly ? '（只读）' : ''}
                  </span>
                  <span className="devstudio-spacer" />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`${enabled ? '停用' : '启用'} ${skill.name}`}
                    className={enabled ? 'devstudio-config-switch is-on' : 'devstudio-config-switch'}
                    disabled={busy || pending !== null || uploading || !snapshot.writable}
                    onClick={() => void toggle(skill)}
                  >
                    {pending === skill.name ? '保存中…' : enabled ? '停用' : '启用'}
                  </button>
                </div>
                <div className="devstudio-config-skill-desc">{skill.description}</div>
                {skill.whenToUse ? (
                  <div className="devstudio-config-skill-when">何时使用：{skill.whenToUse}</div>
                ) : null}
                <div className="devstudio-config-skill-meta">{skill.path}</div>
                {skill.files.length > 0 ? (
                  <details className="devstudio-config-skill-files">
                    <summary>附带文件 {skill.files.length} 个</summary>
                    <ul>
                      {skill.files.map((file) => (
                        <li key={file.path}>
                          <code>{file.path}</code>
                          <span>{formatFileSize(file.size)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <div className="devstudio-config-skill-when">仅 SKILL.md，无附带文件</div>
                )}
                <div className="devstudio-config-skill-actions">
                  <button
                    type="button"
                    className="devstudio-config-reset"
                    aria-expanded={expanded}
                    onClick={() => setOpenKey(expanded ? null : key)}
                  >
                    {expanded ? '收起正文' : '查看全文'}
                  </button>
                  <button type="button" className="devstudio-config-reset" onClick={() => void copyDocument(skill)}>
                    {copied === key ? '已复制' : '复制全文'}
                  </button>
                  {skill.editable ? (
                    <button
                      type="button"
                      className="devstudio-config-reset"
                      onClick={() => {
                        setEditor({ key, name: skill.name, content: skill.document })
                        setEditorError(null)
                        setOpenKey(null)
                      }}
                    >
                      编辑
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="devstudio-config-reset devstudio-config-skill-delete"
                    disabled={!skill.deletable || deleting}
                    title={skill.deletable ? `删除 ${skill.name}` : '插件内置 skill 只读，不能删除'}
                    onClick={() => setDeleteTarget(skill)}
                  >
                    删除
                  </button>
                  {skill.readonly ? <span className="devstudio-config-hint">内置只读</span> : null}
                  {!enabled ? <span className="devstudio-config-hint">停用后模型无法发现或加载该 skill。</span> : null}
                </div>
                {deleteTarget !== null && skillKey(deleteTarget) === key ? (
                  <div className="devstudio-config-skill-confirm">
                    <span>
                      确认删除 <strong>{deleteTarget.name}</strong>？托管文件会被移除，模型目录会立即同步。
                    </span>
                    <button type="button" className="devstudio-config-save devstudio-config-skill-delete" disabled={deleting} onClick={() => void removeSkill()}>
                      {deleting ? '删除中…' : '确认删除'}
                    </button>
                    <button type="button" className="devstudio-config-reset" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                      取消
                    </button>
                  </div>
                ) : null}
                {editor !== null && editor.key === key ? (
                  <div className="devstudio-config-skill-edit">
                    <textarea
                      className="devstudio-config-skill-editor"
                      value={editor.content}
                      spellCheck={false}
                      onChange={(event) => setEditor({ ...editor, content: event.target.value })}
                    />
                    {editorError ? <div className="devstudio-config-error">{editorError}</div> : null}
                    <div className="devstudio-config-skill-edit-actions">
                      <button type="button" className="devstudio-config-save" disabled={savingEdit} onClick={() => void saveEdit()}>
                        {savingEdit ? '保存中…' : '保存'}
                      </button>
                      <button type="button" className="devstudio-config-reset" disabled={savingEdit} onClick={() => setEditor(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                ) : expanded ? (
                  <pre className="devstudio-config-skill-body" tabIndex={0}>{skill.document || '（正文为空）'}</pre>
                ) : null}
              </li>
            )
          })}
        </ul>
      </div>
    </details>
  )
}

function CredentialLine({
  credential,
}: {
  credential:
    | { status: 'loading' }
    | { status: 'ready'; configured: boolean; writable: boolean; source?: string }
    | { status: 'error' }
    | null
}) {
  if (!credential) return null
  if (credential.status === 'loading') {
    return <div className="devstudio-config-credential">正在检查凭据…</div>
  }
  if (credential.status === 'error') {
    return <div className="devstudio-config-credential">无法检查凭据状态。</div>
  }
  const source = credential.source === 'env'
    ? '来源：环境变量'
    : credential.source === 'file'
      ? '来源：本地凭据库'
      : credential.source
        ? `来源：${credential.source}`
        : undefined
  return (
    <div className="devstudio-config-credential">
      <span className={credential.configured ? 'devstudio-config-badge-ok' : 'devstudio-config-badge-warn'}>
        {credential.configured ? '凭据已配置' : '凭据未配置'}
      </span>
      {source ? <span>{source}</span> : null}
      {credential.configured && !credential.writable ? <span>（只读）</span> : null}
    </div>
  )
}

function buildDraft(value: JsonRecord | undefined): JsonRecord {
  const root = value ?? {}
  const coding = { ...DEFAULTS.coding, ...asRecord(root.coding) }
  return {
    ...root,
    coding: { ...coding, actionWhitelist: toListText(coding.actionWhitelist) },
    cache: { ...DEFAULTS.cache, ...asRecord(root.cache) },
    templates: templateDraftMap(root.templates),
  }
}

/** Editable copy of the template map; ignores malformed rows but keeps blanks. */
function templateDraftMap(value: unknown): InstructionTemplateMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return defaultInstructionTemplates()
  }
  const result: InstructionTemplateMap = {}
  for (const [rawType, rawList] of Object.entries(value)) {
    const type = rawType.trim()
    if (!type || !Array.isArray(rawList)) continue
    result[type] = rawList.map((entry) => {
      const record = asRecord(entry)
      return {
        label: typeof record.label === 'string' ? record.label : '',
        text: typeof record.text === 'string' ? record.text : '',
      }
    })
  }
  return Object.keys(result).length > 0 ? result : defaultInstructionTemplates()
}

/** Strip blank rows before writing; validation has already rejected them. */
function normalizeTemplateDraft(value: unknown): InstructionTemplateMap {
  const source = templateDraftMap(value)
  const result: InstructionTemplateMap = {}
  for (const [type, list] of Object.entries(source)) {
    result[type] = list.flatMap((item) => {
      const label = item.label.trim()
      const text = item.text.trim()
      return label && text ? [{ label, text }] : []
    })
  }
  return result
}

function sameTemplateMap(left: InstructionTemplateMap, right: InstructionTemplateMap): boolean {
  const stable = (map: InstructionTemplateMap) =>
    JSON.stringify(
      Object.keys(map)
        .sort()
        .map((type) => [type, (map[type] ?? []).map((item) => [item.label, item.text])]),
    )
  return stable(left) === stable(right)
}

function findTemplateError(map: InstructionTemplateMap): string | undefined {
  const invalid = Object.values(map).some((list) =>
    list.some((item) => item.label.trim() === '' || item.text.trim() === ''),
  )
  return invalid ? '每个模板的名称和内容都不能为空；留空的行请删除。' : undefined
}

/** Human-readable field names for the errors raised by one save attempt. */
function errorLabels(errors: Record<string, string>): string {
  return Object.keys(errors)
    .map((key) => {
      if (key === USERNAME_ERROR) return '令牌用户名'
      if (key === TOKEN_ERROR) return '访问令牌'
      if (key === TEMPLATE_ERROR) return '指令模板'
      return FIELD_LABELS.get(key) ?? key
    })
    .join('、')
}

/**
 * Write through the Host Remote namespace when it is available so a refusal
 * keeps its code and message; fall back to the shared form for older hosts.
 */
async function mutateWithDetails(
  form: ConfigFormLike,
  ops: PathOp[],
  expectedRevision?: number,
): Promise<SettingsWriteResult> {
  if (form.mutateDetailed !== undefined) {
    return form.mutateDetailed(ops, expectedRevision)
  }
  const accepted = await form.mutate(ops, expectedRevision)
  return accepted
    ? { ok: true }
    : {
        ok: false,
        error: {
          code: 'settings/rejected',
          message: '当前宿主没有返回拒绝原因。若设置已在别处修改，请刷新页面后重试。',
        },
      }
}

function validateDraft(draft: JsonRecord, unsupported: ReadonlySet<string> = new Set()): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of FIELDS) {
    const key = field.path.join('.')
    if (unsupported.has(key)) continue
    const value = getPath(draft, field.path)
    if (field.kind === 'number') {
      const number = Number(value)
      if (!Number.isSafeInteger(number) || number < (field.min ?? 1) || number > (field.max ?? Number.MAX_SAFE_INTEGER)) {
        errors[key] = `请输入 ${field.min ?? 1}–${field.max ?? Number.MAX_SAFE_INTEGER} 的整数。`
      }
      continue
    }
    if (field.kind === 'list') {
      const actions = toListArray(value)
      if (actions.length === 0) {
        errors[key] = '至少保留一个 Action。'
      } else {
        const invalid = actions.find(
          (action) => action !== ACTION_WHITELIST_WILDCARD && !isValidActionName(action),
        )
        if (invalid) errors[key] = `${invalid} 不是合法的 Action 名称。`
      }
      continue
    }
    if (key === 'coding.team') {
      if (typeof value !== 'string') errors[key] = '请输入团队名称。'
      continue
    }
    // Empty gitRoot is meaningful: auto-pick the session workspace or the
    // user-directory default. Anything filled in must be absolute — relative
    // values are rejected instead of being resolved against another base.
    if (key === 'coding.gitRoot') {
      const text = typeof value === 'string' ? value.trim() : ''
      if (text && !isAbsolutePath(text)) {
        errors[key] = '请填绝对路径：Windows 带盘符（如 C:\\repos），macOS/Linux 以 / 开头（如 /Users/me/repos）。'
      }
      continue
    }
    if (typeof value !== 'string' || value.trim() === '') {
      errors[key] = '不能为空。'
      continue
    }
    if (field.kind === 'select' && !field.options?.some((option) => option.value === value)) {
      errors[key] = '请选择有效值。'
    }
  }

  const team = String(getPath(draft, ['coding', 'team']) ?? '').trim()
  const gateway = String(getPath(draft, ['coding', 'gateway']) ?? '').trim()
  const tokenRef = String(getPath(draft, ['coding', 'tokenRef']) ?? '').trim()
  const mode = String(getPath(draft, ['coding', 'mode']) ?? 'mock')
  if (!/^https?:\/\//i.test(gateway)) {
    errors['coding.gateway'] = '网关地址必须以 http:// 或 https:// 开头。'
  }
  if (mode === 'real' && gateway.includes('{team}') && !team) {
    errors['coding.team'] = '真实模式且网关包含 {team} 时，团队不能为空。'
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenRef)) {
    errors['coding.tokenRef'] = '凭据名称必须是 POSIX 标识符。'
  }
  if (mode === 'real' && !tokenRef) {
    errors['coding.tokenRef'] = '真实模式需要凭据引用。'
  }
  return errors
}

/** Windows drive/UNC path or a POSIX root; relative values are not accepted. */
function isAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\') || value.startsWith('/')
}

function normalizeFieldValue(field: FieldDef, value: unknown): unknown {
  if (field.kind === 'number') return Number(value)
  if (field.kind === 'list') return toListArray(value)
  return String(value ?? '')
}

function sameValue(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || String(left) === String(right)
}

function sameList(left: unknown, right: unknown): boolean {
  const a = toListArray(left)
  const b = toListArray(right)
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function toListText(value: unknown): string {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join('\n')
  return typeof value === 'string' ? value : ''
}

function toListArray(value: unknown): string[] {
  const items = Array.isArray(value)
    ? value
    : String(value ?? '').split(/[\n,]+/)
  const seen = new Set<string>()
  const output: string[] = []
  for (const item of items) {
    if (typeof item !== 'string') continue
    const action = item.trim()
    if (!action || seen.has(action)) continue
    seen.add(action)
    output.push(action)
  }
  return output
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {}
}

function getPath(root: unknown, path: string[]): unknown {
  let current: unknown = root
  for (const key of path) {
    const record = asRecord(current)
    current = record[key]
  }
  return current
}

function setPath(root: JsonRecord, path: string[], value: unknown): JsonRecord {
  const [key, ...rest] = path
  if (!key) return root
  return {
    ...root,
    [key]: rest.length > 0 ? setPath(asRecord(root[key]), rest, value) : value,
  }
}

function hasPath(root: unknown, path: string[]): boolean {
  let current: unknown = root
  for (const key of path) {
    if (!current || typeof current !== 'object' || !(key in (current as object))) return false
    current = (current as JsonRecord)[key]
  }
  return current !== undefined
}
