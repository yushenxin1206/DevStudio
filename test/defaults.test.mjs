import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'yaml'
import {
  Config,
  DEFAULT_CONFIG,
  DEFAULT_GATEWAY,
  DEFAULT_INSTRUCTION_TEMPLATES,
  DEFAULT_WEB_URL,
  defaultFieldValue,
  defaultInstructionTemplates,
  normalizeConfig,
  normalizeInstructionTemplates,
  templatesForIssueType,
} from '../lib/index.js'

function resolved(value) {
  return typeof value?.get === 'function' ? value.get() : value
}

test('schema, normalizer and the settings form share one default gateway', () => {
  assert.equal(normalizeConfig({}).coding.gateway, DEFAULT_GATEWAY)
  assert.equal(resolved(Config({}).coding.gateway), DEFAULT_GATEWAY)
  assert.equal(defaultFieldValue(['coding', 'gateway']), DEFAULT_GATEWAY)
  assert.equal(normalizeConfig({}).coding.webUrl, DEFAULT_WEB_URL)
  assert.equal(resolved(Config({}).coding.webUrl), DEFAULT_WEB_URL)
  assert.equal(defaultFieldValue(['coding', 'webUrl']), DEFAULT_WEB_URL)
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
  assert.deepEqual(normalized.templates, DEFAULT_CONFIG.templates)
})

test('instruction templates normalize per type and fall back to DEFAULT', () => {
  const customized = normalizeInstructionTemplates({
    DEFECT: [
      { label: ' 专项排查 ', text: ' 请排查 #{code} ' },
      { label: '', text: '丢弃' },
    ],
  })
  assert.deepEqual(customized.DEFECT, [{ label: '专项排查', text: '请排查 #{code}' }])
  // A partial override keeps the shipped lists for the other types.
  assert.deepEqual(customized.REQUIREMENT, DEFAULT_INSTRUCTION_TEMPLATES.REQUIREMENT)
  assert.deepEqual(
    templatesForIssueType(customized, 'UNKNOWN'),
    DEFAULT_INSTRUCTION_TEMPLATES.DEFAULT,
  )

  // Drafts must not mutate the shipped defaults.
  const draft = defaultInstructionTemplates()
  draft.DEFECT.length = 0
  assert.ok(DEFAULT_INSTRUCTION_TEMPLATES.DEFECT.length > 0)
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
