import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'yaml'
import {
  Config,
  DEFAULT_CONFIG,
  DEFAULT_GATEWAY,
  defaultFieldValue,
  normalizeConfig,
} from '../lib/index.js'

function resolved(value) {
  return typeof value?.get === 'function' ? value.get() : value
}

test('schema, normalizer and the settings form share one default gateway', () => {
  assert.equal(normalizeConfig({}).coding.gateway, DEFAULT_GATEWAY)
  assert.equal(resolved(Config({}).coding.gateway), DEFAULT_GATEWAY)
  assert.equal(defaultFieldValue(['coding', 'gateway']), DEFAULT_GATEWAY)
  assert.equal(defaultFieldValue(['coding', 'gitHost']), DEFAULT_CONFIG.coding.gitHost)
  assert.deepEqual(defaultFieldValue(['coding', 'actionWhitelist']), DEFAULT_CONFIG.coding.actionWhitelist)
  assert.equal(defaultFieldValue(['cache', 'projectsTtlMs']), DEFAULT_CONFIG.cache.projectsTtlMs)
})

test('every normalized field falls back to the shared default', () => {
  const normalized = normalizeConfig({})
  for (const [key, value] of Object.entries(DEFAULT_CONFIG.coding)) {
    if (key === 'actionWhitelist') assert.deepEqual(normalized.coding[key], value)
    else assert.equal(normalized.coding[key], value, `coding.${key}`)
  }
  for (const [key, value] of Object.entries(DEFAULT_CONFIG.cache)) {
    assert.equal(normalized.cache[key], value, `cache.${key}`)
  }
})

function flatten(rows) {
  return rows.flatMap((row) => [
    row,
    ...(Array.isArray(row?.insert) ? flatten(row.insert) : []),
    ...(Array.isArray(row?.config) ? flatten(row.config) : []),
  ])
}

test('packaged cordis.patch.yml matches the code defaults', async () => {
  const text = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const entry = flatten(parse(text)).find((row) => row?.id === 'devstudio')
  assert.ok(entry, 'cordis.patch.yml is missing the devstudio entry')
  assert.equal(entry.config.coding.gateway, DEFAULT_GATEWAY)
  for (const [key, value] of Object.entries(entry.config.coding)) {
    assert.deepEqual(value, DEFAULT_CONFIG.coding[key], `cordis.patch.yml coding.${key}`)
  }
  for (const [key, value] of Object.entries(entry.config.cache)) {
    assert.equal(value, DEFAULT_CONFIG.cache[key], `cordis.patch.yml cache.${key}`)
  }
})
