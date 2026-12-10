import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CodingError, mapEnvelopeError, mapUpstreamStatus, readEnvelope, toErrorPayload } from '../lib/index.js'

test('mapUpstreamStatus covers auth, permission, rate limit and 5xx', () => {
  assert.equal(mapUpstreamStatus(401, '').code, 'AUTH_EXPIRED')
  assert.equal(mapUpstreamStatus(403, '').code, 'FORBIDDEN')
  assert.equal(mapUpstreamStatus(404, '').code, 'NOT_FOUND')
  assert.equal(mapUpstreamStatus(429, '').code, 'RATE_LIMITED')
  assert.equal(mapUpstreamStatus(500, 'boom').code, 'UPSTREAM_ERROR')
})

test('mapEnvelopeError maps documented CODING error codes', () => {
  const invalid = mapEnvelopeError({ Code: 'InvalidParameter', Message: '项目不存在' })
  assert.equal(invalid.code, 'INVALID_ARGUMENT')
  assert.match(invalid.message, /项目不存在/)
  assert.equal(invalid.upstreamCode, 'InvalidParameter')

  const missing = mapEnvelopeError({ Code: 'ResourceNotFound', Message: 'missing' })
  assert.equal(missing.code, 'NOT_FOUND')
  assert.equal(missing.upstreamCode, 'ResourceNotFound')

  assert.equal(mapEnvelopeError({ Code: 'AuthFailure', Message: 'expired' }).code, 'AUTH_EXPIRED')
  assert.equal(mapEnvelopeError({ Code: 'RequestLimitExceeded', Message: 'slow' }).code, 'RATE_LIMITED')
  assert.equal(mapEnvelopeError({ Code: 'OperationDenied', Message: 'denied' }).code, 'FORBIDDEN')
})

test('readEnvelope keeps the upstream RequestId on success and failure', () => {
  const ok = readEnvelope({ Response: { Issue: { Code: 1 } }, RequestId: 'req-1' })
  assert.equal(ok.requestId, 'req-1')
  assert.equal(ok.data.Issue.Code, 1)

  assert.throws(
    () => readEnvelope({ Response: { Error: { Code: 'ResourceNotFound', Message: 'missing' } }, RequestId: 'req-2' }),
    (error) => error.code === 'NOT_FOUND' && error.requestId === 'req-2',
  )
})

test('toErrorPayload maps http status and hides internals', () => {
  const payload = toErrorPayload(new CodingError('RATE_LIMITED', 'slow down', 2))
  assert.equal(payload.status, 429)
  assert.deepEqual(payload.body, { error: { code: 'RATE_LIMITED', message: 'slow down', retryAfter: 2 } })

  const unknown = toErrorPayload(new Error('boom'))
  assert.equal(unknown.status, 500)
  assert.equal(unknown.body.error.code, 'UPSTREAM_ERROR')
})
