import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { apply } from '../lib/index.js'

const logger = { info() {}, warn() {}, error() {} }

/**
 * Boots the plugin the same way DSH does (apply + captured web route) and walks
 * the complete demo flow with no token and no model configured.
 */
test('plugin runs the complete mock demo out of the box', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-e2e-'))
  const tools = []
  const commands = []
  const disposers = []
  let route

  const ctx = {
    get: (name) => (name === 'logger' ? logger : undefined),
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    tools: { register: (definition) => tools.push(definition) },
    agents: {
      create: async () => {
        throw new Error('no model configured')
      },
      resume: async () => {
        throw new Error('no model configured')
      },
      get: () => undefined,
    },
    commands: { register: (definition) => commands.push(definition) },
    skills: { register: () => {} },
    webServer: {
      register: (registered) => {
        route = registered
        return () => {}
      },
    },
  }

  const call = (path, method = 'GET', body) =>
    new Promise((resolve, reject) => {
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

  try {
    apply(ctx, { workspace: { root }, coding: { mode: 'mock' }, agent: { mode: 'auto' } })
    assert.ok(route, 'web route registered')
    assert.equal(tools.length, 8)
    assert.equal(commands.length, 5)

    const health = await call('/devstudio/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.data.mode, 'mock')

    const projects = await call('/devstudio/api/projects')
    assert.equal(projects.json.data[0].name, 'devstudio-demo')

    const iterations = await call('/devstudio/api/projects/devstudio-demo/iterations')
    assert.equal(iterations.json.data[0].code, '2601')

    const issues = await call('/devstudio/api/projects/devstudio-demo/issues?iteration=2601')
    assert.equal(issues.json.data.length, 3)
    const issueCode = issues.json.data[0].code
    assert.equal(issueCode, 101)

    const detail = await call(`/devstudio/api/projects/devstudio-demo/issues/${issueCode}`)
    assert.match(detail.json.data.description, /验收标准/)
    assert.equal(detail.json.data.attachments.length, 2)

    const comments = await call(`/devstudio/api/projects/devstudio-demo/issues/${issueCode}/comments`)
    assert.equal(comments.json.data.length, 2)

    const relations = await call(`/devstudio/api/projects/devstudio-demo/issues/${issueCode}/relations`)
    assert.equal(relations.json.data[0].code, 102)

    const attachment = await call(
      `/devstudio/api/projects/devstudio-demo/issues/${issueCode}/attachments/file-101-1/url`,
    )
    assert.match(attachment.json.data.url, /^\/devstudio\/api\/mock\/attachments\//)

    const file = await call(attachment.json.data.url)
    assert.equal(file.status, 200)
    assert.match(file.text, /需求说明/)

    const started = await call('/devstudio/api/runs', 'POST', {
      project: 'devstudio-demo',
      issueCode: 101,
      stage: 'analyze',
    })
    assert.equal(started.status, 200)
    const sessionId = started.json.data.sessionId
    assert.ok(sessionId)

    const run = await call(`/devstudio/api/runs/${sessionId}`)
    assert.equal(run.json.data.binding.stageStatus, 'waiting_approval')
    assert.deepEqual(
      run.json.data.manifest.stages.map((entry) => `${entry.stage}:v${entry.version}`),
      ['analyze:v1'],
    )

    const analyze = await call(`/devstudio/api/runs/${sessionId}/artifacts/analyze`)
    assert.match(analyze.json.data.content, /Mock 演示数据/)

    const approved = await call(`/devstudio/api/runs/${sessionId}/stage`, 'POST', { action: 'approve' })
    assert.equal(approved.json.data.binding.lastStage, 'testcases')

    const rejected = await call(`/devstudio/api/runs/${sessionId}/stage`, 'POST', {
      action: 'reject',
      stage: 'testcases',
      note: '补充异常场景',
    })
    assert.equal(rejected.json.data.binding.stageStatus, 'waiting_approval')
    const testcases = await call(`/devstudio/api/runs/${sessionId}/artifacts/testcases`)
    assert.equal(testcases.json.data.version, 2)
    assert.match(testcases.json.data.content, /补充异常场景/)

    await call(`/devstudio/api/runs/${sessionId}/stage`, 'POST', { action: 'approve', stage: 'testcases' })
    await call(`/devstudio/api/runs/${sessionId}/stage`, 'POST', { action: 'approve', stage: 'design' })
    const done = await call(`/devstudio/api/runs/${sessionId}/stage`, 'POST', { action: 'approve', stage: 'verify' })
    assert.equal(done.json.data.binding.stageStatus, 'approved')

    const finalRun = await call(`/devstudio/api/runs/${sessionId}`)
    assert.equal(finalRun.json.data.manifest.stages.filter((entry) => entry.approved).length, 4)
  } finally {
    for (const dispose of disposers.reverse()) {
      try {
        await dispose()
      } catch {
        // best effort
      }
    }
    await rm(root, { recursive: true, force: true })
  }
})
