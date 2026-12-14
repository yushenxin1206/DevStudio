import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  ACTION_WHITELIST_WILDCARD,
  CodingService,
  DEFAULT_ACTION_WHITELIST,
  isActionWhitelisted,
  normalizeActionWhitelist,
  normalizeConfig,
} from '../lib/index.js'

const logger = { info() {}, warn() {}, error() {}, debug() {} }

function mockConfig(actionWhitelist) {
  return normalizeConfig({
    coding: {
      mode: 'mock',
      team: 'acme',
      gateway: 'https://acme.coding.net/open-api',
      actionWhitelist,
    },
    workspace: { root: mkdtempSync(join(tmpdir(), 'dsh-whitelist-')) },
  })
}

test('a single wildcard entry allows every Action name', () => {
  assert.equal(ACTION_WHITELIST_WILDCARD, '*')
  assert.deepEqual(normalizeActionWhitelist(['*']), ['*'])
  assert.equal(isActionWhitelisted(['*'], 'DescribeIssue'), true)
  assert.equal(isActionWhitelisted(['*'], 'ArchiveProject'), true)
  assert.equal(isActionWhitelisted(normalizeConfig({ coding: { actionWhitelist: ['*'] } }).coding.actionWhitelist, 'DeleteProject'), true)
})

test('wildcard mixed with concrete Actions still opens everything', () => {
  const mixed = normalizeActionWhitelist([' * ', 'DescribeIssue', '', 'DeleteProject', 'DeleteProject'])
  assert.deepEqual(mixed, ['*', 'DescribeIssue', 'DeleteProject'])
  assert.equal(isActionWhitelisted(mixed, 'CreateIssueComment'), true)
  assert.equal(isActionWhitelisted(mixed, 'UnlistedAction'), true)

  // Without a wildcard the list stays exact and case-sensitive.
  assert.equal(isActionWhitelisted(['DescribeIssue'], 'describeIssue'), false)
  assert.equal(isActionWhitelisted(['DescribeIssue'], 'DescribeIssueList'), false)
})

test('blank entries and an empty config still allow nothing', () => {
  assert.deepEqual(normalizeActionWhitelist([]), [])
  assert.deepEqual(normalizeActionWhitelist(['', '   ', '\t']), [])
  assert.deepEqual(normalizeConfig({ coding: { actionWhitelist: [] } }).coding.actionWhitelist, [])
  assert.equal(isActionWhitelisted([], 'DescribeIssue'), false)

  // A non-array still falls back to the built-in defaults.
  assert.deepEqual(normalizeActionWhitelist(undefined), [...DEFAULT_ACTION_WHITELIST])
})

test('service applies the wildcard and empty whitelist at the call gate', async () => {
  const wildcard = new CodingService({}, mockConfig(['*']), logger)
  await assert.rejects(
    () => wildcard.callOpenApi('ArchiveProject', {}),
    (error) => !/不在允许列表/.test(error.message),
    'wildcard must let an unlisted Action reach the client',
  )

  const mixed = new CodingService({}, mockConfig(['DescribeIssue', '*']), logger)
  await assert.rejects(
    () => mixed.callOpenApi('ArchiveProject', {}),
    (error) => !/不在允许列表/.test(error.message),
  )

  const empty = new CodingService({}, mockConfig([]), logger)
  await assert.rejects(() => empty.callOpenApi('DescribeIssue', {}), /不在允许列表/)
})
