import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { DEFAULT_ACTION_WHITELIST, isValidActionName } from '../actions.js'
import { api, type BundledSkillView, type SkillCatalogView } from './api.js'
import { configCss } from './styles.js'

type JsonRecord = Record<string, unknown>

interface PathOp {
  op: 'set' | 'unset'
  path: string[]
  value?: unknown
}

interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value?: JsonRecord
  base?: unknown
  user?: unknown
  revision?: number
  writable: boolean
}

interface ConfigFormLike {
  getSnapshot(): ConfigFormSnapshot
  subscribe(listener: () => void): () => void
  mutate(ops: PathOp[], expectedRevision?: number): Promise<boolean>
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

const DEFAULTS = {
  coding: {
    mode: 'mock',
    gateway: 'https://{team}.coding.net/open-api',
    team: '',
    authMode: 'token',
    tokenRef: 'CODING_ACCESS_TOKEN',
    pageSize: 50,
    maxPages: 10,
    timeoutMs: 15_000,
    actionWhitelist: DEFAULT_ACTION_WHITELIST.join('\n'),
    maxResultChars: 100_000,
  },
  cache: {
    projectsTtlMs: 600_000,
    iterationsTtlMs: 300_000,
    issuesTtlMs: 120_000,
    detailTtlMs: 60_000,
    relationsTtlMs: 300_000,
  },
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
    placeholder: 'https://{team}.coding.net/open-api',
    hint: '私有部署或自定义域名填完整 API 根地址，例如 https://coding.example.com/open-api。',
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
    hint: '每行一个 CODING Action；白名单外的 Action 会被直接拒绝，不会发出请求。',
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

const CONNECTION_FIELDS = FIELDS.filter((field) =>
  ['coding.mode', 'coding.team', 'coding.gateway', 'coding.authMode', 'coding.tokenRef'].includes(
    field.path.join('.'),
  ),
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
  const [tokenBusy, setTokenBusy] = useState(false)
  const [keepOldToken, setKeepOldToken] = useState(true)
  const [credential, setCredential] = useState<
    | { status: 'loading' }
    | { status: 'ready'; configured: boolean; writable: boolean; source?: string }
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
  const refreshCredential = (ref: string) => {
    if (!ref.trim()) {
      setCredential(null)
      return Promise.resolve()
    }
    setCredential({ status: 'loading' })
    return api
      .credentialStatus(ref.trim())
      .then((result) => {
        setCredential({
          status: 'ready',
          configured: result.data.configured,
          writable: result.data.writable,
          ...(result.data.source ? { source: result.data.source } : {}),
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
            setCredential({
              status: 'ready',
              configured: result.data.configured,
              writable: result.data.writable,
              ...(result.data.source ? { source: result.data.source } : {}),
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

  const setField = (path: string[], value: unknown) => {
    const key = path.join('.')
    setDraft((current) => setPath(current, path, value))
    setDirty(true)
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    setResetKeys((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
    setNotice(null)
  }

  const resetField = (field: FieldDef) => {
    const key = field.path.join('.')
    const inherited = getPath(snapshot.base, field.path) ?? getPath(DEFAULTS, field.path)
    setDraft((current) =>
      setPath(current, field.path, field.kind === 'list' ? toListText(inherited) : inherited),
    )
    setDirty(true)
    setResetKeys((current) => new Set(current).add(key))
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    setNotice(null)
  }

  const discard = () => {
    setDraft(buildDraft(snapshot.value))
    setDirty(false)
    setResetKeys(new Set())
    setErrors({})
    setTokenDraft('')
    setKeepOldToken(true)
    setNotice(null)
  }

  const save = async () => {
    const hasTokenChange = tokenDraft.trim().length > 0
    const clearOldRef = renamingTokenRef && !keepOldToken
    if (disabled || (!dirty && !hasTokenChange && !clearOldRef)) return
    const nextErrors = validateDraft(draft)
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      setNotice({ kind: 'error', text: '请先修正标红的字段。' })
      return
    }
    const ops: PathOp[] = []
    for (const field of FIELDS) {
      const key = field.path.join('.')
      if (resetKeys.has(key)) {
        ops.push({ op: 'unset', path: field.path })
        continue
      }
      const next = normalizeFieldValue(field, getPath(draft, field.path))
      const current = getPath(snapshot.value, field.path)
      const changed = field.kind === 'list' ? !sameList(next, current) : !sameValue(next, current)
      if (changed) {
        ops.push({ op: 'set', path: field.path, value: next })
      }
    }
    if (ops.length === 0 && !hasTokenChange && !clearOldRef) {
      setDirty(false)
      setNotice({ kind: 'ok', text: '没有需要保存的修改。' })
      return
    }

    const nextMode = String(getPath(draft, ['coding', 'mode']) ?? 'mock')
    const nextRef = currentTokenRef.trim()
    const oldRef = savedTokenRef.trim()
    let configSaved = false
    setSaving(true)
    setNotice(null)
    try {
      if (ops.length > 0) {
        const accepted = await form.mutate(ops, snapshot.revision)
        if (!accepted) {
          setNotice({ kind: 'error', text: '部署没有接受这些值，已保留草稿供你修改。' })
          return
        }
        configSaved = true
        setDirty(false)
        setResetKeys(new Set())
      }

      if (hasTokenChange) {
        await api.setCredential(nextRef, tokenDraft)
        setTokenDraft('')
        await refreshCredential(nextRef)
      }
      if (clearOldRef && oldRef) {
        const cleared = await api.clearCredential(oldRef)
        if (cleared.data.configured) {
          setNotice({ kind: 'error', text: `原引用 ${oldRef} 仍由环境变量提供，无法从本地凭据库清除。` })
        }
      }
      if (renamingTokenRef && !hasTokenChange) {
        await refreshCredential(nextRef)
        setNotice({
          kind: 'error',
          text: `凭据引用已改为 ${nextRef}，但已有令牌不会回显；请为新引用输入访问令牌。`,
        })
      } else {
        setNotice({ kind: 'ok', text: configSaved ? '已保存。' : '令牌已保存。' })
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
      const prefix = configSaved ? '配置已保存，但令牌操作失败：' : '保存失败：'
      setNotice({ kind: 'error', text: `${prefix}${String((error as Error)?.message ?? error)}` })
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
      })
      setTokenDraft('')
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
              disabled={disabled}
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
            disabled={disabled}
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
            disabled={disabled}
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
            disabled={disabled}
            onChange={(event) => setField(field.path, event.target.value)}
          />
        )}
        {field.hint ? <div className="devstudio-config-hint">{field.hint}</div> : null}
        {key === 'coding.tokenRef' ? (
          <div className="devstudio-config-token">
            <CredentialLine credential={credential} />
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
                setNotice(null)
              }}
            />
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
          disabled={disabled || (!dirty && !tokenDraft.trim() && !(renamingTokenRef && !keepOldToken))}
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
          <span className={notice.kind === 'ok' ? 'devstudio-config-success' : 'devstudio-config-error'}>
            {notice.text}
          </span>
        ) : null}
      </div>
    </div>
  )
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
  const [openName, setOpenName] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)

  const disabledNames = useMemo(() => {
    const value = getPath(snapshot.value, ['skills', 'disabled'])
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }, [snapshot.value])

  const load = useCallback(async () => {
    try {
      const result = await api.skills()
      setCatalog({ status: 'ready', value: result.data })
    } catch {
      setCatalog({ status: 'error' })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = async (skill: BundledSkillView) => {
    if (busy || pending !== null || !snapshot.writable) return
    const enabled = !disabledNames.includes(skill.name)
    const next = enabled
      ? [...disabledNames, skill.name]
      : disabledNames.filter((name) => name !== skill.name)
    setPending(skill.name)
    onNotice(null)
    try {
      const accepted = await form.mutate(
        next.length === 0
          ? [{ op: 'unset', path: ['skills', 'disabled'] }]
          : [{ op: 'set', path: ['skills', 'disabled'], value: next }],
        snapshot.revision,
      )
      if (!accepted) {
        onNotice({ kind: 'error', text: '部署没有接受这次 Skill 更改，请重试。' })
        return
      }
      onNotice({
        kind: 'ok',
        text: enabled
          ? `已停用 ${skill.name}，模型目录将不再包含它。`
          : `已启用 ${skill.name}，模型目录会重新包含它。`,
      })
      window.setTimeout(() => { void load() }, 250)
    } catch (error) {
      onNotice({ kind: 'error', text: `Skill 状态保存失败：${String((error as Error)?.message ?? error)}` })
    } finally {
      setPending(null)
    }
  }

  const skills = catalog.value?.skills ?? []
  const globalRoot = catalog.value?.globalRoot ?? '~/.dsh/skills'
  const bundledRoot = catalog.value?.root ?? '（插件包内 skills/ 目录）'

  return (
    <section className="devstudio-config-section">
      <div className="devstudio-config-title-row">
        <h3 className="devstudio-config-title">Skills</h3>
        <button
          type="button"
          className="devstudio-config-reset"
          disabled={pending !== null}
          onClick={() => void load()}
        >
          {catalog.status === 'loading' ? '扫描中…' : '重新扫描'}
        </button>
      </div>
      <p className="devstudio-config-hint">
        插件自带的 skill 随插件一起分发；停用或卸载插件后，模型目录里不会再有它们。
        这里的开关会立即写入插件配置并持久化。
      </p>

      {catalog.status === 'loading' ? (
        <div className="devstudio-config-notice">正在读取插件自带的 skill…</div>
      ) : null}
      {catalog.status === 'error' ? (
        <div className="devstudio-config-error">无法读取 skill 目录，请确认插件已正常加载。</div>
      ) : null}
      {catalog.status === 'ready' && skills.length === 0 ? (
        <div className="devstudio-config-notice">
          插件包里还没有 skill。把 <code>SKILL.md</code> 放进 {bundledRoot} 后重新扫描即可。
        </div>
      ) : null}

      <ul className="devstudio-config-skills">
        {skills.map((skill) => {
          const enabled = !disabledNames.includes(skill.name)
          const activeSource = skill.active?.source
          const overridden = enabled && activeSource !== undefined && activeSource !== 'bundled'
          const state = !enabled
            ? { tone: 'off', text: '已停用' }
            : overridden
              ? { tone: 'warn', text: '被同名 skill 覆盖' }
              : skill.active
                ? { tone: 'on', text: '模型目录可见' }
                : { tone: 'warn', text: '未进入模型目录' }
          const expanded = openName === skill.name
          return (
            <li key={skill.name} className={enabled ? 'devstudio-config-skill' : 'devstudio-config-skill is-off'}>
              <div className="devstudio-config-skill-head">
                <span className="devstudio-config-skill-name">{skill.name}</span>
                <span className={`devstudio-config-skill-state is-${state.tone}`}>{state.text}</span>
                <span className="devstudio-config-skill-source">来源：{activeSource ?? 'bundled'}</span>
                <span className="devstudio-spacer" />
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${enabled ? '停用' : '启用'} ${skill.name}`}
                  className={enabled ? 'devstudio-config-switch is-on' : 'devstudio-config-switch'}
                  disabled={busy || pending !== null || !snapshot.writable}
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
              <div className="devstudio-config-skill-actions">
                <button
                  type="button"
                  className="devstudio-config-reset"
                  aria-expanded={expanded}
                  onClick={() => setOpenName(expanded ? null : skill.name)}
                >
                  {expanded ? '收起正文' : '预览正文'}
                </button>
                {!enabled ? <span className="devstudio-config-hint">停用后模型无法发现或加载该 skill。</span> : null}
                {overridden ? (
                  <span className="devstudio-config-hint">
                    当前生效的是 {activeSource} 的同名 skill（用户目录优先级高于插件内置）。
                  </span>
                ) : null}
              </div>
              {expanded ? (
                <pre className="devstudio-config-skill-body">{skill.content || '（正文为空）'}</pre>
              ) : null}
            </li>
          )
        })}
      </ul>

      <details className="devstudio-config-skill-help">
        <summary>如何添加自己的 skill</summary>
        <ol className="devstudio-config-skill-help-list">
          <li>
            在用户目录 <code>{globalRoot}</code> 下新建目录，写入 <code>SKILL.md</code>：
            <code>{`${globalRoot}/my-skill/SKILL.md`}</code>（也支持直接放 <code>{`${globalRoot}/my-skill.md`}</code>）。
          </li>
          <li>
            frontmatter 必填 <code>name</code> 与 <code>description</code>；<code>name</code> 只能是小写字母、
            数字和连字符（kebab-case），建议与目录同名。
          </li>
          <li>
            可选 <code>whenToUse</code> 补充触发说明。用户目录的 rank 是 400，插件内置是 600，
            所以同名 skill 会覆盖插件自带的版本；插件停用或卸载不会影响用户目录里的 skill。
          </li>
        </ol>
        <pre className="devstudio-config-skill-body">{`---
name: my-skill
description: 一句话说明这个 skill 解决什么问题。
whenToUse: 当用户需要……时使用。
---

# 步骤

1. 先读取相关上下文。
2. 按团队约定产出结果。`}</pre>
      </details>
    </section>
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
  }
}

function validateDraft(draft: JsonRecord): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of FIELDS) {
    const key = field.path.join('.')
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
        const invalid = actions.find((action) => !isValidActionName(action))
        if (invalid) errors[key] = `${invalid} 不是合法的 Action 名称。`
      }
      continue
    }
    if (key === 'coding.team') {
      if (typeof value !== 'string') errors[key] = '请输入团队名称。'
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
