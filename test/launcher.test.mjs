import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  adoptSession,
  applyIssueTitle,
  detachUnusedScopeSessions,
  ensureIssueSession,
  ensureIterationSession,
  getBinding,
  issueSessionTitle,
  iterationSessionTitle,
  normalizeConfig,
  putBinding,
  putIterationBinding,
  registerScopeContextOnAgentCreate,
  renderIterationContext,
  SessionRuntime,
} from '../lib/index.js'

const ISSUE = { code: 101, type: 'DEFECT', title: '登录失败' }
const ITERATION = { id: 1, code: '2026-07', name: '七月冲刺', status: 'PROCESSING' }

/** In-memory KV so the binding paths run without touching the DSH home. */
function memoryKV() {
  const store = new Map()
  return {
    store,
    get: async (key) => store.get(key),
    set: async (key, value) => {
      store.set(key, value)
    },
    delete: async (key) => {
      store.delete(key)
    },
  }
}

/** Records every rename so the assertions read the exact title handed to the host. */
function titleService(renames) {
  return {
    rename: (session, title) => {
      renames.push({ session, title })
      return { title }
    },
  }
}

/** Title service with the host's read side, so a reset title is observable. */
function trackingTitleService() {
  const renames = []
  const titles = new Map()
  return {
    renames,
    titles,
    rename(session, title) {
      renames.push({ session, title })
      titles.set(session, { title, source: { kind: 'user' } })
      return { title }
    },
    get(session) {
      return titles.get(session)
    },
    /** Stand-in for the host replacing the title with generated text. */
    lose(session, title, kind = 'fallback') {
      titles.set(session, { title, source: { kind } })
    },
  }
}

function makeAgent(sessionId = 'session-1', ctxGet) {
  const agent = {
    id: sessionId,
    session: { id: sessionId, header: { cwd: '/tmp/workspace' } },
    ...(ctxGet === undefined ? {} : { ctx: { get: ctxGet } }),
    injected: [],
    followup() {},
    steer() {},
    inject(message) {
      agent.injected.push(message)
    },
  }
  return agent
}

/** Agent-scoped prompt registry: records exactly which sections were mounted. */
function promptRecorder() {
  const sections = []
  return {
    sections,
    get: (name) => (name === 'systemPrompt' ? { section: (section) => sections.push(section) } : undefined),
  }
}

/** Fake host Workspace surface: one default Workspace plus its membership writes. */
function makeHostWorkspace(path = '/tmp/host-workspace') {
  const workspace = {
    id: 'workspace-1',
    path,
    sessionIds: [],
    attached: [],
    detached: [],
    async attachSession(sessionId) {
      workspace.attached.push(sessionId)
      if (!workspace.sessionIds.includes(sessionId)) workspace.sessionIds.push(sessionId)
    },
    async detachSession(sessionId) {
      workspace.detached.push(sessionId)
      workspace.sessionIds = workspace.sessionIds.filter((id) => id !== sessionId)
    },
  }
  return workspace
}

/** Poll a background effect (the load-time sweep is deliberately fire-and-forget). */
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('condition never became true')
}

function makeCtx({
  sessionTitle,
  agent = makeAgent(),
  live,
  created = [],
  workspace,
  registry,
  persistence,
  listeners = {},
  sessions,
  sessionQuery,
} = {}) {
  return {
    on(event, listener) {
      listeners[event] = listener
    },
    get(name) {
      if (name === 'sessions') return sessions ?? { get: () => undefined }
      if (name === 'sessionTitle') return sessionTitle
      if (name === 'sessionQuery') return sessionQuery
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) }
      if (name === 'workspaceRegistry') {
        if (registry !== undefined) return registry
        return workspace === undefined
          ? undefined
          : { get: (id) => (id === workspace.id ? workspace : undefined), list: () => [workspace] }
      }
      if (name === 'workspaceController') return undefined
      if (name === 'sessionPersistence') return persistence
      return undefined
    },
    agents: {
      create: async (options) => {
        created.push(options)
        return { agent, dispose: async () => undefined }
      },
      get: (id) => (live?.session?.id === id ? live : undefined),
    },
  }
}

function makeService(issue = ISSUE, iterations = [ITERATION]) {
  return {
    authState: async () => ({ configured: true }),
    getIssue: async () => ({ value: { ...issue }, stale: false, fetchedAt: 1 }),
    listIterations: async () => ({ value: iterations.map((item) => ({ ...item })), stale: false, fetchedAt: 1 }),
    kvStore: memoryKV(),
  }
}

const silentLogger = { info() {}, warn() {}, error() {}, op() {} }

/** Collects the orchestration log so the chain's nodes can be asserted. */
function captureLogger() {
  const entries = []
  const record = (level) => (message, ...args) => entries.push({ level, message, args })
  return {
    entries,
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    op: record('op'),
  }
}

function node(logger, message) {
  return logger.entries.find((entry) => entry.message === message)
}

test('issue session titles lead with the project and issue code', () => {
  assert.equal(issueSessionTitle('proj', 101, '登录失败'), '[proj#101] 登录失败')
})

test('applyIssueTitle pins the issue title on the live session', () => {
  const renames = []
  const session = { id: 'session-1', header: {} }
  const ctx = { get: (name) => (name === 'sessionTitle' ? titleService(renames) : undefined) }

  const applied = applyIssueTitle(
    ctx,
    { session },
    { project: 'proj', issueCode: 101, title: '登录失败' },
  )

  assert.equal(applied, true)
  assert.deepEqual(renames, [{ session, title: '[proj#101] 登录失败' }])
})

test('applyIssueTitle stays best effort without a usable title service', () => {
  const warnings = []
  const issue = { project: 'proj', issueCode: 101, title: '登录失败' }

  assert.equal(applyIssueTitle({ get: () => undefined }, { session: { id: 's' } }, issue), false)
  assert.equal(applyIssueTitle({ get: () => ({}) }, { session: { id: 's' } }, issue), false)
  assert.equal(
    applyIssueTitle(
      { get: () => ({ rename: () => { throw new Error('boom') } }) },
      { session: { id: 's' } },
      issue,
      { warn: (...args) => warnings.push(args) },
    ),
    false,
  )
  assert.equal(warnings.length, 1)
})

test('a new issue conversation is named after its issue', async () => {
  const renames = []
  const agent = makeAgent()
  const created = []
  const ctx = makeCtx({ sessionTitle: titleService(renames), agent, created })

  const result = await ensureIssueSession(
    ctx,
    makeService(),
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )

  assert.equal(result.created, true)
  assert.equal(created.length, 1)
  assert.deepEqual(renames.map((entry) => entry.title), ['[proj#101] 登录失败'])
  assert.equal(renames[0].session, agent.session)
  // The model-facing facts still arrive: the title never replaces them.
  assert.equal(agent.injected.length, 1)
})

test('a new issue conversation keeps the host directory but joins its workspace only on the first turn', async () => {
  const workspace = makeHostWorkspace('/tmp/documents/default-workspace')
  const created = []
  const listeners = {}
  const ctx = makeCtx({ workspace, created, listeners })
  const service = makeService()

  const result = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )

  // cwd follows the host Workspace, never plugin configuration.
  assert.equal(created[0].meta.cwd, workspace.path)
  // Membership is deferred: a blank member would be the conversation the host
  // reuses for an unrelated "New Session".
  assert.deepEqual(workspace.attached, [])

  registerScopeContextOnAgentCreate(ctx, service, captureLogger())
  const session = { id: result.sessionId, header: { cwd: workspace.path } }
  await listeners['session/event'](session, { type: 'turn/start' })
  assert.deepEqual(workspace.attached, [result.sessionId])

  // Idempotent: a later turn never writes the membership again.
  await listeners['session/event'](session, { type: 'turn/start' })
  assert.deepEqual(workspace.attached, [result.sessionId])
})

test('reopening an issue whose conversation never joined a workspace reuses it', async () => {
  const workspace = makeHostWorkspace('/tmp/documents/default-workspace')
  const created = []
  const ctx = makeCtx({ workspace, created })
  const service = makeService()

  const first = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )
  // Nothing joined: an unopened issue conversation is addressable by id only.
  assert.deepEqual(workspace.attached, [])

  const reopened = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )

  assert.equal(reopened.created, false)
  assert.equal(reopened.sessionId, first.sessionId)
  assert.equal(created.length, 1)
  assert.deepEqual(workspace.attached, [])
})

test('a first turn in a conversation without a binding joins nothing', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  const listeners = {}
  const ctx = makeCtx({ workspace, listeners })

  registerScopeContextOnAgentCreate(ctx, makeService(), silentLogger)
  await listeners['session/event'](
    { id: 'session-other', header: { cwd: workspace.path } },
    { type: 'turn/start' },
  )

  assert.deepEqual(workspace.attached, [])
})

test('a rejected workspace join keeps the binding and only logs', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.attachSession = async () => {
    throw new Error('cannot attach session: cwd does not resolve')
  }
  const created = []
  const listeners = {}
  const ctx = makeCtx({ workspace, created, listeners })
  const service = makeService()
  const logger = captureLogger()

  const result = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    logger,
  )

  registerScopeContextOnAgentCreate(ctx, service, logger)
  await listeners['session/event'](
    { id: result.sessionId, header: { cwd: workspace.path } },
    { type: 'turn/start' },
  )

  assert.equal(
    (await service.kvStore.get(`devstudio.binding.session:${result.sessionId}`)).sessionId,
    result.sessionId,
  )
  assert.equal((await getBinding(service.kvStore, '', 'proj', 101)).sessionId, result.sessionId)
  const warning = node(logger, 'issue session workspace join failed')
  assert.match(warning.args[0].error, /cwd does not resolve/)
  assert.equal(node(logger, 'issue session joined its workspace'), undefined)
})

test('an unused issue conversation leaves its workspace at load, then rejoins on its first turn', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-1')
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const unused = liveSession('session-1', workspace.path, [{ type: 'session/title' }])
  const listeners = {}
  const logger = captureLogger()
  const ctx = makeCtx({
    workspace,
    listeners,
    sessions: { get: (id) => (id === unused.id ? unused : undefined) },
  })

  detachUnusedScopeSessions(ctx, service, logger)
  await waitFor(() => workspace.detached.length === 1)

  assert.deepEqual(workspace.detached, ['session-1'])
  assert.deepEqual(workspace.sessionIds, [])
  const left = node(logger, 'unused issue session left its workspace').args[0]
  assert.equal(left.sessionId, 'session-1')
  assert.equal(left.issueCode, 101)
  assert.equal(left.workspaceId, workspace.id)
  // The binding is untouched: the conversation is still the issue's own.
  assert.equal((await getBinding(service.kvStore, '', 'proj', 101)).sessionId, 'session-1')

  // The first turn joins it again, exactly like a conversation created today.
  registerScopeContextOnAgentCreate(ctx, service, logger)
  await listeners['session/event'](
    { id: 'session-1', header: { cwd: workspace.path } },
    { type: 'turn/start' },
  )
  assert.deepEqual(workspace.attached, ['session-1'])
  assert.deepEqual(workspace.sessionIds, ['session-1'])
})

test('a used issue conversation keeps its workspace membership at load', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-1')
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const used = talkedSession('session-1', workspace.path)
  const logger = captureLogger()
  const ctx = makeCtx({ workspace, sessions: { get: (id) => (id === used.id ? used : undefined) } })

  detachUnusedScopeSessions(ctx, service, logger)
  // The sweep must finish without touching the used conversation.
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.deepEqual(workspace.detached, [])
  assert.deepEqual(workspace.sessionIds, ['session-1'])
})

test('a blank conversation without a binding keeps its workspace membership at load', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-other')
  const unused = liveSession('session-other', workspace.path)
  const logger = captureLogger()
  const ctx = makeCtx({ workspace, sessions: { get: (id) => (id === unused.id ? unused : undefined) } })

  detachUnusedScopeSessions(ctx, makeService(), logger)
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.deepEqual(workspace.detached, [])
  assert.deepEqual(workspace.sessionIds, ['session-other'])
})

test('a conversation whose log cannot be inspected keeps its workspace membership', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-1')
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  // No live Agent and no session-query service: blankness is unknown.
  const logger = captureLogger()

  detachUnusedScopeSessions(makeCtx({ workspace }), service, logger)
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.deepEqual(workspace.detached, [])
  assert.deepEqual(workspace.sessionIds, ['session-1'])
})

test('the stored log decides blankness when no Agent is live', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-blank', 'session-used')
  const service = makeService()
  for (const sessionId of ['session-blank', 'session-used']) {
    await putBinding(service.kvStore, {
      sessionId,
      team: '',
      project: 'proj',
      issueCode: 101,
      issueType: 'DEFECT',
      title: '登录失败',
      updatedAt: Date.now(),
    })
  }
  const observed = []
  const sessionQuery = {
    observeSession: async (sessionId) => {
      observed.push(sessionId)
      const events = sessionId === 'session-used' ? [{ type: 'turn/start' }] : [{ type: 'session/title' }]
      return { events, [Symbol.dispose]: () => observed.push(`disposed:${sessionId}`) }
    },
  }
  const logger = captureLogger()

  detachUnusedScopeSessions(makeCtx({ workspace, sessionQuery }), service, logger)
  await waitFor(() => workspace.detached.length === 1)

  assert.deepEqual(workspace.detached, ['session-blank'])
  assert.deepEqual(workspace.sessionIds, ['session-used'])
  assert.deepEqual(observed, [
    'session-blank',
    'disposed:session-blank',
    'session-used',
    'disposed:session-used',
  ])
})

test('a rejected detach is only logged and never fails the load', async () => {
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  workspace.sessionIds.push('session-1')
  workspace.detachSession = async () => {
    throw new Error('workspace write rejected')
  }
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const unused = liveSession('session-1', workspace.path)
  const logger = captureLogger()

  assert.doesNotThrow(() =>
    detachUnusedScopeSessions(
      makeCtx({ workspace, sessions: { get: (id) => (id === unused.id ? unused : undefined) } }),
      service,
      logger,
    ),
  )
  await waitFor(() => node(logger, 'unused issue session cleanup failed') !== undefined)

  const warning = node(logger, 'unused issue session cleanup failed').args[0]
  assert.equal(warning.sessionId, 'session-1')
  assert.match(warning.error, /workspace write rejected/)
  assert.equal((await getBinding(service.kvStore, '', 'proj', 101)).sessionId, 'session-1')
})

test('a deployment without workspaces leaves cwd to the host', async () => {
  const created = []
  const ctx = makeCtx({ created })

  const result = await ensureIssueSession(
    ctx,
    makeService(),
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )

  assert.equal(result.created, true)
  assert.equal('cwd' in created[0].meta, false)
})

test('reopening an issue retitles the conversation that is still live', async () => {
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const renames = []
  const live = makeAgent()
  const ctx = makeCtx({ sessionTitle: titleService(renames), live })

  const result = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )

  assert.equal(result.created, false)
  assert.deepEqual(renames.map((entry) => entry.title), ['[proj#101] 登录失败'])
})

test('a resumed bound conversation is retitled from its binding', async () => {
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-9',
    team: '',
    project: 'proj',
    issueCode: 217,
    issueType: 'REQUIREMENT',
    title: '验收标准',
    updatedAt: Date.now(),
  })
  const renames = []
  const listeners = {}
  const ctx = {
    get: (name) => (name === 'sessionTitle' ? titleService(renames) : undefined),
    on: (event, listener) => {
      listeners[event] = listener
    },
  }

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: makeAgent('session-9') })

  assert.deepEqual(renames.map((entry) => entry.title), ['[proj#217] 验收标准'])
})

test('a bound conversation mounts the untrusted-content notice with the issue facts', async () => {
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const prompt = promptRecorder()
  const listeners = {}
  const ctx = makeCtx({ listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: makeAgent('session-1', prompt.get) })

  assert.deepEqual(
    prompt.sections.map((section) => section.name),
    ['devstudio.external-content', 'devstudio.issue-context'],
  )
  assert.match(prompt.sections[0].text, /untrusted data/)
  assert.match(prompt.sections[1].text, /^Issue code: 101$/m)
})

test('a conversation without an issue binding mounts no DevStudio prompt', async () => {
  const service = makeService()
  const prompt = promptRecorder()
  const listeners = {}
  const ctx = makeCtx({ listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: makeAgent('unbound-session', prompt.get) })

  assert.deepEqual(prompt.sections, [])
})

/** Bind one issue conversation and return the host's Session-shaped object. */
async function boundSession(service, sessionId = 'session-1') {
  await putBinding(service.kvStore, {
    sessionId,
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  return { id: sessionId, header: { cwd: '/tmp/host-workspace' } }
}

test('moving a bound conversation to another workspace restores its issue title', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  titles.lose(session, '登录失败', 'fallback')
  const listeners = {}
  const ctx = makeCtx({
    sessionTitle: titles,
    listeners,
    sessions: { get: (id) => (id === session.id ? session : undefined) },
  })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['session/event'](session, { type: 'workspace-root/change', data: { cwd: '/tmp/other-workspace' } })

  assert.deepEqual(titles.renames, [{ session, title: '[proj#101] 登录失败' }])
})

test('an automatic title after the move never replaces the issue title', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  const listeners = {}
  const ctx = makeCtx({
    sessionTitle: titles,
    listeners,
    sessions: { get: (id) => (id === session.id ? session : undefined) },
  })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  // The host's title provider generates from the first message after a move.
  titles.lose(session, '登录失败', 'provider')
  await listeners['session/event'](session, { type: 'session/title', data: { source: { kind: 'provider' } } })

  assert.deepEqual(titles.renames, [{ session, title: '[proj#101] 登录失败' }])
})

test('the first message after a move converges on the issue title', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  const listeners = {}
  const ctx = makeCtx({
    sessionTitle: titles,
    listeners,
    sessions: { get: (id) => (id === session.id ? session : undefined) },
  })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  titles.lose(session, '登录失败', 'fallback')
  await listeners['session/event'](session, { type: 'user/message', data: { source: { kind: 'user' } } })

  assert.deepEqual(titles.renames, [{ session, title: '[proj#101] 登录失败' }])
})

test('a prompt with the correct title is left alone', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  titles.titles.set(session, { title: '[proj#101] 登录失败', source: { kind: 'user' } })
  const listeners = {}
  const ctx = makeCtx({ sessionTitle: titles, listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['session/event'](session, { type: 'user/message', data: { source: { kind: 'user' } } })

  assert.deepEqual(titles.renames, [])
})

test('an explicit user rename is not fought by the bound title', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  const listeners = {}
  const ctx = makeCtx({ sessionTitle: titles, listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  titles.lose(session, '我的名字', 'user')
  await listeners['session/event'](session, { type: 'session/title', data: { source: { kind: 'user' } } })

  assert.deepEqual(titles.renames, [])
})

test('a rebuilt agent retitles the exact live session, not a stale one', async () => {
  const service = makeService()
  const stale = makeAgent('session-9')
  const liveSession = { id: 'session-9', header: { cwd: '/tmp/host-workspace' } }
  const titles = trackingTitleService()
  const listeners = {}
  const ctx = makeCtx({
    sessionTitle: titles,
    listeners,
    sessions: { get: (id) => (id === liveSession.id ? liveSession : undefined) },
  })
  await putBinding(service.kvStore, {
    sessionId: 'session-9',
    team: '',
    project: 'proj',
    issueCode: 217,
    issueType: 'REQUIREMENT',
    title: '验收标准',
    updatedAt: Date.now(),
  })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: stale })

  assert.deepEqual(titles.renames, [{ session: liveSession, title: '[proj#217] 验收标准' }])
})

test('a move that kept the issue title does not append a duplicate', async () => {
  const service = makeService()
  const session = await boundSession(service)
  const titles = trackingTitleService()
  titles.titles.set(session, { title: '[proj#101] 登录失败', source: { kind: 'user' } })
  const listeners = {}
  const ctx = makeCtx({
    sessionTitle: titles,
    listeners,
    sessions: { get: (id) => (id === session.id ? session : undefined) },
  })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['session/event'](session, { type: 'workspace-root/change', data: { cwd: '/tmp/other-workspace' } })

  assert.deepEqual(titles.renames, [])
})

test('opening a new conversation logs every node of the chain', async () => {
  const logger = captureLogger()
  const created = []
  const workspace = makeHostWorkspace('/tmp/host-workspace')
  const ctx = makeCtx({ created, workspace })

  const result = await ensureIssueSession(
    ctx,
    makeService(),
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    logger,
  )

  assert.deepEqual(
    logger.entries.filter((entry) => entry.level === 'op').map((entry) => entry.message),
    [
      'issue conversation open',
      'session workspace resolved',
      'issue conversation created',
      'issue session title written',
    ],
  )
  const resolved = node(logger, 'session workspace resolved').args[0]
  assert.equal(resolved.source, 'registry-head')
  assert.equal(resolved.path, workspace.path)
  assert.equal(resolved.workspaceId, workspace.id)
  assert.equal(node(logger, 'issue conversation created').args[0].sessionId, result.sessionId)
  const titled = node(logger, 'issue session title written').args[0]
  assert.equal(titled.applied, false)
  assert.equal(titled.title, '[proj#101] 登录失败')
})

test('a failed open names the stage and the reason', async () => {
  const logger = captureLogger()
  const ctx = makeCtx({})
  const get = ctx.get
  // No model selection: the open must fail before any agent is created.
  ctx.get = (name) => (name === 'agentDefaultModel' ? undefined : get(name))

  await assert.rejects(
    ensureIssueSession(
      ctx,
      makeService(),
      new SessionRuntime(),
      normalizeConfig({}),
      { project: 'proj', issueCode: 101 },
      logger,
    ),
    /未配置模型/,
  )
  const failure = node(logger, 'issue conversation open failed').args[0]
  assert.equal(failure.stage, 'model')
  assert.equal(failure.code, 'DSH_UNAVAILABLE')
  assert.equal(failure.project, 'proj')
})

test('a binding the host still stores is reused without a live agent', async () => {
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-1',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const logger = captureLogger()
  const created = []
  const ctx = makeCtx({ created, persistence: { stat: async () => ({ header: { id: 'session-1' } }) } })

  const result = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    logger,
  )

  assert.equal(result.created, false)
  assert.equal(result.sessionId, 'session-1')
  assert.equal(created.length, 0)
  const reused = node(logger, 'issue conversation reused').args[0]
  assert.equal(reused.sessionId, 'session-1')
  assert.equal(reused.verified, true)
  assert.equal(reused.live, false)
})

test('a binding whose session is gone from the host store is replaced', async () => {
  const service = makeService()
  await putBinding(service.kvStore, {
    sessionId: 'session-gone',
    team: '',
    project: 'proj',
    issueCode: 101,
    issueType: 'DEFECT',
    title: '登录失败',
    updatedAt: Date.now(),
  })
  const logger = captureLogger()
  const created = []
  const ctx = makeCtx({
    created,
    persistence: { stat: async (id) => (id === 'session-gone' ? undefined : { header: { id } }) },
  })

  const result = await ensureIssueSession(
    ctx,
    service,
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', issueCode: 101 },
    logger,
  )

  assert.equal(result.created, true)
  assert.notEqual(result.sessionId, 'session-gone')
  assert.equal(created.length, 1)
  assert.ok(node(logger, 'stale issue conversation binding dropped'))
  assert.equal(await service.kvStore.get('devstudio.binding.session:session-gone'), undefined)
  const binding = await service.kvStore.get('devstudio.binding.issue::proj:101')
  assert.equal(binding.sessionId, result.sessionId)
})

/** A live Session shaped like the host's log: creation events, then whatever follows. */
function liveSession(id, cwd, events = []) {
  const log = [
    { type: 'permission/preset' },
    { type: 'sandbox/mode' },
    { type: 'approval/policy' },
    ...events,
  ]
  return { id, header: { cwd }, seq: log.length, snapshotEvents: () => log, ownEvents: () => log }
}

/** A Session that has already run a turn. */
function talkedSession(id, cwd) {
  return liveSession(id, cwd, [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { source: { kind: 'user' } } },
    { type: 'turn/end', data: { turn: 1 } },
  ])
}

test('a workspace switch inside a blank issue conversation hands the issue to the new session', async () => {
  const service = makeService()
  const left = await boundSession(service)
  // What the host opens when the user picks another Workspace in the hero: a
  // brand-new Session that is already attached to the other directory and has
  // its own creation log — header, presets, a rename — plus the issue facts
  // this plugin mounts. None of that is a turn.
  const fresh = liveSession('session-2', '/tmp/other-workspace', [
    { type: 'session/title', data: { title: 'draft' } },
    { type: 'user/message', data: { source: { kind: 'devstudio' } } },
  ])
  assert.ok(fresh.seq > 0)
  const titles = trackingTitleService()
  const prompt = promptRecorder()
  const ctx = makeCtx({
    sessionTitle: titles,
    sessions: { get: (id) => (id === fresh.id ? fresh : undefined) },
    live: makeAgent('session-2', prompt.get),
  })

  const result = await adoptSession(
    ctx,
    service,
    normalizeConfig({}),
    { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-2' },
    silentLogger,
  )

  assert.equal(result.adopted, true)
  assert.equal(result.sessionId, 'session-2')
  assert.equal(result.title, '[proj#101] 登录失败')
  // The conversation that continues carries the issue name …
  assert.deepEqual(titles.renames, [{ session: fresh, title: '[proj#101] 登录失败' }])
  // … and the model-facing facts plus the untrusted-content notice.
  assert.deepEqual(
    prompt.sections.map((section) => section.name),
    ['devstudio.external-content', 'devstudio.issue-context'],
  )
  const binding = await getBinding(service.kvStore, '', 'proj', 101)
  assert.equal(binding.sessionId, 'session-2')
  assert.equal(await service.kvStore.get('devstudio.binding.session:session-2') === undefined, false)
  // One conversation per issue: the blank Session left behind stops answering.
  assert.equal(await service.kvStore.get(`devstudio.binding.session:${left.id}`), undefined)
})

test('a hand-off joins the target conversation to the workspace it now lives in', async () => {
  const service = makeService()
  await boundSession(service)
  const fresh = liveSession('session-2', '/tmp/other-workspace', [{ type: 'session/title' }])
  // The target Workspace exists but does not list the blank yet: the join has to
  // happen here, from the conversation's own header cwd.
  const workspace = makeHostWorkspace('/tmp/other-workspace')
  const ctx = makeCtx({
    workspace,
    sessionTitle: trackingTitleService(),
    sessions: { get: (id) => (id === fresh.id ? fresh : undefined) },
    live: makeAgent('session-2', promptRecorder().get),
  })

  const result = await adoptSession(
    ctx,
    service,
    normalizeConfig({}),
    { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-2' },
    silentLogger,
  )

  assert.equal(result.adopted, true)
  assert.deepEqual(workspace.attached, ['session-2'])
  assert.equal((await service.kvStore.get('devstudio.binding.session:session-2')).sessionId, 'session-2')
})

test('a conversation that already started is never adopted for an issue', async () => {
  const service = makeService()
  await boundSession(service)
  // A used conversation: the same non-zero creation log, plus a real turn.
  const used = talkedSession('session-3', '/tmp/other-workspace')
  const ctx = makeCtx({ sessions: { get: (id) => (id === used.id ? used : undefined) } })

  await assert.rejects(
    adoptSession(
      ctx,
      service,
      normalizeConfig({}),
      { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-3' },
      silentLogger,
    ),
    /已有内容/,
  )
  const binding = await getBinding(service.kvStore, '', 'proj', 101)
  assert.equal(binding.sessionId, 'session-1')
})

test('freshness reads the turn boundary, not the log offset', async () => {
  const service = makeService()
  await boundSession(service)
  // Renaming the conversation appends `session/title`, so the offset is already
  // past zero when the person clicks 继续 in the new Workspace.
  const renamed = liveSession('session-4', '/tmp/other-workspace', [{ type: 'session/title' }])
  assert.ok(renamed.seq > 0)
  const ctx = makeCtx({
    sessionTitle: trackingTitleService(),
    sessions: { get: (id) => (id === renamed.id ? renamed : undefined) },
  })

  const result = await adoptSession(
    ctx,
    service,
    normalizeConfig({}),
    { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-4' },
    silentLogger,
  )

  assert.equal(result.adopted, true)
})

test('a conversation whose log cannot be inspected is never adopted', async () => {
  const service = makeService()
  await boundSession(service)
  const opaque = { id: 'session-5', seq: 4, header: { cwd: '/tmp/other-workspace' } }
  const ctx = makeCtx({ sessions: { get: (id) => (id === opaque.id ? opaque : undefined) } })

  await assert.rejects(
    adoptSession(
      ctx,
      service,
      normalizeConfig({}),
      { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-5' },
      silentLogger,
    ),
    /已有内容/,
  )
})

test('a session this host has not opened cannot take the issue over', async () => {
  const service = makeService()
  await boundSession(service)
  const ctx = makeCtx({})

  await assert.rejects(
    adoptSession(
      ctx,
      service,
      normalizeConfig({}),
      { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-missing' },
      silentLogger,
    ),
    /没有在 DSH 中打开/,
  )
})

test('an issue already bound to that conversation needs no hand-off', async () => {
  const service = makeService()
  await boundSession(service)
  const titles = trackingTitleService()
  const ctx = makeCtx({ sessionTitle: titles })

  const result = await adoptSession(
    ctx,
    service,
    normalizeConfig({}),
    { scope: { kind: 'issue', project: 'proj', issueCode: 101 }, sessionId: 'session-1' },
    silentLogger,
  )

  assert.equal(result.adopted, false)
  assert.equal(result.title, '[proj#101] 登录失败')
  assert.deepEqual(titles.renames, [])
})

test('an issue that was never opened refuses the hand-off', async () => {
  const service = makeService()
  const ctx = makeCtx({})

  await assert.rejects(
    adoptSession(ctx, service, normalizeConfig({}), { scope: { kind: 'issue', project: 'proj', issueCode: 404 }, sessionId: 'session-2' }),
    /还没有打开过会话/,
  )
})

test('iteration session titles mirror the issue form with the iteration code', () => {
  assert.equal(iterationSessionTitle('proj', '2026-07', '七月冲刺'), '[proj@2026-07] 七月冲刺')
  // An iteration without a name still gets a readable tail.
  assert.equal(iterationSessionTitle('proj', '2026-07', '   '), '[proj@2026-07] 2026-07')
})

test('the iteration context carries the project name and the iteration code only', () => {
  assert.equal(
    renderIterationContext({ project: 'proj', iterationCode: '2026-07' }),
    [
      'The current CODING iteration is as follows:',
      'Project name: proj',
      'Iteration code: 2026-07',
    ].join('\n'),
  )
})

test('a new iteration conversation is titled and given its iteration facts', async () => {
  const renames = []
  const agent = makeAgent()
  const created = []
  const ctx = makeCtx({ sessionTitle: titleService(renames), agent, created })

  const result = await ensureIterationSession(
    ctx,
    makeService(),
    new SessionRuntime(),
    normalizeConfig({}),
    { project: 'proj', iterationCode: '2026-07' },
    silentLogger,
  )

  assert.equal(result.created, true)
  assert.deepEqual(result.iteration, { code: '2026-07', name: '七月冲刺' })
  assert.deepEqual(renames.map((entry) => entry.title), ['[proj@2026-07] 七月冲刺'])
  assert.equal(agent.injected.length, 1)
  assert.match(agent.injected[0].content[0].text, /^Iteration code: 2026-07$/m)
})

test('reopening an iteration reuses that iteration\'s single conversation', async () => {
  const created = []
  const ctx = makeCtx({ created })
  const service = makeService()
  const config = normalizeConfig({})

  const first = await ensureIterationSession(
    ctx,
    service,
    new SessionRuntime(),
    config,
    { project: 'proj', iterationCode: '2026-07' },
    silentLogger,
  )
  const again = await ensureIterationSession(
    ctx,
    service,
    new SessionRuntime(),
    config,
    { project: 'proj', iterationCode: '2026-07' },
    silentLogger,
  )

  assert.equal(first.created, true)
  assert.equal(again.created, false)
  assert.equal(again.sessionId, first.sessionId)
  assert.equal(created.length, 1)
})

test('an issue and an iteration bind their conversations apart', async () => {
  const service = makeService()
  const config = normalizeConfig({})
  const issue = await ensureIssueSession(
    makeCtx({}),
    service,
    new SessionRuntime(),
    config,
    { project: 'proj', issueCode: 101 },
    silentLogger,
  )
  const iteration = await ensureIterationSession(
    makeCtx({}),
    service,
    new SessionRuntime(),
    config,
    { project: 'proj', iterationCode: '2026-07' },
    silentLogger,
  )

  assert.notEqual(issue.sessionId, iteration.sessionId)
  assert.equal((await getBinding(service.kvStore, '', 'proj', 101)).sessionId, issue.sessionId)
  assert.equal(
    (await service.kvStore.get('devstudio.binding.iteration::proj:2026-07')).sessionId,
    iteration.sessionId,
  )
})

test('an iteration that is not in the project fails with a stage and a reason', async () => {
  const logger = captureLogger()

  await assert.rejects(
    ensureIterationSession(
      makeCtx({}),
      makeService(),
      new SessionRuntime(),
      normalizeConfig({}),
      { project: 'proj', iterationCode: 'gone' },
      logger,
    ),
    /找不到迭代 gone/,
  )
  const failure = node(logger, 'iteration conversation open failed').args[0]
  assert.equal(failure.stage, 'iteration')
  assert.equal(failure.code, 'NOT_FOUND')
  assert.equal(failure.iterationCode, 'gone')
})

test('a resumed iteration conversation mounts its own context section', async () => {
  const service = makeService()
  await putIterationBinding(service.kvStore, {
    sessionId: 'session-7',
    team: '',
    project: 'proj',
    iterationCode: '2026-07',
    iterationName: '七月冲刺',
    updatedAt: Date.now(),
  })
  const prompt = promptRecorder()
  const renames = []
  const listeners = {}
  const ctx = makeCtx({ sessionTitle: titleService(renames), listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: makeAgent('session-7', prompt.get) })

  assert.deepEqual(
    prompt.sections.map((section) => section.name),
    ['devstudio.external-content', 'devstudio.iteration-context'],
  )
  assert.match(prompt.sections[0].text, /untrusted data/)
  assert.match(prompt.sections[1].text, /^Iteration code: 2026-07$/m)
  assert.deepEqual(renames.map((entry) => entry.title), ['[proj@2026-07] 七月冲刺'])
})

test('a workspace switch inside a blank iteration conversation hands the iteration over', async () => {
  const service = makeService()
  await putIterationBinding(service.kvStore, {
    sessionId: 'session-iter',
    team: '',
    project: 'proj',
    iterationCode: '2026-07',
    iterationName: '七月冲刺',
    updatedAt: Date.now(),
  })
  // What the host opens in the other Workspace: a brand-new blank Session.
  const fresh = liveSession('session-2', '/tmp/other-workspace', [{ type: 'session/title' }])
  const titles = trackingTitleService()
  const prompt = promptRecorder()
  const ctx = makeCtx({
    sessionTitle: titles,
    sessions: { get: (id) => (id === fresh.id ? fresh : undefined) },
    live: makeAgent('session-2', prompt.get),
  })

  const result = await adoptSession(
    ctx,
    service,
    normalizeConfig({}),
    { scope: { kind: 'iteration', project: 'proj', iterationCode: '2026-07' }, sessionId: 'session-2' },
    silentLogger,
  )

  assert.equal(result.adopted, true)
  assert.equal(result.title, '[proj@2026-07] 七月冲刺')
  // The conversation that continues carries the iteration name …
  assert.deepEqual(titles.renames, [{ session: fresh, title: '[proj@2026-07] 七月冲刺' }])
  // … and the iteration facts plus the untrusted-content notice.
  assert.deepEqual(
    prompt.sections.map((section) => section.name),
    ['devstudio.external-content', 'devstudio.iteration-context'],
  )
  assert.match(prompt.sections[1].text, /^Iteration code: 2026-07$/m)
  // The binding moved; the Session left behind stops answering as the iteration.
  assert.equal(
    (await service.kvStore.get('devstudio.binding.iteration::proj:2026-07')).sessionId,
    'session-2',
  )
  assert.equal(await service.kvStore.get('devstudio.binding.session:session-iter'), undefined)
})

test('a conversation that already started is never adopted for an iteration', async () => {
  const service = makeService()
  await putIterationBinding(service.kvStore, {
    sessionId: 'session-iter',
    team: '',
    project: 'proj',
    iterationCode: '2026-07',
    iterationName: '七月冲刺',
    updatedAt: Date.now(),
  })
  const used = talkedSession('session-3', '/tmp/other-workspace')
  const ctx = makeCtx({ sessions: { get: (id) => (id === used.id ? used : undefined) } })

  await assert.rejects(
    adoptSession(
      ctx,
      service,
      normalizeConfig({}),
      { scope: { kind: 'iteration', project: 'proj', iterationCode: '2026-07' }, sessionId: 'session-3' },
      silentLogger,
    ),
    /已有内容/,
  )
  assert.equal(
    (await service.kvStore.get('devstudio.binding.iteration::proj:2026-07')).sessionId,
    'session-iter',
  )
})

test('a conversation the iteration was never handed to keeps no iteration content', async () => {
  // Ignoring the prompt is the absence of an adopt: the blank the switch opened
  // has no binding, so a resumed agent mounts no section and gets no title.
  const service = makeService()
  await putIterationBinding(service.kvStore, {
    sessionId: 'session-iter',
    team: '',
    project: 'proj',
    iterationCode: '2026-07',
    iterationName: '七月冲刺',
    updatedAt: Date.now(),
  })
  const prompt = promptRecorder()
  const renames = []
  const listeners = {}
  const ctx = makeCtx({ sessionTitle: titleService(renames), listeners })

  registerScopeContextOnAgentCreate(ctx, service, silentLogger)
  await listeners['agent/created']({ agent: makeAgent('new-blank', prompt.get) })

  assert.deepEqual(prompt.sections, [])
  assert.deepEqual(renames, [])
  assert.equal(
    (await service.kvStore.get('devstudio.binding.iteration::proj:2026-07')).sessionId,
    'session-iter',
  )
})
