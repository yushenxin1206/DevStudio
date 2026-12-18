import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { apply, DEFAULT_ACTION_WHITELIST } from '../lib/index.js'

const logs = []
const logger = {
  info(...args) {
    logs.push(args.join(' '))
  },
  warn() {},
  error() {},
}

function fakeAgents(created, injected, service) {
  const live = new Map()
  const options = []
  const make = (sessionId) => ({
    id: sessionId,
    session: { id: sessionId },
    ctx: { get: (name) => service(name) },
    followup() {},
    steer() {},
    inject(message) {
      injected.push({
        sessionId,
        text: message.content.map((part) => part.text).join('\n'),
        source: message.source,
      })
    },
  })
  return {
    create: async (next) => {
      options.push(next)
      created.push(next.sessionId)
      const agent = make(next.sessionId)
      live.set(next.sessionId, agent)
      return { agent, dispose: async () => live.delete(next.sessionId) }
    },
    resume: async ({ resumeSessionId }) => {
      const agent = make(resumeSessionId)
      live.set(resumeSessionId, agent)
      return { agent, dispose: async () => live.delete(resumeSessionId) }
    },
    get: (id) => live.get(id),
    options,
  }
}

function invoke(route, path, method = 'GET', body) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
    req.url = path
    req.method = method
    req.headers = {}
    let status = 0
    let headers = {}
    const res = {
      writeHead: (code, nextHeaders) => {
        status = code
        headers = nextHeaders
      },
      end: (data) => {
        const text = typeof data === 'string' ? data : String(data ?? '')
        let json
        try {
          json = JSON.parse(text)
        } catch {
          json = undefined
        }
        resolve({ status, headers, text, json })
      },
    }
    try {
      void route.handler(req, res)
    } catch (error) {
      reject(error)
    }
  })
}

test('mock CODING + real Agent session: browse, bind, read, write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-e2e-'))
  const created = []
  const injected = []
  const disposers = []
  const tools = new Map()
  let route
  let preExecute
  let approvalRequest
  let volatile
  let preset = 'workspace-write'
  const promptSections = []
  let promptService = { section: (section) => promptSections.push(section) }
  const listeners = new Map()
  const presetMounts = []
  // Host Workspace surface: the plugin must join the host's own Workspace
  // instead of inventing a directory of its own.
  const hostWorkspace = {
    id: 'ws-default',
    path: join(root, 'host-default-workspace'),
    sessionIds: [],
    attached: [],
    attachSession: async (sessionId) => {
      hostWorkspace.attached.push(sessionId)
      if (!hostWorkspace.sessionIds.includes(sessionId)) hostWorkspace.sessionIds.push(sessionId)
    },
  }
  const presetRegistry = {
    resolve: async (id) => ({ id: id ?? 'standard' }),
    mount: async (agentCtx, id) => {
      presetMounts.push({ id: id ?? 'standard', agentCtx })
      return { id: id ?? 'standard' }
    },
  }

  const ctx = {
    get: (name) => {
      if (name === 'logger') return logger
      if (name === 'systemPrompt') return promptService
      if (name === 'agentPresets') return presetRegistry
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'test', model: 'test-model' }) }
      if (name === 'workspaceRegistry') {
        return {
          get: (id) => (id === hostWorkspace.id ? hostWorkspace : undefined),
          list: () => [hostWorkspace],
        }
      }
      if (name === 'workspaceController') {
        return { initializeDefault: async () => ({ workspace: { workspaceId: hostWorkspace.id } }) }
      }
      if (name === 'permissionPresets') return { current: () => preset }
      if (name === 'approval') {
        return { overrideOf: () => undefined, request: async () => 'allowed-once', config: { policy: 'ask' } }
      }
      return undefined
    },
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    on: (event, listener) => {
      if (event === 'tools/pre-execute') preExecute = listener
      if (event === 'approval/request') approvalRequest = listener
      if (event === 'loader/volatile-update') volatile = listener
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {}
    },
    emit: (event, payload) => {
      for (const listener of listeners.get(event) ?? []) listener(payload)
    },
    parallel: async (event, payload) => {
      return Promise.all((listeners.get(event) ?? []).map((listener) => listener(payload)))
    },
    tools: {
      register: (definition) => {
        tools.set(definition.name, definition)
      },
    },
    agents: fakeAgents(created, injected, (name) => ctx.get(name)),
    skills: {
      registerProvider: () => () => {},
      snapshot: async () => ({ skills: [], complete: true }),
    },
    webServer: {
      register: (registered) => {
        route = registered
        return () => {}
      },
    },
  }

  const rawConfig = { workspace: { root }, coding: { mode: 'mock' } }

  // Plugin state (issue↔session bindings, caches) lives under DSH_HOME, not the
  // workspace root. Point it at a temp home so the test never reads bindings
  // left by real usage on this machine.
  const dshHome = await mkdtemp(join(tmpdir(), 'devstudio-e2e-home-'))
  const previousDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome

  try {
    apply(ctx, rawConfig)
    assert.ok(route, 'web route registered')
    // Nothing is mounted at plugin scope: a session not opened from DevStudio
    // must not inherit the external-content notice either.
    assert.deepEqual(promptSections, [])

    const health = await invoke(route, '/devstudio/api/health')
    assert.equal(health.json.data.mode, 'mock')

    const projects = await invoke(route, '/devstudio/api/projects')
    assert.equal(projects.json.data[0].name, 'devstudio-demo')

    const iterations = await invoke(route, '/devstudio/api/projects/devstudio-demo/iterations')
    assert.equal(iterations.json.data[0].code, '2601')

    const issues = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues?iteration=2601')
    assert.equal(issues.json.data.length, 3)
    // The service always asks DescribeIssueList for CREATED_AT/DESC.
    assert.deepEqual(issues.json.data.map((issue) => issue.code), [102, 101, 103])

    const completedOnly = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2511',
    )
    assert.deepEqual(completedOnly.json.data.map((issue) => issue.code), [104])
    const activeOnly = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2511&statusType=TODO&statusType=PROCESSING',
    )
    assert.equal(activeOnly.json.data.length, 0)

    // STATUS conditions carry IssueStatusId values, single and comma-separated.
    const byStatus = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues?iteration=2601&status=1')
    assert.deepEqual(byStatus.json.data.map((issue) => issue.code), [103])
    const byStatuses = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2601&status=1&status=2',
    )
    assert.equal(byStatuses.json.data.length, 3)
    const byTypes = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2601&type=REQUIREMENT&type=DEFECT',
    )
    assert.deepEqual(byTypes.json.data.map((issue) => issue.code).sort(), [101, 102, 103])

    const byAssignee = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2601&assignee=2',
    )
    assert.deepEqual(byAssignee.json.data.map((issue) => issue.code), [102])
    const byPriority = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues?iteration=2601&priority=2',
    )
    assert.deepEqual(byPriority.json.data.map((issue) => issue.code), [101])

    const detail = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101')
    assert.match(detail.json.data.description, /验收标准/)
    assert.equal(detail.json.data.attachments.length, 2)
    assert.equal(detail.json.data.creatorName, '林可')
    assert.equal(
      detail.json.data.codingUrl,
      'http://tpl.coding.udp.cntaiping.com/p/devstudio-demo/iterations/902601/issues/101',
    )

    const comments = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101/comments')
    assert.equal(comments.json.data.length, 2)
    assert.equal(comments.json.data[0].creatorId, 1)
    // Comment payloads only carry ids; the route labels them from project members.
    assert.equal(comments.json.data[0].author, '林可')
    assert.equal(comments.json.data[1].author, '周宁')

    const relations = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101/relations')
    assert.equal(relations.json.data[0].code, 102)

    const attachment = await invoke(
      route,
      '/devstudio/api/projects/devstudio-demo/issues/101/attachments/10101/url',
    )
    assert.equal(attachment.json.data.url, '/devstudio/api/mock/attachments/10101')
    const file = await invoke(route, attachment.json.data.url)
    assert.equal(file.status, 200)
    assert.match(file.text, /需求说明/)

    const image = await invoke(route, '/devstudio/api/mock/images/diagram.svg')
    assert.equal(image.status, 200)
    assert.match(image.headers['content-type'], /image\/svg\+xml/)
    assert.match(image.text, /<svg/)
    assert.match(detail.json.data.description, /!\[架构示意图\]/)
    assert.match(comments.json.data[0].content, /!\[评论截图\]/)

    // Open conversation: facts only, registered as an agent-scoped prompt
    // section so nothing appears in the transcript and no turn is woken.
    const opened = await invoke(route, '/devstudio/api/sessions', 'POST', {
      project: 'devstudio-demo',
      issueCode: 101,
    })
    assert.equal(opened.status, 200)
    assert.equal(opened.json.data.created, true)
    assert.equal(created.length, 1)
    assert.equal(injected.length, 0)
    // The session must join a preset, or `tool-skill` never mounts and the model
    // receives no skill catalog at all (the host-created path does the same).
    const createOptions = ctx.agents.options[0]
    assert.equal(createOptions.meta.agentPreset, 'standard')
    // The host Workspace decides the directory. Membership waits for the first
    // turn: a blank member is what the host reuses for an unrelated "New
    // Session", so an unopened issue conversation must not be one yet.
    assert.equal(createOptions.meta.cwd, hostWorkspace.path)
    assert.deepEqual(hostWorkspace.attached, [])
    assert.equal(typeof createOptions.setup, 'function')
    await createOptions.setup({ scope: 'agent' })
    assert.deepEqual(presetMounts, [{ id: 'standard', agentCtx: { scope: 'agent' } }])
    const issueSections = () => promptSections.filter((section) => section.name === 'devstudio.issue-context')
    const externalSections = () => promptSections.filter((section) => section.name === 'devstudio.external-content')
    assert.equal(issueSections().length, 1)
    assert.equal(externalSections().length, 1)
    assert.match(externalSections()[0].text, /untrusted data/)
    assert.match(issueSections()[0].text, /^Project name: devstudio-demo$/m)
    assert.match(issueSections()[0].text, /^Issue type: REQUIREMENT$/m)
    assert.match(issueSections()[0].text, /^Issue code: 101$/m)
    assert.match(issueSections()[0].text, /The current CODING issue is as follows/)
    assert.doesNotMatch(issueSections()[0].text, /请使用|请查询|coding_open_api/)
    assert.doesNotMatch(issueSections()[0].text, /一键打开常驻对话/)
    assert.doesNotMatch(issueSections()[0].text, /验收标准/)
    const sessionId = opened.json.data.sessionId

    // One issue, one persistent conversation: reopening registers nothing new.
    const reopened = await invoke(route, '/devstudio/api/sessions', 'POST', {
      project: 'devstudio-demo',
      issueCode: 101,
    })
    assert.equal(reopened.json.data.sessionId, sessionId)
    assert.equal(reopened.json.data.created, false)
    assert.equal(created.length, 1)
    assert.equal(injected.length, 0)
    assert.equal(issueSections().length, 1)
    assert.equal(externalSections().length, 1)
    // Reopening still never joins: the conversation stays out of the host's
    // blank-member pool until somebody actually sends a message in it.
    assert.deepEqual(hostWorkspace.attached, [])

    // The first turn is what joins the conversation to its Workspace, once.
    const sessionEvents = listeners.get('session/event') ?? []
    assert.equal(sessionEvents.length, 1)
    const firstTurn = { id: sessionId, header: { cwd: hostWorkspace.path } }
    await sessionEvents[0](firstTurn, { type: 'turn/start' })
    assert.deepEqual(hostWorkspace.attached, [sessionId])
    await sessionEvents[0](firstTurn, { type: 'turn/start' })
    assert.deepEqual(hostWorkspace.attached, [sessionId])

    // A resumed agent re-registers the same facts: prompt sections are per process.
    const createdListeners = listeners.get('agent/created') ?? []
    assert.equal(createdListeners.length, 1)
    await createdListeners[0]({
      agent: { session: { id: sessionId }, ctx: { get: (name) => ctx.get(name) } },
      source: 'resume',
    })
    assert.equal(issueSections().length, 2)
    assert.equal(externalSections().length, 2)
    assert.match(issueSections()[1].text, /^Issue code: 101$/m)

    const session = await invoke(route, `/devstudio/api/sessions/${sessionId}`)
    assert.equal(session.json.data.sessionId, sessionId)
    assert.equal(session.json.data.issueType, 'REQUIREMENT')
    assert.equal(session.json.data.issueCode, 101)
    assert.equal('lastStage' in session.json.data, false)
    assert.equal('artifacts' in session.json.data, false)

    // Host without a prompt registry: degrade to a plugin-attributed context
    // message, never a message the user could mistake for their own prompt.
    promptService = undefined
    const fallback = await invoke(route, '/devstudio/api/sessions', 'POST', {
      project: 'devstudio-demo',
      issueCode: 102,
    })
    assert.equal(fallback.status, 200)
    assert.equal(injected.length, 1)
    assert.equal(injected[0].source.kind, 'devstudio')
    assert.equal(injected[0].source.form, 'snapshot')
    assert.equal(injected[0].source.sections[0].text, injected[0].text)
    assert.match(injected[0].text, /^Issue code: 102$/m)
    assert.doesNotMatch(injected[0].text, /请使用|请查询|coding_open_api/)
    promptService = { section: (section) => promptSections.push(section) }

    // Approval: Describe actions never ask; writes follow the host preset.
    const nextCalls = []
    const gate = (action, agent = { session: {} }) =>
      preExecute({ name: 'coding_open_api', arguments: { Action: action }, agent }, async () => {
        nextCalls.push('next')
        return { kind: 'allow' }
      })

    preset = 'workspace-write'
    assert.equal((await gate('DescribeIssue')).kind, 'allow')
    const writeDecision = await gate('CreateIssueComment')
    assert.equal(writeDecision.kind, 'ask')
    assert.ok(writeDecision.displayReason?.zh)
    assert.equal((await gate('DeleteProject')).kind, 'deny')
    preset = 'danger-full-access'
    assert.equal((await gate('CreateIssueComment')).kind, 'allow')
    preset = 'auto'
    assert.equal((await gate('CreateIssueComment')).kind, 'allow')
    preset = 'read-only'
    assert.equal((await gate('CreateIssueComment')).kind, 'deny')
    preset = 'workspace-write'

    // Config-page edits reach the running gate without a remount.
    rawConfig.coding.actionWhitelist = ['DescribeIssue']
    volatile()
    assert.equal((await gate('CreateIssueComment')).kind, 'deny')
    // `*` opens the gate for Actions outside the default list, mixed lists
    // behave the same, and an explicit empty list still denies everything.
    rawConfig.coding.actionWhitelist = ['*']
    volatile()
    assert.equal((await gate('ArchiveProject')).kind, 'ask')
    rawConfig.coding.actionWhitelist = ['*', 'DescribeIssue']
    volatile()
    assert.equal((await gate('ArchiveProject')).kind, 'ask')
    rawConfig.coding.actionWhitelist = []
    volatile()
    assert.equal((await gate('DescribeIssue')).kind, 'deny')
    rawConfig.coding.actionWhitelist = [...DEFAULT_ACTION_WHITELIST]
    volatile()
    assert.equal((await gate('CreateIssueComment')).kind, 'ask')
    assert.equal(nextCalls.length, 0)

    const other = await preExecute({ name: 'other_tool' }, async () => {
      nextCalls.push('other')
      return { kind: 'allow' }
    })
    assert.equal(other.kind, 'allow')
    assert.deepEqual(nextCalls, ['other'])

    const tool = tools.get('coding_open_api')
    assert.doesNotMatch(tool.description, /DescribeUserProjects|CreateIssueComment/)
    assert.doesNotMatch(tool.description, /默认白名单|常用参数|100000/)
    assert.match(tool.description, /已截断|truncated/)
    const gitTool = tools.get('coding_git')
    assert.ok(gitTool, 'sync-only git tool registered')
    assert.match(gitTool.description, /^只用于把远端仓库的代码同步到本地。/)
    for (const action of ['push', 'status', 'log', 'checkout']) {
      await assert.rejects(
        () => gitTool.execute({ action, repo: 'demo' }, { agent: { id: 'x' } }),
        /只做远端到本地的同步，支持：clone、fetch、pull、ls-remote/,
      )
    }
    const exec = { agent: { id: sessionId, session: { id: sessionId } } }
    await assert.rejects(
      () => tool.execute({ Action: 'DeleteProject', params: '{}' }, exec),
      /不在允许列表/,
    )
    await assert.rejects(
      () => tool.execute({ Action: 'DescribeIssue', params: '{bad' }, exec),
      /不是合法 JSON/,
    )
    await assert.rejects(
      () => tool.execute({ Action: 'DescribeIssue', params: '[]' }, exec),
      /解析后必须是对象/,
    )
    await assert.rejects(
      () => tool.execute({ Action: 'DescribeIssue', params: { ProjectName: 'devstudio-demo' } }, exec),
      /params.*字符串/,
    )

    const read = await tool.execute(
      {
        Action: 'DescribeIssue',
        params: JSON.stringify({ ProjectName: 'devstudio-demo', IssueCode: 101 }),
      },
      exec,
    )
    assert.equal(read.action, 'DescribeIssue')
    assert.equal(typeof read.data, 'string')
    assert.equal(read.truncated, undefined)
    const readData = JSON.parse(read.data)
    assert.match(readData.Issue.Name, /支持从 CODING/)
    assert.equal(readData.Issue.name, undefined)

    // Truncation follows the live config and appends the marker with the limit.
    rawConfig.coding.maxResultChars = 1000
    volatile()
    const truncated = await tool.execute(
      {
        Action: 'DescribeIssue',
        params: JSON.stringify({ ProjectName: 'devstudio-demo', IssueCode: 101 }),
      },
      exec,
    )
    assert.equal(truncated.truncated, true)
    assert.match(truncated.data, /\[已截断\].*前 1000 字符/)
    rawConfig.coding.maxResultChars = 100000
    volatile()

    await tool.execute(
      {
        Action: 'CreateIssueComment',
        params: JSON.stringify({
          ProjectName: 'devstudio-demo',
          IssueCode: 101,
          Content: '来自 Agent 的评论',
        }),
      },
      exec,
    )
    const afterComment = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101/comments')
    assert.equal(afterComment.json.data.length, 3)
    assert.equal(afterComment.json.data.at(-1).content, '来自 Agent 的评论')

    await tool.execute(
      {
        Action: 'ModifyIssue',
        params: JSON.stringify({ ProjectName: 'devstudio-demo', IssueCode: 101, StatusId: 2 }),
      },
      exec,
    )
    const afterStatus = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101')
    assert.equal(afterStatus.json.data.statusName, '处理中')

    await tool.execute(
      {
        Action: 'CreateRequirementDefectRelation',
        params: JSON.stringify({
          ProjectName: 'devstudio-demo',
          RequirementCode: 101,
          DefectCode: 103,
        }),
      },
      exec,
    )
    const afterRelation = await invoke(route, '/devstudio/api/projects/devstudio-demo/issues/101/relations')
    assert.ok(afterRelation.json.data.some((item) => item.code === 103))

    const auditLines = () => logs.filter((line) => line.includes('allowed without confirmation'))
    assert.ok(auditLines().some((line) => line.includes('action=CreateIssueComment')))
    assert.ok(auditLines().every((line) => !line.includes('来自 Agent 的评论')))
    assert.ok(auditLines().every((line) => !line.includes('ProjectName')))

    const modifyAudit = () => auditLines().filter((line) => line.includes('action=ModifyIssue')).length
    const beforeApprovedWrite = modifyAudit()
    await approvalRequest({ callId: 'call-approved' }, async () => 'allowed-once')
    await tool.execute(
      {
        Action: 'ModifyIssue',
        params: JSON.stringify({ ProjectName: 'devstudio-demo', IssueCode: 101, StatusId: 3 }),
      },
      { ...exec, callId: 'call-approved' },
    )
    assert.equal(modifyAudit(), beforeApprovedWrite)
  } finally {
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
    for (const dispose of disposers.reverse()) {
      try {
        await dispose()
      } catch {
        // best effort
      }
    }
    await rm(root, { recursive: true, force: true })
    await rm(dshHome, { recursive: true, force: true })
  }
})
