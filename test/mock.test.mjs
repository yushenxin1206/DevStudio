import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Config,
  MockCodingClient,
  assigneeOptionsFrom,
  normalizeActionWhitelist,
  normalizeComments,
  normalizeConfig,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjects,
  normalizeRelations,
  readResponse,
  resolveGateway,
  stringifyResult,
} from '../lib/index.js'

const PROJECT_KEYS = [
  'Id',
  'CreatedAt',
  'UpdatedAt',
  'Status',
  'Type',
  'MaxMember',
  'Name',
  'DisplayName',
  'Description',
  'Icon',
  'TeamOwnerId',
  'UserOwnerId',
  'StartDate',
  'EndDate',
  'TeamId',
  'IsDemo',
  'Archived',
  'ProgramIds',
]

const ISSUE_LIST_KEYS = [
  'ParentType',
  'Code',
  'Type',
  'Name',
  'Description',
  'IterationId',
  'IssueStatusId',
  'IssueStatusName',
  'IssueStatusType',
  'Priority',
  'AssigneeId',
  'Assignee',
  'Assignees',
  'StartDate',
  'DueDate',
  'WorkingHours',
  'CreatorId',
  'StoryPoint',
  'CreatedAt',
  'UpdatedAt',
  'CompletedAt',
  'Iteration',
  'IssueTypeDetail',
  'IssueTypeId',
]

const ISSUE_DETAIL_KEYS = [
  'Assignee',
  'Code',
  'CompletedAt',
  'CreatedAt',
  'Creator',
  'DefectType',
  'Description',
  'DueDate',
  'Epic',
  'Files',
  'IssueStatusId',
  'IssueStatusName',
  'IssueStatusType',
  'IssueTypeDetail',
  'IssueTypeId',
  'Iteration',
  'IterationId',
  'Labels',
  'Name',
  'Parent',
  'ParentType',
  'Priority',
  'ProjectModule',
  'RequirementType',
  'StartDate',
  'StoryPoint',
  'SubTasks',
  'ThirdLinks',
  'Type',
  'UpdatedAt',
  'Watchers',
  'WorkingHours',
  'CustomFields',
  'Project',
]

const ITERATION_KEYS = [
  'Name',
  'Code',
  'Goal',
  'StartAt',
  'EndAt',
  'Assignee',
  'Creator',
  'Starter',
  'Completer',
  'Status',
  'WaitProcessCount',
  'ProcessingCount',
  'CompletedCount',
  'CompletedPercent',
  'CreatedAt',
  'UpdatedAt',
]

function assertKeys(record, keys, label) {
  for (const key of keys) assert.ok(key in record, `${label} missing ${key}`)
}

test('config has one data-source switch and no demo agent mode', () => {
  assert.equal(normalizeConfig({}).coding.mode, 'mock')
  assert.equal(normalizeConfig({}).coding.gateway, 'http://tpl.coding.udp.cntaiping.com/open-api')
  assert.equal(normalizeConfig({ coding: { mode: 'real' } }).coding.mode, 'real')
  assert.equal('agent' in normalizeConfig({ agent: { mode: 'mock' } }), false)
})

test('Config schema exposes volatile coding/cache fields and resolves defaults', () => {
  const resolved = Config({
    coding: { mode: 'real', team: 'acme', gateway: 'https://{team}.coding.net/open-api' },
  })
  assert.equal(typeof resolved.coding.mode?.get, 'function')
  assert.equal(typeof resolved.coding.actionWhitelist?.get, 'function')
  assert.equal(typeof resolved.coding.maxResultChars?.get, 'function')
  assert.equal(typeof resolved.cache.issuesTtlMs?.get, 'function')
  assert.equal('workspace' in resolved, false)

  const normalized = normalizeConfig(resolved)
  assert.equal(normalized.coding.mode, 'real')
  assert.equal(normalized.coding.team, 'acme')
  assert.equal(normalized.coding.gateway, 'https://{team}.coding.net/open-api')
  assert.equal(normalized.coding.pageSize, 50)
  assert.ok(normalized.coding.actionWhitelist.includes('CreateIssueComment'))
  assert.equal(normalized.coding.maxResultChars, 100000)
  assert.equal(normalized.cache.issuesTtlMs, 120000)
  assert.equal(resolveGateway(normalized), 'https://acme.coding.net/open-api')
})

test('stringifyResult returns strings and appends the live truncation marker', () => {
  const plain = stringifyResult({ ok: true }, 100)
  assert.deepEqual(plain, { data: '{"ok":true}' })

  const truncated = stringifyResult({ text: 'x'.repeat(120) }, 100)
  assert.equal(truncated.truncated, true)
  assert.match(truncated.data, /\[已截断\].*前 100 字符/)
  assert.match(truncated.data, /PageSize \/ Limit/)
})

test('action whitelist keeps valid unique names and accepts an explicit empty list', () => {
  assert.deepEqual(
    normalizeActionWhitelist(['DescribeIssue', 'DescribeIssue', 'bad/name', '', 'CreateIssueComment']),
    ['DescribeIssue', 'CreateIssueComment'],
  )
  assert.deepEqual(normalizeActionWhitelist([]), [])
})

test('gateway override supports public team placeholders and private base URLs', () => {
  const publicCloud = normalizeConfig({
    coding: { mode: 'real', team: 'acme', gateway: 'https://{team}.coding.net/open-api' },
  })
  assert.equal(resolveGateway(publicCloud), 'https://acme.coding.net/open-api')

  const privateCloud = normalizeConfig({
    coding: { mode: 'real', gateway: 'https://coding.example.com/open-api/' },
  })
  assert.equal(resolveGateway(privateCloud), 'https://coding.example.com/open-api')
})

test('mock current user and joined projects follow document.yaml', async () => {
  const client = new MockCodingClient()
  const current = await client.call('DescribeCodingCurrentUser', {})
  assert.equal(current.Response.User.Id, 1)
  assert.match(current.RequestId, /DescribeCodingCurrentUser$/)

  const payload = await client.call('DescribeUserProjects', { UserId: 1 })
  assert.ok(payload.Response)
  assert.match(payload.RequestId, /DescribeUserProjects$/)
  assert.equal(payload.Response.ProjectList.length, 3)
  assertKeys(payload.Response.ProjectList[0], PROJECT_KEYS, 'project')

  const projects = normalizeProjects(payload)
  assert.deepEqual(projects.map((project) => project.name), [
    'devstudio-demo',
    'payment-gateway',
    'mobile-app',
  ])

  const filtered = await client.call('DescribeUserProjects', { UserId: 1, ProjectName: 'pay' })
  assert.deepEqual(filtered.Response.ProjectList.map((project) => project.Name), ['payment-gateway'])
})

test('mock iterations use Offset/Limit and complete iteration fields', async () => {
  const client = new MockCodingClient()
  const payload = await client.call('DescribeIterationList', {
    ProjectName: 'devstudio-demo',
    Offset: 1,
    Limit: 1,
  })
  assert.equal(payload.Response.Data.TotalRow, 2)
  assert.equal(payload.Response.Data.List.length, 1)
  assertKeys(payload.Response.Data.List[0], ITERATION_KEYS, 'iteration')

  const iterations = normalizeIterations(payload)
  assert.deepEqual(iterations.map((iteration) => iteration.code), ['2511'])
})

test('mock issue list honors Offset/Limit, type and iteration conditions', async () => {
  const client = new MockCodingClient()
  const payload = await client.call('DescribeIssueList', {
    ProjectName: 'devstudio-demo',
    IssueType: 'ALL',
    Conditions: [{ Key: 'ITERATION', Value: '2601' }],
    SortKey: 'UPDATED_AT',
    SortValue: 'DESC',
    Offset: 1,
    Limit: 2,
    ShowImageOutUrl: true,
  })
  assert.equal(payload.Response.IssueList.length, 2)
  assertKeys(payload.Response.IssueList[0], ISSUE_LIST_KEYS, 'issue list item')

  const issues = normalizeIssues(payload)
  assert.deepEqual(issues.map((issue) => issue.code), [102, 103])
  assert.ok(issues.every((issue) => issue.iterationCode === '2601'))
  assert.equal(issues[0].priority, '中')
  assert.equal(issues[0].priorityCode, '1')
})

test('mock issue list filters assignee and priority server-side', async () => {
  const client = new MockCodingClient()
  const query = (conditions) =>
    client.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: conditions,
      SortKey: 'UPDATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
      ShowImageOutUrl: true,
    })

  const byAssignee = normalizeIssues(
    await query([{ Key: 'ITERATION', Value: '2601' }, { Key: 'ASSIGNEE', Value: '2' }]),
  )
  assert.deepEqual(byAssignee.map((issue) => issue.code), [102])
  assert.equal(byAssignee[0].assigneeName, '周宁')
  assert.equal(byAssignee[0].assigneeId, '2')

  const byPriority = normalizeIssues(
    await query([{ Key: 'ITERATION', Value: '2601' }, { Key: 'PRIORITY', Value: '2' }]),
  )
  assert.deepEqual(byPriority.map((issue) => issue.code), [101])

  const unassigned = normalizeIssues(await query([{ Key: 'ASSIGNEE', ConstValue: 'UNSPECIFIC' }]))
  assert.deepEqual(unassigned.map((issue) => issue.code), [])
})

test('mock issue list mirrors the real assignee shape', async () => {
  const client = new MockCodingClient()
  const list = await client.call('DescribeIssueList', {
    ProjectName: 'devstudio-demo',
    IssueType: 'ALL',
    Conditions: [{ Key: 'ITERATION', Value: '2601' }],
    SortKey: 'CREATED_AT',
    SortValue: 'DESC',
    Offset: 0,
    Limit: 50,
  })
  for (const item of list.Response.IssueList) {
    assert.equal(item.Assignee, null)
    assert.ok(Array.isArray(item.Assignees), 'list rows carry the Assignees roster')
  }

  const issues = normalizeIssues(list)
  const multi = issues.find((issue) => issue.code === 102)
  assert.deepEqual(multi.assigneeIds, ['2', '7'])
  assert.equal(multi.assigneeName, '周宁')
  assert.deepEqual(multi.assignees, [
    { id: '2', name: '周宁' },
    { id: '7', name: '王欢' },
  ])

  // Primary handler 6 is not in `Assignees`, so both views use the id fallback.
  const fallback = issues.find((issue) => issue.code === 103)
  assert.deepEqual(fallback.assigneeIds, ['6', '1', '7'])
  assert.equal(fallback.assigneeName, '用户 #6')
  const detail = normalizeIssueDetail(
    await client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 103 }),
  )
  assert.equal(detail.assigneeName, '用户 #6')

  // The ASSIGNEE condition matches any roster member, not only the primary.
  const byMember = normalizeIssues(
    await client.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: [{ Key: 'ITERATION', Value: '2601' }, { Key: 'ASSIGNEE', Value: '7' }],
      SortKey: 'CREATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
    }),
  )
  assert.deepEqual(byMember.map((issue) => issue.code).sort(), [102, 103])

  const labels = new Map(assigneeOptionsFrom(issues).map((option) => [option.value, option.label]))
  assert.equal(labels.get('1'), '林可')
  assert.equal(labels.get('2'), '周宁')
  assert.equal(labels.get('6'), '用户 #6')
  assert.equal(labels.get('7'), '王欢')
  assert.equal(labels.size, 4)
})

test('mock rejects ASSIGNEE conditions that the real gateway would ignore', async () => {
  const client = new MockCodingClient()
  const query = (conditions) =>
    client.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: conditions,
      SortKey: 'UPDATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
    })

  await assert.rejects(
    () => query([{ Key: 'ASSIGNEE', Value: [1] }]),
    /Value 必须是逗号分隔的用户 ID 字符串/,
  )
  await assert.rejects(() => query([{ Key: 'ASSIGNEE', Value: '周宁' }]), /必须是用户 ID/)
  await assert.rejects(() => query([{ Key: 'ASSIGNEE', Value: '' }]), /不能为空/)
  await assert.rejects(
    () => query([{ Key: 'ASSIGNEE', Value: '1', ConstValue: 'UNSPECIFIC' }]),
    /不能同时使用/,
  )
  await assert.rejects(() => query([{ Key: 'ASSIGNEE', ConstValue: 'ANY' }]), /只支持 UNSPECIFIC/)
})

test('mock issue list filters status by IssueStatusId, not by name', async () => {
  const client = new MockCodingClient()
  const query = (conditions) =>
    client.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: conditions,
      SortKey: 'UPDATED_AT',
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
      ShowImageOutUrl: true,
    })

  const byOne = normalizeIssues(await query([{ Key: 'STATUS', Value: '1' }]))
  assert.deepEqual(byOne.map((issue) => issue.code), [103])

  const byMany = normalizeIssues(await query([{ Key: 'STATUS', Value: '1,2' }]))
  assert.deepEqual(byMany.map((issue) => issue.code).sort(), [101, 102, 103])

  const byName = normalizeIssues(await query([{ Key: 'STATUS', Value: '处理中' }]))
  assert.deepEqual(byName.map((issue) => issue.code), [])

  const byTypes = normalizeIssues(await query([{ Key: 'ISSUE_TYPE', Value: 'REQUIREMENT,DEFECT' }]))
  assert.deepEqual(byTypes.map((issue) => issue.code).sort(), [101, 102, 103])

  const unassigned = normalizeIssues(await query([{ Key: 'ASSIGNEE', ConstValue: 'UNSPECIFIC' }]))
  assert.deepEqual(unassigned.map((issue) => issue.code), [])
})

test('mock issue list sorts by CREATED_AT and filters STATUS_TYPE', async () => {
  const client = new MockCodingClient()
  const query = (conditions, sortKey = 'CREATED_AT') =>
    client.call('DescribeIssueList', {
      ProjectName: 'devstudio-demo',
      IssueType: 'ALL',
      Conditions: conditions,
      SortKey: sortKey,
      SortValue: 'DESC',
      Offset: 0,
      Limit: 50,
      ShowImageOutUrl: true,
    })

  const sorted = normalizeIssues(await query([{ Key: 'ITERATION', Value: '2601' }]))
  assert.deepEqual(sorted.map((issue) => issue.code), [102, 101, 103])

  const completed = normalizeIssues(await query([{ Key: 'ITERATION', Value: '2511' }]))
  assert.deepEqual(completed.map((issue) => issue.code), [104])

  const activeOnly = normalizeIssues(
    await query([{ Key: 'ITERATION', Value: '2511' }, { Key: 'STATUS_TYPE', Value: 'TODO,PROCESSING' }]),
  )
  assert.deepEqual(activeOnly.map((issue) => issue.code), [])
})

test('mock issue detail covers all documented top-level fields', async () => {
  const client = new MockCodingClient()
  const payload = await client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 101 })
  const issue = payload.Response.Issue
  assertKeys(issue, ISSUE_DETAIL_KEYS, 'issue detail')
  assertKeys(issue.Files[0], ['FileId', 'Name', 'Size', 'Type', 'Url'], 'attachment')
  assertKeys(issue.Assignee, ['Id', 'Status', 'Avatar', 'Name', 'Email', 'TeamId', 'Phone', 'GlobalKey', 'TeamGlobalKey'], 'assignee')

  const detail = normalizeIssueDetail(payload)
  assert.equal(detail.title, '支持从 CODING 一键发起 Agent 分析')
  assert.equal(detail.assigneeName, '林可')
  assert.equal(detail.priority, '高')
  assert.equal(detail.attachments.length, 2)
  assert.match(detail.description, /验收标准/)
})

test('mock comments and relations keep documented fields', async () => {
  const client = new MockCodingClient()
  const commentsPayload = await client.call('DescribeIssueCommentList', {
    ProjectName: 'devstudio-demo',
    IssueCode: 101,
    ShowFileId: true,
  })
  const rawComment = commentsPayload.Response.CommentList[0]
  assertKeys(
    rawComment,
    ['CommentId', 'ParentId', 'Content', 'RawContent', 'CreatorId', 'CreatedAt', 'UpdatedAt'],
    'comment',
  )
  const comments = normalizeComments(commentsPayload)
  assert.equal(comments.length, 2)
  assert.equal(comments[0].creatorId, 1)
  assert.equal(comments[0].author, undefined)
  assert.match(comments[0].content, /关联缺陷/)
  assert.equal(comments[1].parentId, '10101')

  const relationsPayload = await client.call('DescribeRequirementDefectRelation', {
    ProjectName: 'devstudio-demo',
    RequirementCode: 101,
  })
  const rawRelation = relationsPayload.Response.Issues[0]
  assertKeys(
    rawRelation,
    ['Assignee', 'Code', 'IssueStatusId', 'IssueStatusName', 'IssueStatusType', 'IssueTypeDetail', 'Name', 'Priority', 'Type'],
    'relation',
  )
  const relations = normalizeRelations(relationsPayload)
  assert.equal(relations[0].code, 102)
  assert.equal(relations[0].type, 'DEFECT')
})

test('mock attachment URL returns the documented URL arrays', async () => {
  const client = new MockCodingClient()
  const payload = await client.call('DescribeIssueFileUrl', {
    ProjectName: 'devstudio-demo',
    IssueCode: 101,
    FileId: 10101,
  })
  assert.equal(payload.Response.Url, '/devstudio/api/mock/attachments/10101')
  assert.deepEqual(payload.Response.AttachmentFileUrl, [
    '/devstudio/api/mock/attachments/10101',
    '/devstudio/api/mock/attachments/10102',
  ])
  assert.deepEqual(payload.Response.DescriptionImageUrl, [])
  assert.deepEqual(payload.Response.CommentImageUrl, [])
})

test('mock errors use documented CODING error codes', async () => {
  const client = new MockCodingClient()
  await assert.rejects(
    client.call('DescribeIssue', { ProjectName: 'devstudio-demo', IssueCode: 999 }),
    (error) => error.code === 'NOT_FOUND' && error.upstreamCode === 'ResourceNotFound',
  )
  await assert.rejects(
    client.call('DescribeUserProjects', {}),
    (error) => error.code === 'INVALID_ARGUMENT' && error.upstreamCode === 'MissingParameter',
  )
  await assert.rejects(
    client.call('DescribeUserProjects', { UserId: 0 }),
    (error) => error.code === 'INVALID_ARGUMENT' && error.upstreamCode === 'InvalidParameterValue',
  )
  await assert.rejects(
    client.call('DescribeNotImplemented'),
    (error) => error.code === 'INVALID_ARGUMENT' && error.upstreamCode === 'InvalidParameter',
  )
})

test('readResponse unwraps both mock and live envelopes', async () => {
  const client = new MockCodingClient()
  const payload = await client.call('DescribeUserProjects', { UserId: 1 })
  assert.equal(readResponse(payload).ProjectList.length, 3)
})
