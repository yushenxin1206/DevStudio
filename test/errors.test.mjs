import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CodingError, mapEnvelopeError, mapUpstreamStatus, toErrorPayload } from '../lib/index.js'

test('mapUpstreamStatus covers auth, permission, rate limit and 5xx', () => {
  assert.equal(mapUpstreamStatus(401, '').code, 'AUTH_EXPIRED')
  assert.equal(mapUpstreamStatus(403, '').code, 'FORBIDDEN')
  assert.equal(mapUpstreamStatus(404, '').code, 'NOT_FOUND')
  assert.equal(mapUpstreamStatus(429, '').code, 'RATE_LIMITED')
  assert.equal(mapUpstreamStatus(500, 'boom').code, 'UPSTREAM_ERROR')
})

test('mapEnvelopeError keeps the upstream message for unknown errors', () => {
  const error = mapEnvelopeError({ Code: 'InvalidParameter', Message: '项目不存在' })
  assert.equal(error.code, 'UPSTREAM_ERROR')
  assert.match(error.message, /项目不存在/)
  assert.equal(mapEnvelopeError({ Code: 'AuthFailure', Message: 'expired' }).code, 'AUTH_EXPIRED')
})

test('toErrorPayload maps http status and hides internals', () => {
  const payload = toErrorPayload(new CodingError('RATE_LIMITED', 'slow down', 2))
  assert.equal(payload.status, 429)
  assert.deepEqual(payload.body, { error: { code: 'RATE_LIMITED', message: 'slow down', retryAfter: 2 } })

  const unknown = toErrorPayload(new Error('boom'))
  assert.equal(unknown.status, 500)
  assert.equal(unknown.body.error.code, 'UPSTREAM_ERROR')
})
