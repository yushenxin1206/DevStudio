import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyImageFailure,
  codingBaseUrl,
  getSignedUrlExpiry,
  imageRequestHeaders,
  isCodingImageHost,
  isPresignedImageUrl,
  isSignedUrlExpired,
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

test('real thumbor sample keeps its encoded path and never gets Authorization', () => {
  const sample =
    'http://thumbor.coding.udp.cntaiping.com/unsafe/minio%3A9000%2Fbucket%2Fa.png%3FX-Amz-Signature%3Dabc%2Fdef%3D'
  const target = resolveCodingImageTarget(sample, config)
  assert.equal(target.url, sample)
  assert.equal(target.requiresAuth, false)
  assert.equal(target.protocol, 'http:')
  assert.equal(target.host, 'thumbor.coding.udp.cntaiping.com')

  const headers = imageRequestHeaders(target, config, 'should-not-be-sent')
  assert.equal(headers.Authorization, undefined)
  assert.equal(headers.Referer, 'https://acme.coding.net/')

  const unsigned = resolveCodingImageTarget('https://acme.coding.net/a.png', config)
  assert.equal(imageRequestHeaders(unsigned, config, 'token-value').Authorization, 'token token-value')
})

test('allowed hosts accept explicit ports and relative paths use the gateway origin', () => {
  assert.equal(codingBaseUrl(config), 'https://acme.coding.net')
  const withPort = resolveCodingImageTarget(
    'http://thumbor.coding.udp.cntaiping.com:8080/unsafe/a.png',
    config,
  )
  assert.equal(withPort.port, '8080')
  assert.equal(withPort.host, 'thumbor.coding.udp.cntaiping.com')

  const noTeam = normalizeConfig({ coding: { team: '', gateway: 'https://{team}.coding.net/open-api' } })
  assert.equal(codingBaseUrl(noTeam), undefined)
  assert.throws(() => resolveCodingImageTarget('/api/files/a.png', noTeam), (error) => error.code === 'INVALID_ARGUMENT')
})

test('signed expiry is parsed from encoded thumbor paths', () => {
  const expired =
    'http://thumbor.coding.udp.cntaiping.com/unsafe/a%3FX-Amz-Date%3D20200101T000000Z%26X-Amz-Expires%3D3600%26X-Amz-Signature%3Dabc'
  const future =
    'http://thumbor.coding.udp.cntaiping.com/unsafe/a%3FX-Amz-Date%3D20990101T000000Z%26X-Amz-Expires%3D3600%26X-Amz-Signature%3Dabc'
  assert.equal(getSignedUrlExpiry(expired), Date.UTC(2020, 0, 1, 1, 0, 0))
  assert.equal(isSignedUrlExpired(expired), true)
  assert.equal(isSignedUrlExpired(future), false)
  assert.equal(isSignedUrlExpired('https://acme.coding.net/a.png'), false)
})

test('image failures are classified for the UI', () => {
  assert.equal(classifyImageFailure(403, true).kind, 'expired')
  assert.equal(classifyImageFailure(403, false).kind, 'forbidden')
  assert.equal(classifyImageFailure(404, true).kind, 'not-found')
  assert.equal(classifyImageFailure(502, true).kind, 'upstream')
})
