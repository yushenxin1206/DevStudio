import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  MockCodingClient,
  applyMockStageAction,
  normalizeComments,
  normalizeConfig,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjects,
  normalizeRelations,
  putBinding,
  readArtifact,
  readManifest,
  useMockAgent,
} from '../lib/index.js'

function memoryKV() {
  const store = new Map()
  return {
    get: async (key) => store.get(key),
    set: async (key, value) => store.set(key, value),
    delete: async (key) => store.delete(key),
  }
}

test('config defaults to mock data and keeps real as an opt-in', () => {
  assert.equal(normalizeConfig({}).coding.mode, 'mock')
  assert.equal(normalizeConfig({ coding: { mode: 'real' } }).coding.mode, 'real')
  assert.equal(normalizeConfig({ agent: { mode: 'real' } }).agent.mode, 'real')
  assert.equal(useMockAgent(normalizeConfig({})), true)
  assert.equal(useMockAgent(normalizeConfig({ coding: { mode: 'real' }, agent: { mode: 'real' } })), false)
})

test('mock gateway covers the full browse chain through normalization', async () => {
  const client = new MockCodingClient()

  const projects = normalizeProjects(await client.call('DescribeCodingProjects', { PageNumber: 1, PageSize: 10 }))
  assert.deepEqual(
    projects.map((project) => project.name),
    ['devstudio-demo', 'payment-gateway', 'mobile-app'],
  )

  const iterations = normalizeIterations(
    await client.call('DescribeIterationList', { ProjectName: 'devstudio-demo', Offset: 0, Limit: 10 }),
  )
  assert.deepEqual(iterations.map((iteration) => iteration.code), ['2601', '2511'])

  const issues = normalizeIssues(
    await client.call('DescribeIssueListWithPage', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: [{ Key: 'ITERATION', Value: '2601' }],
      PageNumber: 1,
      PageSize: 50,
    }),
  )
  assert.equal(issues.length, 3)
  assert.ok(issues.every((issue) => issue.iterationCode === '2601'))
  assert.equal(issues[0].code, 101)

  const detail = normalizeIssueDetail(
    await client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 101 }),
  )
  assert.equal(detail.title, '支持从 CODING 一键发起 Agent 分析')
  assert.equal(detail.assigneeName, '林可')
  assert.equal(detail.attachments.length, 2)
  assert.match(detail.description, /验收标准/)

  const comments = normalizeComments(
    await client.call('DescribeIssueCommentList', { ProjectName: 'devstudio-demo', IssueCode: 101 }),
  )
  assert.equal(comments.length, 2)
  assert.match(comments[0].content, /关联缺陷/)

  const relations = normalizeRelations(
    await client.call('DescribeRequirementDefectRelation', {
      ProjectName: 'devstudio-demo',
      RequirementCode: 101,
    }),
  )
  assert.equal(relations[0].code, 102)
  assert.equal(relations[0].type, 'DEFECT')

  const file = await client.call('DescribeIssueFileUrl', {
    ProjectName: 'devstudio-demo',
    IssueCode: 101,
    FileId: 'file-101-1',
  })
  assert.equal(file.Url, '/devstudio/api/mock/attachments/file-101-1')

  await assert.rejects(
    client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 999 }),
    (error) => error.code === 'NOT_FOUND',
  )
})

test('mock agent drives start → approve → reject → retry to a complete run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-mock-'))
  const kv = memoryKV()
  const config = normalizeConfig({ workspace: { root } })
  const client = new MockCodingClient()
  const detail = normalizeIssueDetail(
    await client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 101 }),
  )
  const service = {
    kvStore: kv,
    getIssue: async () => ({ value: detail, stale: false, fetchedAt: Date.now() }),
  }
  const binding = {
    sessionId: 'ds-mock-test',
    workspaceRoot: root,
    team: '',
    project: 'devstudio-demo',
    issueCode: 101,
    issueType: 'REQUIREMENT',
    title: detail.title,
    lastStage: 'analyze',
    stageStatus: 'running',
    artifacts: [],
    updatedAt: Date.now(),
  }

  try {
    await putBinding(kv, binding)

    const started = await applyMockStageAction(service, binding, 'start', 'analyze', config)
    assert.equal(started.lastStage, 'analyze')
    assert.equal(started.stageStatus, 'waiting_approval')
    assert.equal(started.artifacts.length, 1)

    const analyze = await readArtifact(root, binding.sessionId, 'analyze')
    assert.match(analyze.content, /# 分析 · #101/)
    assert.match(analyze.content, /Mock 演示数据/)

    const testcases = await applyMockStageAction(service, started, 'approve', 'analyze', config)
    assert.equal(testcases.lastStage, 'testcases')
    assert.equal(testcases.stageStatus, 'waiting_approval')
    assert.equal(testcases.artifacts.length, 2)

    const rejected = await applyMockStageAction(service, testcases, 'reject', 'testcases', config, '补充异常场景')
    assert.equal(rejected.lastStage, 'testcases')
    const rejectedArtifact = await readArtifact(root, binding.sessionId, 'testcases')
    assert.equal(rejectedArtifact.entry.version, 2)
    assert.match(rejectedArtifact.content, /打回意见/)
    assert.match(rejectedArtifact.content, /补充异常场景/)

    const design = await applyMockStageAction(service, rejected, 'approve', 'testcases', config)
    assert.equal(design.lastStage, 'design')
    const verify = await applyMockStageAction(service, design, 'approve', 'design', config)
    assert.equal(verify.lastStage, 'verify')
    const done = await applyMockStageAction(service, verify, 'approve', 'verify', config)
    assert.equal(done.stageStatus, 'approved')

    const manifest = await readManifest(join(root, '.devstudio', 'runs', binding.sessionId))
    assert.deepEqual(
      manifest.stages.map((entry) => `${entry.stage}:v${entry.version}`),
      ['analyze:v1', 'testcases:v1', 'testcases:v2', 'design:v1', 'verify:v1'],
    )
    assert.equal(manifest.stages.filter((entry) => entry.approved).length, 4)

    const analyzeAgain = await applyMockStageAction(service, done, 'retry', 'verify', config)
    assert.equal(analyzeAgain.lastStage, 'verify')
    assert.equal(analyzeAgain.stageStatus, 'waiting_approval')
    const verifyLatest = await readArtifact(root, binding.sessionId, 'verify')
    assert.equal(verifyLatest.entry.version, 2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
