import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  classifyImageFailure,
  classifyImageResponse,
  codingBaseUrl,
  CodingService,
  getSignedUrlExpiry,
  imageRequestHeaders,
  isCodingImageHost,
  isPresignedImageUrl,
  isProjectFilePreviewUrl,
  isSignedUrlExpired,
  isWebAppImageRoute,
  normalizeConfig,
  normalizeImageReference,
  parseUpstreamBody,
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

test('200 responses only succeed when they actually contain an image', () => {
  const html = classifyImageResponse(200, 'text/html; charset=utf-8', true)
  const text = classifyImageResponse(200, 'text/plain', true)
  const image = classifyImageResponse(200, 'image/png', true)
  assert.equal(html.ok, false)
  assert.equal(html.kind, 'not-image')
  assert.equal(text.ok, false)
  assert.equal(text.kind, 'not-image')
  assert.equal(image.ok, true)
  assert.equal(image.kind, 'ok')
  assert.doesNotMatch(html.message, /HTTP|tpl\.coding|主机|白名单|状态码/)
})

test('diagnoseImage distinguishes 200 text, 200 html, 404, and 200 image', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-image-'))
  const config = normalizeConfig({
    coding: { mode: 'mock', team: 'acme', gateway: 'https://acme.coding.net/open-api' },
    workspace: { root },
  })
  const logger = { info() {}, warn() {}, error() {}, debug() {} }
  const service = new CodingService({}, config, logger)
  const originalFetch = globalThis.fetch
  const source = 'https://acme.coding.net/a.png?X-Amz-Signature=abc'
  try {
    const cases = [
      {
        status: 200,
        contentType: 'text/plain',
        kind: 'not-image',
        ok: false,
        body: 'placeholder',
        expectedType: 'text/plain',
      },
      {
        status: 200,
        contentType: 'text/html; charset=utf-8',
        kind: 'not-image',
        ok: false,
        body: '<html>login</html>',
        expectedType: 'text/html',
      },
      {
        status: 404,
        contentType: 'text/html; charset=utf-8',
        kind: 'not-found',
        ok: false,
        body: '<html>not found</html>',
        expectedType: 'text/html',
      },
      {
        status: 200,
        contentType: 'image/png',
        kind: 'ok',
        ok: true,
        body: 'png-bytes',
        expectedType: 'image/png',
      },
    ]
    for (const item of cases) {
      globalThis.fetch = async () =>
        new Response(item.body, {
          status: item.status,
          headers: { 'content-type': item.contentType },
        })
      const result = await service.diagnoseImage(source)
      assert.equal(result.kind, item.kind)
      assert.equal(result.ok, item.ok)
      assert.equal(result.requestedUrl, source)
      assert.equal(result.upstreamUrl, source)
      assert.equal(result.contentType, item.expectedType)
      assert.equal(result.status, item.status)
      assert.doesNotMatch(result.message, /HTTP|acme\.coding\.net|主机|白名单|状态码/)
    }
  } finally {
    globalThis.fetch = originalFetch
    rmSync(root, { recursive: true, force: true })
  }
})

test('upstream JSON bodies expose the CODING error code and message', () => {
  const envelope = parseUpstreamBody(
    '{"Response":{"Error":{"Code":"PermissionDenied","Message":"no access to project file"},"RequestId":"abc"}}',
  )
  assert.equal(envelope.code, 'PermissionDenied')
  assert.equal(envelope.message, 'no access to project file')
  assert.match(envelope.snippet, /PermissionDenied/)

  const lower = parseUpstreamBody('{"error":{"code":"AuthFailure","message":"not logged in"}}')
  assert.equal(lower.code, 'AuthFailure')
  assert.equal(lower.message, 'not logged in')

  const flat = parseUpstreamBody('{"Code":403,"Message":"denied"}')
  assert.equal(flat.code, '403')
  assert.equal(flat.message, 'denied')

  const plain = parseUpstreamBody('{"hello":"world"}')
  assert.equal(plain.code, undefined)
  assert.equal(plain.message, undefined)
  assert.equal(plain.snippet, '{"hello":"world"}')

  const truncated = parseUpstreamBody('{"Response":{"Error":{"Code":"X","Message":"cut')
  assert.equal(truncated.code, 'X')
  assert.equal(truncated.message, 'cut')

  assert.equal(parseUpstreamBody('   '), undefined)
  assert.equal(parseUpstreamBody('<html>login</html>').snippet, '<html>login</html>')
})

test('web-app image routes are told apart from the OpenAPI gateway', () => {
  assert.equal(isWebAppImageRoute('https://acme.coding.net/api/project/1211/files/1/imagePreview'), true)
  assert.equal(isWebAppImageRoute('https://acme.coding.net/open-api'), false)
  assert.equal(isProjectFilePreviewUrl('https://acme.coding.net/api/project/1211/files/1/imagePreview'), true)
  assert.equal(
    isProjectFilePreviewUrl(
      'https://acme.coding.net/api/km/v1/spaces/page/1/blocks/2/external/imagePreview?module=collaboration',
    ),
    false,
  )
})

test('diagnoseImage surfaces the JSON body of a project-file preview request', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-image-'))
  const config = normalizeConfig({
    coding: { mode: 'mock', team: 'acme', gateway: 'https://acme.coding.net/open-api' },
    workspace: { root },
  })
  const ctx = {
    get: (name) =>
      name === 'credentials'
        ? {
            resolve: async () => 'project-file-token',
            describe: async () => ({ configured: true }),
          }
        : undefined,
  }
  const service = new CodingService(ctx, config, { info() {}, warn() {}, error() {}, debug() {} })
  const originalFetch = globalThis.fetch
  const source = '/api/project/1211/files/6551018/imagePreview'
  try {
    const cases = [
      {
        body: '{"Response":{"Error":{"Code":"PermissionDenied","Message":"no access to project file"}}}',
        contentType: 'application/json',
        expected: {
          ok: false,
          kind: 'not-image',
          webSession: true,
          code: 'PermissionDenied',
          message: 'no access to project file',
        },
      },
      {
        body: '{"traceId":"abc","data":null}',
        contentType: 'application/json; charset=utf-8',
        expected: { ok: false, kind: 'not-image', webSession: true },
      },
      {
        body: 'png-bytes',
        contentType: 'image/png',
        expected: { ok: true, kind: 'ok', webSession: undefined },
      },
    ]
    for (const item of cases) {
      globalThis.fetch = async () =>
        new Response(item.body, { status: 200, headers: { 'content-type': item.contentType } })
      const result = await service.diagnoseImage(source)
      assert.equal(result.ok, item.expected.ok)
      assert.equal(result.kind, item.expected.kind)
      assert.equal(result.status, 200)
      assert.equal(result.upstreamUrl, 'https://acme.coding.net/api/project/1211/files/6551018/imagePreview')
      assert.equal(result.requiresWebSession, item.expected.webSession)
      if (item.expected.code) {
        assert.equal(result.upstreamCode, item.expected.code)
        assert.equal(result.upstreamMessage, item.expected.message)
        assert.match(result.message, /项目文件/)
        assert.match(result.message, /网页登录/)
      } else if (item.expected.ok) {
        assert.equal(result.upstreamCode, undefined)
        assert.equal(result.upstreamBody, undefined)
      } else {
        assert.match(result.upstreamBody, /traceId/)
        assert.equal(result.upstreamCode, undefined)
      }
    }
  } finally {
    globalThis.fetch = originalFetch
    rmSync(root, { recursive: true, force: true })
  }
})

test('diagnoseImage returns both addresses for expired images without fetching', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-image-'))
  const config = normalizeConfig({
    coding: { mode: 'mock', team: 'acme', gateway: 'https://acme.coding.net/open-api' },
    workspace: { root },
  })
  const service = new CodingService({}, config, {
    info() {},
    warn() {},
    error() {},
    debug() {},
  })
  const originalFetch = globalThis.fetch
  const source =
    'http://thumbor.coding.udp.cntaiping.com/unsafe/a%3FX-Amz-Date%3D20200101T000000Z%26X-Amz-Expires%3D3600%26X-Amz-Signature%3Dabc'
  try {
    let fetched = false
    globalThis.fetch = async () => {
      fetched = true
      return new Response('should not fetch')
    }
    const result = await service.diagnoseImage(source)
    assert.equal(fetched, false)
    assert.equal(result.kind, 'expired')
    assert.equal(result.requestedUrl, source)
    assert.equal(result.upstreamUrl, source)
    assert.equal(result.status, 403)
  } finally {
    globalThis.fetch = originalFetch
    rmSync(root, { recursive: true, force: true })
  }
})
