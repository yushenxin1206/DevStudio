import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import {
  CodingClient,
  MockCodingClient,
  buildConditions,
  normalizeComments,
  normalizeCurrentUser,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjects,
  normalizeRelations,
} from '../lib/index.js'

test('buildConditions sends ASSIGNEE as comma-separated user ids', () => {
  const assignee = (query) => buildConditions(query).find((item) => item.Key === 'ASSIGNEE')

  assert.deepEqual(assignee({ assignees: ['12', '7', '12'] }), { Key: 'ASSIGNEE', Value: '12,7' })
  assert.deepEqual(assignee({ assignees: ['UNSPECIFIC'] }), {
    Key: 'ASSIGNEE',
    ConstValue: 'UNSPECIFIC',
  })
  assert.deepEqual(assignee({ assignees: ['UNSPECIFIC', '12'] }), { Key: 'ASSIGNEE', Value: '12' })
  assert.equal(assignee({}), undefined)
})

test('buildConditions rejects ASSIGNEE values that are not user ids', () => {
  assert.throws(() => buildConditions({ assignees: ['周宁'] }), /负责人筛选值必须是用户 ID/)
  assert.throws(() => buildConditions({ assignees: ['0'] }), /负责人筛选值必须是用户 ID/)
})

test('mock and live clients share the same request/response contract', async () => {
  const mock = new MockCodingClient()
  const requests = []
  const fixtures = {
    DescribeCodingCurrentUser: await mock.call('DescribeCodingCurrentUser', {}),
    DescribeUserProjects: await mock.call('DescribeUserProjects', { UserId: 1 }),
    DescribeIterationList: await mock.call('DescribeIterationList', {
      ProjectName: 'devstudio-demo',
      Offset: 0,
      Limit: 50,
    }),
    DescribeIssueList: await mock.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: [
        { Key: 'ITERATION', Value: '2601' },
        { Key: 'ASSIGNEE', Value: '1' },
        { Key: 'PRIORITY', Value: '2' },
      ],
      SortKey: 'UPDATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
      ShowImageOutUrl: true,
    }),
    DescribeIssue: await mock.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 101 }),
    DescribeIssueCommentList: await mock.call('DescribeIssueCommentList', {
      ProjectName: 'devstudio-demo',
      IssueCode: 101,
      ShowFileId: true,
    }),
    DescribeRequirementDefectRelation: await mock.call('DescribeRequirementDefectRelation', {
      ProjectName: 'devstudio-demo',
      RequirementCode: 101,
    }),
    DescribeIssueFileUrl: await mock.call('DescribeIssueFileUrl', {
      ProjectName: 'devstudio-demo',
      IssueCode: 101,
      FileId: 10101,
    }),
  }

  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      requests.push(body)
      res.setHeader('content-type', 'application/json')
      if (body.Action === 'DescribeIssue' && body.IssueCode === 999) {
        res.end(
          JSON.stringify({
            Response: { Error: { Code: 'ResourceNotFound', Message: '事项不存在' } },
            RequestId: 'live-error',
          }),
        )
        return
      }
      res.end(JSON.stringify(fixtures[body.Action]))
    })
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const live = new CodingClient({
    gateway: `http://127.0.0.1:${port}/open-api`,
    authMode: 'token',
    resolveToken: async () => 'test-token',
    timeoutMs: 5000,
  })

  try {
    const current = await live.call('DescribeCodingCurrentUser', {})
    assert.deepEqual(normalizeCurrentUser(current), normalizeCurrentUser(fixtures.DescribeCodingCurrentUser))

    const projects = await live.call('DescribeUserProjects', { UserId: 1 })
    assert.deepEqual(normalizeProjects(projects), normalizeProjects(fixtures.DescribeUserProjects))

    const iterations = await live.call('DescribeIterationList', {
      ProjectName: 'devstudio-demo',
      Offset: 0,
      Limit: 50,
    })
    assert.deepEqual(normalizeIterations(iterations), normalizeIterations(fixtures.DescribeIterationList))

    const issueBody = {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: [
        { Key: 'ITERATION', Value: '2601' },
        { Key: 'ASSIGNEE', Value: '1' },
        { Key: 'PRIORITY', Value: '2' },
      ],
      SortKey: 'UPDATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
      ShowImageOutUrl: true,
    }
    const issues = await live.call('DescribeIssueList', issueBody)
    assert.deepEqual(normalizeIssues(issues), normalizeIssues(fixtures.DescribeIssueList))

    const detail = await live.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 101 })
    assert.deepEqual(
      normalizeIssueDetail(detail),
      normalizeIssueDetail(fixtures.DescribeIssue),
    )

    const comments = await live.call('DescribeIssueCommentList', {
      ProjectName: 'devstudio-demo',
      IssueCode: 101,
      ShowFileId: true,
    })
    assert.deepEqual(normalizeComments(comments), normalizeComments(fixtures.DescribeIssueCommentList))

    const relations = await live.call('DescribeRequirementDefectRelation', {
      ProjectName: 'devstudio-demo',
      RequirementCode: 101,
    })
    assert.deepEqual(
      normalizeRelations(relations),
      normalizeRelations(fixtures.DescribeRequirementDefectRelation),
    )

    const file = await live.call('DescribeIssueFileUrl', {
      ProjectName: 'devstudio-demo',
      IssueCode: 101,
      FileId: 10101,
    })
    assert.deepEqual(file, fixtures.DescribeIssueFileUrl)

    assert.ok(requests.every((body) => typeof body.Action === 'string'))
    assert.deepEqual(requests.find((body) => body.Action === 'DescribeUserProjects'), {
      Action: 'DescribeUserProjects',
      UserId: 1,
    })
    assert.deepEqual(requests.find((body) => body.Action === 'DescribeIssueList'), {
      Action: 'DescribeIssueList',
      ...issueBody,
    })

    await assert.rejects(
      live.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 999 }),
      (error) => error.code === 'NOT_FOUND' && error.upstreamCode === 'ResourceNotFound',
    )
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
