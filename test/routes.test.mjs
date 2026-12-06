import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { dispatch, normalizeConfig, saveArtifact } from '../lib/index.js'

const config = normalizeConfig({})

function makeReq(url, method = 'GET', body) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
  req.url = url
  req.method = method
  req.headers = {}
  return req
}

function makeService(overrides = {}) {
  return {
    authState: async () => ({ configured: true }),
    listProjects: async () => ({ value: [{ name: 'demo', displayName: 'Demo', archived: false }], stale: false, fetchedAt: 123 }),
    listIterations: async () => ({ value: [], stale: false, fetchedAt: 1 }),
    listIssues: async () => ({ value: [], stale: true, fetchedAt: 2 }),
    getIssue: async () => ({ value: {}, stale: false, fetchedAt: 3 }),
    getComments: async () => ({ value: [], stale: false, fetchedAt: 4 }),
    getRelations: async () => ({ value: [], stale: false, fetchedAt: 5 }),
    getAttachmentUrl: async () => 'https://example.test/file',
    kvStore: { get: async () => undefined, set: async () => undefined, delete: async () => undefined },
    ...overrides,
  }
}

const logger = { info() {}, warn() {}, error() {} }

test('health route reports auth state', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/health'))
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data.ok, true)
  assert.equal(reply.body.data.auth.configured, true)
})

test('health route exposes the data mode', async () => {
  const reply = await dispatch(
    {},
    makeService({ mode: 'mock' }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/health'),
  )
  assert.equal(reply.body.data.mode, 'mock')
})

test('mock attachment preview bypasses the JSON envelope', async () => {
  const reply = await dispatch(
    {},
    makeService({ mode: 'mock', attachmentPreview: (fileId) => (fileId === 'file-1' ? 'log line' : undefined) }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/mock/attachments/file-1'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.raw.contentType, 'text/plain; charset=utf-8')
  assert.equal(reply.raw.data, 'log line')
})

test('run artifact route reads the latest version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-route-'))
  const binding = {
    sessionId: 'ds-route',
    workspaceRoot: root,
    team: '',
    project: 'demo',
    issueCode: 1,
    issueType: 'REQUIREMENT',
    title: 'demo',
    lastStage: 'analyze',
    stageStatus: 'waiting_approval',
    artifacts: [],
    updatedAt: Date.now(),
  }
  const kvStore = { get: async () => binding, set: async () => {}, delete: async () => {} }
  try {
    await saveArtifact({
      workspaceRoot: root,
      sessionId: binding.sessionId,
      project: binding.project,
      issueCode: binding.issueCode,
      issueType: binding.issueType,
      stage: 'analyze',
      format: 'md',
      content: '# 分析产物',
    })
    const reply = await dispatch(
      {},
      makeService({ kvStore }),
      {},
      config,
      logger,
      makeReq('/devstudio/api/runs/ds-route/artifacts/analyze'),
    )
    assert.equal(reply.status, 200)
    assert.equal(reply.body.data.version, 1)
    assert.match(reply.body.data.content, /分析产物/)
    assert.equal(reply.body.data.approved, false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('projects route returns data and meta', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/projects'))
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data[0].name, 'demo')
  assert.equal(reply.body.meta.stale, false)
  assert.equal(reply.body.meta.source, 'upstream')
})

test('stale cache is surfaced in meta', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/projects/demo/issues'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.body.meta.stale, true)
  assert.equal(reply.body.meta.source, 'stale')
})

test('invalid issue code is rejected with 400', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/projects/demo/issues/abc'))
  assert.equal(reply.status, 400)
  assert.equal(reply.body.error.code, 'INVALID_ARGUMENT')
})

test('trust fence rejection short-circuits with its status', async () => {
  const connection = { requestRejection: () => 401 }
  const ctx = { get: (name) => (name === 'connection' ? connection : undefined) }
  const reply = await dispatch(ctx, makeService(), {}, config, logger, makeReq('/devstudio/api/projects'))
  assert.equal(reply.status, 401)
  assert.equal(reply.body.error.code, 'AUTH_REQUIRED')
})

test('unknown route is 404 JSON', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/nope'))
  assert.equal(reply.status, 404)
  assert.equal(reply.body.error.code, 'NOT_FOUND')
})

test('invalid run body is rejected before touching the agent', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/runs', 'POST', { project: 'demo' }),
  )
  assert.equal(reply.status, 400)
  assert.equal(reply.body.error.code, 'INVALID_ARGUMENT')
})
