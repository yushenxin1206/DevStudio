import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encodeCredential, parseCredentialValue } from '../lib/index.js'

test('credential values keep username and token together', () => {
  const encoded = encodeCredential('alice', 'secret-token')
  assert.deepEqual(parseCredentialValue(encoded), { username: 'alice', token: 'secret-token' })
})

test('legacy raw credential values still resolve as tokens', () => {
  assert.deepEqual(parseCredentialValue('secret-token'), { token: 'secret-token' })
  assert.deepEqual(parseCredentialValue(''), {})
})
