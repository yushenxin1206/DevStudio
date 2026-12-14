import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import {
  BUNDLED_SKILL_RANK,
  BundledSkillCatalog,
  createBundledSkillProvider,
  dispatch,
  instrumentSkillRegistry,
  normalizeConfig,
  parseSkillDocument,
  readBundledSkills,
} from '../lib/index.js'

const logger = { info() {}, warn() {}, error() {} }

async function writeSkill(root, name, frontmatter, body = `# ${name}\n\nBody for ${name}.`) {
  const directory = join(root, name)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'SKILL.md'),
    `---\n${frontmatter}\n---\n\n${body}\n`,
    'utf8',
  )
}

test('parseSkillDocument enforces DSH frontmatter rules', () => {
  const parsed = parseSkillDocument(`---\nname: my-skill\ndescription: Does a thing.\nwhenToUse: When needed.\n---\n\n# Body\n`)
  assert.deepEqual(parsed, {
    name: 'my-skill',
    description: 'Does a thing.',
    whenToUse: 'When needed.',
    content: '# Body',
  })
  assert.equal(parseSkillDocument('# no frontmatter'), undefined)
  assert.equal(parseSkillDocument('---\nname: My Skill\ndescription: x\n---\n'), undefined)
  assert.equal(parseSkillDocument('---\nname: ok\ndescription: ""\n---\n'), undefined)
  assert.equal(parseSkillDocument('---\nname: ok\n---\n'), undefined)
})

test('readBundledSkills discovers directory bundles and flat files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    await writeSkill(root, 'broken-name', 'name: Broken Name\ndescription: invalid.')
    await writeFile(join(root, 'flat-skill.md'), '---\nname: flat-skill\ndescription: Flat.\n---\n\n# Flat\n', 'utf8')
    await writeFile(join(root, 'ignored.txt'), 'not a skill', 'utf8')

    const skills = await readBundledSkills(root, logger)
    assert.deepEqual(skills.map((skill) => skill.name), ['alpha-skill', 'flat-skill'])
    assert.equal(skills[1].content, '# Flat')
    assert.equal(skills[1].directory, root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('bundled provider exposes rank 600 and omits disabled skills', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    await writeSkill(root, 'beta-skill', 'name: beta-skill\ndescription: Beta.')
    const disabled = new Set(['beta-skill'])
    const provider = createBundledSkillProvider({
      root,
      logger,
      isDisabled: () => disabled,
    })

    const candidates = await provider.list({})
    assert.equal(candidates.length, 1)
    assert.equal(candidates[0].name, 'alpha-skill')
    assert.equal(candidates[0].rank, BUNDLED_SKILL_RANK)
    assert.equal(candidates[0].source, 'bundled')
    assert.equal(candidates[0].provider, 'devstudio-bundled')
    assert.deepEqual(candidates[0].invocation, { modelInvocable: true, userInvocable: true })

    const definition = await provider.get(candidates[0], {})
    assert.equal(definition.content, '# alpha-skill\n\nBody for alpha-skill.')
    assert.equal(definition.resourceBase.kind, 'directory')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skill config normalizes duplicate and blank names', () => {
  const config = normalizeConfig({ skills: { disabled: ['a', 'a', ' ', 7, 'b'] } })
  assert.deepEqual(config.skills.disabled, ['a', 'b'])
  assert.deepEqual(normalizeConfig({}).skills.disabled, [])
})

test('catalog reports the winning catalog entry returned by the registry', async () => {
  const home = await mkdtemp(join(tmpdir(), 'devstudio-home-'))
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  const previous = process.env.DSH_HOME
  try {
    process.env.DSH_HOME = home
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    // The plugin does not guess which file wins: the merged registry is the
    // only authority, so a same-name user skill shows up as `user-dsh`.
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set() },
      () => ({
        registerProvider: () => () => {},
        list: async () => [{
          name: 'alpha-skill',
          description: 'Alpha.',
          source: 'user-dsh',
          provider: 'filesystem',
          invocation: { modelInvocable: true, userInvocable: true },
        }],
      }),
    )
    const view = await catalog.list()
    assert.deepEqual(view.skills[0].active, { source: 'user-dsh', provider: 'filesystem' })
    assert.equal(view.managedRoot, join(home, 'devstudio', 'skills'))
    assert.deepEqual(view.registration, {
      provider: false,
      providerError: '插件托管目录未初始化',
      runtime: {},
    })
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})

test('managed skills upload as folders, preserve files, replace atomically, and delete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  const managedRoot = await mkdtemp(join(tmpdir(), 'devstudio-managed-'))
  const runtime = { lastAt: '2026-01-01T00:00:00.000Z', lastCount: 1 }
  let invalidations = 0
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set() },
      () => ({ registerProvider: () => () => {}, list: async () => [] }),
      {
        root: managedRoot,
        invalidate: () => { invalidations += 1 },
        registration: () => ({ provider: true, runtime }),
      },
    )
    const gamma = '---\nname: gamma-skill\ndescription: Gamma.\n---\n\n# Gamma\n'
    const folder = [
      { path: 'gamma-folder/SKILL.md', content: gamma },
      { path: 'gamma-folder/scripts/run.sh', content: '#!/bin/sh\necho gamma\n' },
      { path: 'gamma-folder/templates/example.md', content: '# Template\n' },
    ]
    const result = await catalog.upload(folder, 'fail')
    assert.deepEqual(result.imported, ['gamma-skill'])
    assert.match(result.warnings[0], /gamma-folder.*gamma-skill/)
    assert.equal(await readFile(join(managedRoot, 'gamma-skill', 'SKILL.md'), 'utf8'), gamma)
    assert.equal(
      await readFile(join(managedRoot, 'gamma-skill', 'scripts', 'run.sh'), 'utf8'),
      '#!/bin/sh\necho gamma\n',
    )
    assert.equal(invalidations, 1)

    const view = await catalog.list()
    assert.deepEqual(view.registration, { provider: true, runtime })
    const managed = view.skills.find((skill) => skill.origin === 'managed')
    assert.equal(managed.name, 'gamma-skill')
    assert.equal(managed.editable, true)
    assert.equal(managed.deletable, true)
    // No registry summary means the page must not claim the agent can see it.
    assert.equal(managed.active, null)
    assert.deepEqual(managed.files.map((file) => file.path), ['scripts/run.sh', 'templates/example.md'])

    const noSkill = [{ path: 'empty-folder/readme.md', content: '# no skill\n' }]
    await assert.rejects(
      catalog.upload(noSkill, 'fail'),
      (error) => error.status === 422 && error.details.errors[0].reason.includes('缺少 SKILL.md'),
    )

    const traversal = [
      { path: 'bad-folder/SKILL.md', content: gamma },
      { path: 'bad-folder/../evil.txt', content: 'nope' },
    ]
    await assert.rejects(
      catalog.upload(traversal, 'fail'),
      (error) => error.status === 422 && error.details.errors[0].reason.includes('非法片段'),
    )
    const absolute = [
      { path: 'bad-folder/SKILL.md', content: gamma },
      { path: '/etc/passwd', content: 'nope' },
    ]
    await assert.rejects(
      catalog.upload(absolute, 'fail'),
      (error) => error.status === 422 && error.details.errors[0].reason.includes('绝对路径'),
    )

    const invalid = [
      { path: 'bad-folder/SKILL.md', content: '---\nname: Bad Name\ndescription: x\n---\n\n# Bad\n' },
    ]
    await assert.rejects(
      catalog.upload(invalid, 'fail'),
      (error) => error.status === 422 && error.details.errors[0].reason.includes('命名规则'),
    )
    assert.equal(await readFile(join(managedRoot, 'gamma-skill', 'SKILL.md'), 'utf8'), gamma)

    await assert.rejects(
      catalog.upload(folder, 'fail'),
      (error) => error.status === 409 && error.details.conflicts[0].existing === 'managed',
    )

    const replacement = [
      { path: 'gamma-folder/SKILL.md', content: gamma.replace('Gamma.', 'Gamma v2.') },
    ]
    const overwritten = await catalog.upload(replacement, 'overwrite')
    assert.deepEqual(overwritten.overwritten, ['gamma-skill'])
    await assert.rejects(readFile(join(managedRoot, 'gamma-skill', 'scripts', 'run.sh'), 'utf8'))
    await assert.rejects(readFile(join(managedRoot, 'gamma-skill', 'templates', 'example.md'), 'utf8'))

    const edited = '---\nname: gamma-skill\ndescription: Gamma edited.\n---\n\n# Edited\n'
    await catalog.update('gamma-skill', edited)
    assert.equal(await readFile(join(managedRoot, 'gamma-skill', 'SKILL.md'), 'utf8'), edited)

    await catalog.remove('gamma-skill')
    await assert.rejects(readFile(join(managedRoot, 'gamma-skill', 'SKILL.md'), 'utf8'))
    await assert.rejects(
      catalog.remove('alpha-skill'),
      (error) => error.status === 403 && error.message.includes('只读'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(managedRoot, { recursive: true, force: true })
  }
})

test('uploading a bundled name requires overwrite and reports the shadow', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  const managedRoot = await mkdtemp(join(tmpdir(), 'devstudio-managed-'))
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set() },
      () => ({
        registerProvider: () => () => {},
        list: async () => [{
          name: 'alpha-skill',
          description: 'Managed alpha.',
          source: 'plugin',
          provider: 'devstudio-managed',
          invocation: { modelInvocable: true, userInvocable: true },
        }],
      }),
      { root: managedRoot, invalidate: () => {} },
    )
    const shadow = [
      { path: 'wrapper/SKILL.md', content: '---\nname: alpha-skill\ndescription: Managed alpha.\n---\n\n# Managed\n' },
      { path: 'wrapper/assets/config.json', content: '{"ok":true}\n' },
    ]
    await assert.rejects(
      catalog.upload(shadow, 'fail'),
      (error) => error.status === 409 && error.details.conflicts[0].existing === 'bundled',
    )
    const result = await catalog.upload(shadow, 'overwrite')
    assert.deepEqual(result.shadowedBundled, ['alpha-skill'])
    assert.equal(await readFile(join(managedRoot, 'alpha-skill', 'assets', 'config.json'), 'utf8'), '{"ok":true}\n')
    const view = await catalog.list()
    const bundled = view.skills.find((skill) => skill.origin === 'bundled')
    const managed = view.skills.find((skill) => skill.origin === 'managed')
    assert.equal(bundled.readonly, true)
    assert.equal(bundled.deletable, false)
    // Both rows show the same winner: the managed copy shadows the bundled one.
    assert.deepEqual(bundled.active, { source: 'plugin', provider: 'devstudio-managed' })
    assert.deepEqual(managed.active, { source: 'plugin', provider: 'devstudio-managed' })
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(managedRoot, { recursive: true, force: true })
  }
})

test('provider reports the last catalog call so the page can explain missing skills', async () => {
  const managedRoot = await mkdtemp(join(tmpdir(), 'devstudio-managed-'))
  try {
    await writeSkill(managedRoot, 'gamma-skill', 'name: gamma-skill\ndescription: Gamma.')
    const runtime = {}
    const provider = createBundledSkillProvider({
      root: managedRoot,
      logger,
      isDisabled: () => new Set(),
      providerName: 'devstudio-managed',
      source: 'plugin',
      rank: 500,
      onList: (next) => { Object.assign(runtime, next) },
    })

    const candidates = await provider.list({})
    assert.equal(candidates.length, 1)
    assert.equal(candidates[0].rank, 500)
    assert.equal(candidates[0].source, 'plugin')
    assert.equal(runtime.lastCount, 1)
    assert.equal(runtime.lastScoped, false)
    assert.equal(runtime.lastCwd, null)
    assert.match(runtime.lastAt, /^\d{4}-\d{2}-\d{2}T/)

    const catalog = new BundledSkillCatalog(
      { root: managedRoot, logger, isDisabled: () => new Set() },
      () => undefined,
      { root: managedRoot, invalidate: () => {}, registration: () => ({ provider: true, runtime }) },
    )
    const view = await catalog.list()
    assert.equal(view.registration.provider, true)
    assert.equal(view.registration.runtime.lastCount, 1)
  } finally {
    await rm(managedRoot, { recursive: true, force: true })
  }
})

test('agent-scoped catalog reads are recorded and global page scans are not', async () => {
  const observations = []
  const summary = {
    name: 'alpha-skill',
    description: 'Alpha.',
    source: 'user-dsh',
    provider: 'filesystem',
    invocation: { modelInvocable: true, userInvocable: true },
  }
  const registry = {
    snapshot: async (options = {}) => {
      if (options.scope === 'boom') throw new Error('provider failed')
      return { skills: [summary], complete: options.scope === undefined }
    },
  }
  const tools = { get: (name, scope) => (name === 'skill' && scope !== undefined ? { name } : undefined) }

  instrumentSkillRegistry(registry, tools, (observation) => observations.push(observation))

  // The plugin's own page scan is global and must not be mistaken for a model read.
  const global = await registry.snapshot({})
  assert.equal(global.complete, true)
  assert.equal(observations.length, 0)

  const scoped = await registry.snapshot({ scope: { id: 'agent-1' }, cwd: '/work/repo' })
  assert.equal(scoped.complete, false)
  assert.equal(observations.length, 1)
  const [observation] = observations
  assert.equal(observation.cwd, '/work/repo')
  assert.equal(observation.total, 1)
  assert.equal(observation.complete, false)
  assert.equal(observation.skillToolVisible, true)
  assert.deepEqual(observation.skills, [{
    name: 'alpha-skill',
    source: 'user-dsh',
    provider: 'filesystem',
  }])
  assert.match(observation.at, /^\d{4}-\d{2}-\d{2}T/)

  await assert.rejects(registry.snapshot({ scope: 'boom' }), /provider failed/)
  assert.equal(observations.length, 2)
  assert.equal(observations[1].error, 'provider failed')
  assert.equal(observations[1].complete, false)

  // Instrumenting again must not stack wrappers.
  instrumentSkillRegistry(registry, tools, (next) => observations.push(next))
  await registry.snapshot({ scope: { id: 'agent-2' } })
  assert.equal(observations.length, 3)
})

test('GET /api/skills reports enabled state and the winning catalog source', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    await writeSkill(root, 'beta-skill', 'name: beta-skill\ndescription: Beta.')
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set(['beta-skill']) },
      () => ({
        registerProvider: () => () => {},
        list: async () => [
          {
            name: 'alpha-skill',
            description: 'Alpha.',
            source: 'user-dsh',
            provider: 'filesystem',
            invocation: { modelInvocable: true, userInvocable: true },
          },
        ],
      }),
    )
    const req = Readable.from([])
    req.url = '/devstudio/api/skills'
    req.method = 'GET'
    req.headers = {}
    const reply = await dispatch({}, {}, {}, normalizeConfig({}), logger, req, catalog)
    assert.equal(reply.status, 200)
    const [alpha, beta] = reply.body.data.skills
    assert.equal(alpha.enabled, true)
    assert.deepEqual(alpha.active, { source: 'user-dsh', provider: 'filesystem' })
    assert.equal(beta.enabled, false)
    assert.equal(beta.active, null)
    assert.match(alpha.content, /Body for alpha-skill/)
    assert.equal(reply.body.data.bundledRoot, root)
    assert.match(reply.body.data.managedRoot, /devstudio\/skills$/)
    assert.equal(reply.body.data.hostCatalog.available, false)
    assert.match(reply.body.data.hostCatalog.unavailable, /snapshot/)
    assert.equal(reply.body.data.host.processId, process.pid)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('host catalog snapshot exposes completeness plus the serving process identity', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  const summary = {
    name: 'alpha-skill',
    description: 'Alpha.',
    source: 'user-dsh',
    provider: 'filesystem',
    invocation: { modelInvocable: true, userInvocable: true },
  }
  const host = {
    processId: 4242,
    nodeVersion: 'v22.0.0',
    startedAt: '2026-12-11T00:00:00.000Z',
    dshHome: '/tmp/e2e-home',
    profile: 'web',
    profileDir: '/tmp/e2e-home/profiles/web',
    webOrigin: 'http://127.0.0.1:18080',
    sources: { profileContext: true, dshHomeEnv: false, webServer: true },
  }
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    let snapshots = 0
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set() },
      () => ({
        registerProvider: () => () => {},
        list: async () => [summary],
        snapshot: async () => {
          snapshots += 1
          return { skills: [summary], complete: false }
        },
      }),
      undefined,
      () => host,
    )
    const view = await catalog.list()
    assert.equal(snapshots, 1)
    const { at, ...snapshot } = view.hostCatalog
    assert.deepEqual(snapshot, {
      available: true,
      scope: 'global',
      total: 1,
      complete: false,
    })
    assert.match(at, /^\d{4}-\d{2}-\d{2}T/)
    assert.deepEqual(view.skills[0].active, { source: 'user-dsh', provider: 'filesystem' })
    assert.deepEqual(view.host, host)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('host snapshot failure keeps the reason visible and does not break the page', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-skills-'))
  try {
    await writeSkill(root, 'alpha-skill', 'name: alpha-skill\ndescription: Alpha.')
    const catalog = new BundledSkillCatalog(
      { root, logger, isDisabled: () => new Set() },
      () => ({
        registerProvider: () => () => {},
        list: async () => [],
        snapshot: async () => { throw new Error('provider exploded') },
      }),
    )
    const view = await catalog.list()
    assert.equal(view.hostCatalog.available, true)
    assert.equal(view.hostCatalog.complete, false)
    assert.equal(view.hostCatalog.error, 'provider exploded')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
