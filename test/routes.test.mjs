import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { dispatch, inject, normalizeConfig, registerRoutes } from '../lib/index.js'

const config = normalizeConfig({})

function makeReq(url, method = 'GET', body) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
  req.url = url
  req.method = method
  req.headers = {}
  return req
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(chunk) {
      this.body = String(chunk ?? '')
    },
  }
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
    mockImage: (name) =>
      name === 'diagram.svg' ? { contentType: 'image/svg+xml', data: '<svg/>' } : undefined,
    fetchImage: async () => ({ contentType: 'image/png', data: Buffer.from([1, 2, 3]) }),
    diagnoseImage: async () => ({
      ok: false,
      kind: 'not-found',
      status: 404,
      message: '图片不存在（404）',
    }),
    credentialStatus: async (ref) => ({ ref, configured: true, writable: true }),
    setCredential: async (ref, value, username) => ({
      ref,
      configured: true,
      writable: true,
      source: 'file',
      ...(username ? { username } : {}),
    }),
    clearCredential: async (ref) => ({ ref, configured: false, writable: true }),
    kvStore: { get: async () => undefined, set: async () => undefined, delete: async () => undefined },
    ...overrides,
  }
}

const logger = { info() {}, warn() {}, error() {}, op() {} }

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

test('templates route returns the configured instruction templates', async () => {
  const customized = normalizeConfig({
    templates: { DEFECT: [{ label: '专项排查', text: '请排查事项 #{code} 的根因。' }] },
  })
  const reply = await dispatch(
    {},
    makeService(),
    {},
    customized,
    logger,
    makeReq('/devstudio/api/templates'),
  )
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.body.data.DEFECT, [{ label: '专项排查', text: '请排查事项 #{code} 的根因。' }])
  // Types not overridden keep the shipped list.
  assert.deepEqual(reply.body.data.REQUIREMENT, config.templates.REQUIREMENT)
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

test('mock image preview bypasses the JSON envelope and decodes the name', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/mock/images/diagram.svg'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.raw.contentType, 'image/svg+xml')
  assert.equal(reply.raw.data, '<svg/>')

  const missing = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/mock/images/missing.svg'),
  )
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'NOT_FOUND')
})

test('image proxy requires src and returns raw bytes', async () => {
  let captured
  const reply = await dispatch(
    {},
    makeService({
      fetchImage: async (src) => {
        captured = src
        return { contentType: 'image/png', data: Buffer.from([1, 2, 3]) }
      },
    }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/images?src=https%3A%2F%2Fcdn.coding.net%2Fa.png'),
  )
  assert.equal(reply.status, 200)
  assert.equal(captured, 'https://cdn.coding.net/a.png')
  assert.equal(reply.raw.contentType, 'image/png')
  assert.ok(Buffer.isBuffer(reply.raw.data))

  const missing = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/images'))
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'INVALID_ARGUMENT')
})

test('image diagnosis returns a reason instead of a broken image', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/images/diagnose?src=https%3A%2F%2Fcdn.coding.net%2Fa.png'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data.kind, 'not-found')
  assert.equal(reply.body.data.status, 404)
  assert.match(reply.body.data.message, /404/)

  const missing = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/images/diagnose'),
  )
  assert.equal(missing.status, 400)
})

test('session route returns the issue binding', async () => {
  const binding = {
    sessionId: 'ds-route',
    team: '',
    project: 'demo',
    issueCode: 1,
    issueType: 'REQUIREMENT',
    title: 'demo',
    updatedAt: Date.now(),
  }
  const kvStore = { get: async () => binding, set: async () => {}, delete: async () => {} }
  const reply = await dispatch(
    {},
    makeService({ kvStore }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/ds-route'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data.sessionId, 'ds-route')
  assert.equal(reply.body.data.issueCode, 1)
  assert.equal('artifacts' in reply.body.data, false)
})

test('session route answers null for a conversation without a binding', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/missing'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data, null)
})

test('session route answers null for an iteration conversation', async () => {
  // The composer actions are issue-specific; an iteration binding must not be
  // handed to them as if it carried an issue code.
  const binding = {
    sessionId: 'ds-iteration',
    team: '',
    project: 'demo',
    iterationCode: '2026-07',
    iterationName: '七月冲刺',
    updatedAt: Date.now(),
  }
  const kvStore = { get: async () => binding, set: async () => {}, delete: async () => {} }
  const reply = await dispatch(
    {},
    makeService({ kvStore }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/ds-iteration'),
  )
  assert.equal(reply.status, 200)
  assert.equal(reply.body.data, null)
})

test('iteration session route rejects a body without an iteration code', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/iteration', 'POST', { project: 'demo' }),
  )
  assert.equal(reply.status, 400)
  assert.equal(reply.body.error.code, 'INVALID_ARGUMENT')
})

test('adopt route reads the scope the body names', async () => {
  // An untreated conversation has no binding for either scope: the route must
  // reach the shared adopt path and answer with its own refusal.
  const iteration = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/ds-target/adopt', 'POST', { project: 'demo', iterationCode: '2026-07' }),
  )
  assert.equal(iteration.status, 404)
  assert.equal(iteration.body.error.code, 'NOT_FOUND')

  const issue = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/ds-target/adopt', 'POST', { project: 'demo', issueCode: 7 }),
  )
  assert.equal(issue.status, 404)

  const invalid = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions/ds-target/adopt', 'POST', { project: 'demo' }),
  )
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error.code, 'INVALID_ARGUMENT')
})

test('credential status route returns reference metadata without a value', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/credentials/status?ref=CODING_ACCESS_TOKEN'),
  )
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.body.data, {
    ref: 'CODING_ACCESS_TOKEN',
    configured: true,
    writable: true,
  })
  assert.equal('value' in reply.body.data, false)
})

test('credential write routes never return the token value', async () => {
  const saved = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/credentials', 'POST', {
      ref: 'CODING_ACCESS_TOKEN',
      value: 'secret-token',
    }),
  )
  assert.equal(saved.status, 200)
  assert.equal(saved.body.data.configured, true)
  assert.equal('value' in saved.body.data, false)

  const usernameOnly = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/credentials', 'POST', {
      ref: 'CODING_ACCESS_TOKEN',
      value: '',
      username: 'alice',
    }),
  )
  assert.equal(usernameOnly.status, 200)
  assert.equal(usernameOnly.body.data.username, 'alice')
  assert.equal('value' in usernameOnly.body.data, false)

  const cleared = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/credentials/clear', 'POST', { ref: 'CODING_ACCESS_TOKEN' }),
  )
  assert.equal(cleared.status, 200)
  assert.equal(cleared.body.data.configured, false)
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

test('issue list route forwards assignee and priority filters', async () => {
  let captured
  const reply = await dispatch(
    {},
    makeService({
      listIssues: async (project, query) => {
        captured = { project, query }
        return { value: [], stale: false, fetchedAt: 2 }
      },
    }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/projects/demo/issues?assignee=7&priority=2&keyword=import'),
  )
  assert.equal(reply.status, 200)
  assert.equal(captured.project, 'demo')
  assert.deepEqual(captured.query.assignees, ['7'])
  assert.deepEqual(captured.query.priorities, ['2'])
  assert.equal(captured.query.keyword, 'import')
})

test('issue list route keeps repeated filter values', async () => {
  let captured
  await dispatch(
    {},
    makeService({
      listIssues: async (project, query) => {
        captured = { project, query }
        return { value: [], stale: false, fetchedAt: 2 }
      },
    }),
    {},
    config,
    logger,
    makeReq('/devstudio/api/projects/demo/issues?status=1&status=2&type=REQUIREMENT&type=DEFECT&statusType=TODO&statusType=PROCESSING'),
  )
  assert.deepEqual(captured.query.statusIds, ['1', '2'])
  assert.deepEqual(captured.query.types, ['REQUIREMENT', 'DEFECT'])
  assert.deepEqual(captured.query.statusTypes, ['TODO', 'PROCESSING'])
})

test('invalid issue code is rejected with 400', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/projects/demo/issues/abc'))
  assert.equal(reply.status, 400)
  assert.equal(reply.body.error.code, 'INVALID_ARGUMENT')
})

test('route handler leaves auth to the host and reads no undeclared service', async () => {
  // Mirror Cordis's inject guard: `ctx.get(name)` throws unless `name` is in the
  // plugin's exported `inject`. This is the check that the real 0.3.0 host applied
  // to `connection.admit()`, while the old fake ctx happily returned a stub.
  const declared = new Set(inject)
  let captured
  const ctx = {
    effect(callback) {
      callback()
    },
    get(name) {
      if (!declared.has(name)) throw new Error(`cannot get property "${name}" without inject`)
      return undefined
    },
    webServer: {
      register(route) {
        captured = route
        return () => {}
      },
    },
  }

  registerRoutes(ctx, makeService(), {}, config, logger)
  assert.ok(declared.has('webServer'))
  assert.equal(captured.kind, 'prefix')
  assert.equal(captured.path, '/devstudio')
  // No explicit auth rule: the host's default for a route is `required`.
  assert.equal('auth' in captured, false)

  const res = makeRes()
  await captured.handler(makeReq('/devstudio/api/health'), res)
  assert.equal(res.statusCode, 200)
  assert.equal(JSON.parse(res.body).data.ok, true)
})

test('unknown route is 404 JSON', async () => {
  const reply = await dispatch({}, makeService(), {}, config, logger, makeReq('/devstudio/api/nope'))
  assert.equal(reply.status, 404)
  assert.equal(reply.body.error.code, 'NOT_FOUND')
})

test('invalid session body is rejected before touching the agent', async () => {
  const reply = await dispatch(
    {},
    makeService(),
    {},
    config,
    logger,
    makeReq('/devstudio/api/sessions', 'POST', { project: 'demo' }),
  )
  assert.equal(reply.status, 400)
  assert.equal(reply.body.error.code, 'INVALID_ARGUMENT')
})
