import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isCodingImageHost,
  isPresignedImageUrl,
  normalizeConfig,
  normalizeImageReference,
  resolveCodingImageTarget,
} from '../lib/index.js'

const config = normalizeConfig({ coding: { team: 'acme', gateway: 'https://{team}.coding.net/open-api' } })

test('image references keep signed query strings and complete missing protocols', () => {
  const unsigned = 'http://thumbor.coding.udp.cntaiping.com/unsafe/minio%3A9000%2Fbucket%2Fa.png%3FX-Amz-Signature%3Dabc'
  assert.equal(normalizeImageReference(unsigned).value, unsigned)
  assert.equal(isPresignedImageUrl(unsigned), true)

  const protocolRelative = normalizeImageReference('//cdn.coding.net/a.png')
  assert.equal(protocolRelative.value, 'https://cdn.coding.net/a.png')
  assert.equal(protocolRelative.absolute, true)

  const schemeLess = normalizeImageReference('thumbor.coding.udp.cntaiping.com/unsafe/a.png')
  assert.equal(schemeLess.value, 'https://thumbor.coding.udp.cntaiping.com/unsafe/a.png')
  assert.equal(schemeLess.absolute, true)

  const relative = normalizeImageReference('/api/files/a.png')
  assert.equal(relative.absolute, false)
  assert.equal(normalizeImageReference('images/a.png').absolute, false)
  assert.equal(normalizeImageReference('logo.png').absolute, false)

  const htmlEncoded = normalizeImageReference('https://cdn.coding.net/a.png?x=1&amp;y=2')
  assert.equal(htmlEncoded.value, 'https://cdn.coding.net/a.png?x=1&y=2')
})

test('signed thumbor paths and query signatures are detected without decoding failures', () => {
  assert.equal(
    isPresignedImageUrl('https://thumbor.test/unsafe/minio%3A9000%2Fa.png%3FX-Amz-Signature%3Dabc'),
    true,
  )
  assert.equal(isPresignedImageUrl('https://cdn.coding.net/a.png?Signature=abc&Expires=1'), true)
  assert.equal(isPresignedImageUrl('https://cdn.coding.net/a.png'), false)
  assert.equal(isCodingImageHost('thumbor.coding.udp.cntaiping.com'), true)
  assert.equal(isCodingImageHost('cdn.coding.net'), true)
  assert.equal(isCodingImageHost('cdn.example.com'), false)
})

test('relative image paths resolve against the CODING host and unsafe hosts are rejected', () => {
  const relative = resolveCodingImageTarget('/api/files/a.png', config)
  assert.equal(relative.url, 'https://acme.coding.net/api/files/a.png')
  assert.equal(relative.requiresAuth, true)

  const signed = resolveCodingImageTarget(
    'http://thumbor.coding.udp.cntaiping.com/unsafe/minio%3A9000%2Fa.png%3FX-Amz-Signature%3Dabc',
    config,
  )
  assert.equal(signed.requiresAuth, false)

  assert.throws(() => resolveCodingImageTarget('https://evil.example/a.png', config), (error) => error.code === 'FORBIDDEN')
  assert.throws(() => resolveCodingImageTarget('data:image/png;base64,AAAA', config), (error) => error.code === 'INVALID_ARGUMENT')
})
