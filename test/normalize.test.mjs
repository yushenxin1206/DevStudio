import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  assigneeOptionsFrom,
  codingIssueUrl,
  formatIterationLabel,
  normalizeComments,
  normalizeCurrentUser,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjectMembers,
  normalizeProjects,
  normalizeRelations,
} from '../lib/index.js'

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))

test('normalizeProjects reads Response.ProjectList', () => {
  const projects = normalizeProjects(fixture('projects'))
  assert.equal(projects.length, 2)
  assert.deepEqual(projects[0], { name: 'demo', displayName: 'Demo 项目', icon: undefined, archived: false })
  assert.equal(projects[1].archived, true)
})

test('normalizeCurrentUser reads Response.User.Id', () => {
  assert.deepEqual(normalizeCurrentUser({ Response: { User: { Id: 7 } } }), { id: 7 })
  assert.deepEqual(normalizeCurrentUser({ Response: { User: {} } }), {})
  assert.deepEqual(
    normalizeCurrentUser({ Response: { User: { Id: 7, GlobalKey: 'coding-7', Name: '林可' } } }),
    { id: 7, username: 'coding-7' },
  )
})

test('normalizeIterations uses Code as identity', () => {
  const iterations = normalizeIterations(fixture('iterations'))
  assert.equal(iterations[1].code, '9')
  assert.equal(iterations[0].id, 8)
  assert.equal(iterations[0].startDate, '2023-11-14')
})

test('normalizeIssues maps summary fields and iteration code', () => {
  const issues = normalizeIssues(fixture('issues'))
  assert.equal(issues.length, 2)
  assert.equal(issues[0].type, 'REQUIREMENT')
  assert.equal(issues[0].statusName, '处理中')
  assert.equal(issues[0].statusId, 2)
  assert.equal(issues[1].type, 'DEFECT')
  assert.equal(issues[1].iterationCode, '8')
  assert.equal(issues[0].assigneeId, '7')
  // A scalar id without any member name still explains who the handler is.
  assert.equal(issues[0].assigneeName, '用户 #7')
})

test('normalizeIssues prefers AssigneeId and collects every assignee user id', () => {
  const issues = normalizeIssues({
    Response: {
      IssueList: [
        { Code: 1, Name: 'a', AssigneeId: 0, Assignee: { Id: 9, Name: '张三' } },
        { Code: 2, Name: 'b', AssigneeId: 12 },
        { Code: 3, Name: 'c', AssigneeId: 0, Assignee: { Id: 0, Name: '未指派' } },
        {
          Code: 4,
          Name: 'd',
          AssigneeId: 15,
          Assignee: { Id: 9, Name: '张三' },
          Assignees: [{ Id: 9 }, { Id: 31 }],
        },
      ],
    },
  })
  assert.equal(issues[0].assigneeId, '9')
  assert.equal(issues[0].assigneeName, '张三')
  assert.deepEqual(issues[0].assigneeIds, ['9'])
  assert.equal(issues[1].assigneeId, '12')
  assert.deepEqual(issues[1].assigneeIds, ['12'])
  assert.equal(issues[2].assigneeId, undefined)
  assert.equal(issues[2].assigneeIds, undefined)
  assert.equal(issues[3].assigneeId, '15')
  assert.deepEqual(issues[3].assigneeIds, ['15', '9', '31'])
})

test('normalizeIssues keeps each assignee name bound to its own id', () => {
  const [issue] = normalizeIssues({
    Response: {
      IssueList: [
        {
          Code: 1,
          Name: 'a',
          AssigneeId: 9,
          Assignee: { Id: 9, Name: '张三' },
          Assignees: [{ Id: 9, Name: '张三' }, { Id: 31, Name: '李四' }, 41],
        },
      ],
    },
  })
  assert.deepEqual(issue.assigneeIds, ['9', '31', '41'])
  assert.deepEqual(issue.assignees, [
    { id: '9', name: '张三' },
    { id: '31', name: '李四' },
    { id: '41' },
  ])
  assert.equal(issue.assigneeName, '张三')
})

test('normalizeIssues canonicalises user ids and drops unassigned sentinels', () => {
  const issues = normalizeIssues({
    Response: {
      IssueList: [
        { Code: 1, AssigneeId: ' 00012 ' },
        { Code: 2, AssigneeId: '12' },
        { Code: 3, AssigneeId: 0, Assignee: { Id: null, Name: '' }, Assignees: [{ Id: 0 }, { Id: '' }] },
      ],
    },
  })
  assert.deepEqual(issues[0].assigneeIds, ['12'])
  assert.deepEqual(issues[1].assigneeIds, ['12'])
  assert.equal(issues[2].assigneeId, undefined)
})

test('normalizeIssues reads the real list shape: Assignee null plus Assignees roster', () => {
  const issues = normalizeIssues({
    Response: {
      IssueList: [
        {
          Code: 1,
          AssigneeId: 50465,
          Assignee: null,
          Assignees: [{ Id: 50465, Name: '史红亮' }, { Id: 50846, Name: '王欢' }],
        },
        {
          // Primary is the second member; its name must not come from the first.
          Code: 2,
          AssigneeId: 50846,
          Assignee: null,
          Assignees: [{ Id: 50465, Name: '史红亮' }, { Id: 50846, Name: '王欢' }],
        },
        {
          // Primary id is missing from the roster: only then is it an extra option.
          Code: 3,
          AssigneeId: 999,
          Assignee: null,
          Assignees: [{ Id: 50465, Name: '史红亮' }],
        },
        {
          // Empty names never create a named entry or a second option.
          Code: 4,
          Assignee: null,
          Assignees: [{ Id: 50465, Name: '' }, { Id: 50465, Name: '' }],
        },
      ],
    },
  })
  assert.equal(issues[0].assigneeId, '50465')
  assert.deepEqual(issues[0].assigneeIds, ['50465', '50846'])
  assert.equal(issues[0].assigneeName, '史红亮')
  assert.deepEqual(issues[0].assignees, [
    { id: '50465', name: '史红亮' },
    { id: '50846', name: '王欢' },
  ])
  assert.equal(issues[1].assigneeName, '王欢')
  assert.deepEqual(issues[2].assigneeIds, ['999', '50465'])
  assert.deepEqual(issues[2].assignees, [{ id: '999' }, { id: '50465', name: '史红亮' }])
  assert.equal(issues[2].assigneeName, '用户 #999')
  assert.deepEqual(issues[3].assigneeIds, ['50465'])
  assert.deepEqual(issues[3].assignees, [{ id: '50465' }])
  assert.equal(issues[3].assigneeName, '用户 #50465')
})

test('assignee options label each member with its own name exactly once', () => {
  const options = assigneeOptionsFrom([
    {
      code: 1,
      type: 'REQUIREMENT',
      title: 'a',
      assigneeIds: ['9', '31', '41', '9'],
      assignees: [{ id: '9', name: '张三' }, { id: '31', name: '李四' }, { id: '41' }],
      updatedAt: 200,
    },
  ])
  const labels = new Map(options.map((option) => [option.value, option.label]))
  assert.equal(options.length, 3)
  assert.equal(labels.get('9'), '张三')
  assert.equal(labels.get('31'), '李四')
  assert.equal(labels.get('41'), '用户 #41')
})

test('assignee options use the Assignees roster from real list rows', () => {
  const options = assigneeOptionsFrom(
    normalizeIssues({
      Response: {
        IssueList: [
          {
            Code: 1,
            AssigneeId: 50465,
            Assignee: null,
            Assignees: [{ Id: 50465, Name: '史红亮' }, { Id: 50846, Name: '王欢' }],
            UpdatedAt: 20,
          },
          {
            Code: 2,
            AssigneeId: 50846,
            Assignee: null,
            Assignees: [{ Id: 50846, Name: '王欢' }],
            UpdatedAt: 10,
          },
          {
            Code: 3,
            AssigneeId: 999,
            Assignee: null,
            Assignees: [{ Id: 50465, Name: '史红亮' }],
            UpdatedAt: 10,
          },
        ],
      },
    }),
  )
  const labels = new Map(options.map((option) => [option.value, option.label]))
  assert.equal(options.length, 3)
  assert.equal(labels.get('50465'), '史红亮')
  assert.equal(labels.get('50846'), '王欢')
  // The primary id missing from the roster is the documented `用户 #id` fallback.
  assert.equal(labels.get('999'), '用户 #999')
})

test('assignee options prefer a real name over the unnamed fallback', () => {
  const named = {
    code: 1,
    type: 'REQUIREMENT',
    title: 'a',
    assigneeIds: ['9'],
    assignees: [{ id: '9', name: '张三' }],
    updatedAt: 1,
  }
  const unnamed = {
    code: 2,
    type: 'REQUIREMENT',
    title: 'b',
    assigneeIds: ['9'],
    assignees: [{ id: '9' }],
    updatedAt: 200,
  }
  assert.deepEqual(assigneeOptionsFrom([named, unnamed]), [{ value: '9', label: '张三' }])
  assert.deepEqual(assigneeOptionsFrom([unnamed, named]), [{ value: '9', label: '张三' }])
})

test('assignee options keep the newest name for one id, whatever the issue order', () => {
  const older = {
    code: 1,
    type: 'REQUIREMENT',
    title: 'a',
    assigneeIds: ['7'],
    assignees: [{ id: '7', name: '张三' }],
    updatedAt: 100,
  }
  const newer = {
    code: 2,
    type: 'REQUIREMENT',
    title: 'b',
    assigneeIds: ['7'],
    assignees: [{ id: '7', name: '张三丰' }],
    updatedAt: 200,
  }
  assert.deepEqual(assigneeOptionsFrom([older, newer]), [{ value: '7', label: '张三丰' }])
  assert.deepEqual(assigneeOptionsFrom([newer, older]), [{ value: '7', label: '张三丰' }])
  // A cached unnamed option never overwrites a real name from newer data.
  assert.deepEqual(assigneeOptionsFrom([older], [{ value: '7', label: '用户 #7' }]), [
    { value: '7', label: '张三' },
  ])
})

test('assignee options keep same-name accounts as two distinguishable entries', () => {
  const options = assigneeOptionsFrom([
    {
      code: 1,
      type: 'REQUIREMENT',
      title: 'a',
      assigneeIds: ['9'],
      assignees: [{ id: '9', name: '张三' }],
      updatedAt: 1,
    },
    {
      code: 2,
      type: 'REQUIREMENT',
      title: 'b',
      assigneeIds: ['31'],
      assignees: [{ id: '31', name: '张三' }],
      updatedAt: 1,
    },
  ])
  const labels = new Map(options.map((option) => [option.value, option.label]))
  assert.equal(options.length, 2)
  assert.equal(labels.get('9'), '张三 · #9')
  assert.equal(labels.get('31'), '张三 · #31')
})

test('assignee options only reuse cached values inside the same scope', () => {
  const cached = [{ value: '9', label: '张三 · #9' }]
  const issue = {
    code: 1,
    type: 'REQUIREMENT',
    title: 'a',
    assigneeIds: ['9', '31'],
    assignees: [{ id: '9', name: '张三' }, { id: '31', name: '张三' }],
    updatedAt: 5,
  }
  const sameScope = assigneeOptionsFrom([issue], cached)
  assert.equal(sameScope.length, 2)
  // A scope switch passes an empty cache: no id from the old scope survives.
  const reset = assigneeOptionsFrom([issue], [])
  assert.equal(reset.every((option) => option.value === '9' || option.value === '31'), true)
  assert.equal(reset.length, 2)
})

test('normalizeIssueDetail extracts description, assignee and attachment metadata', () => {
  const detail = normalizeIssueDetail(fixture('issue-detail'))
  assert.equal(detail.code, 1001)
  assert.equal(detail.title, '支持批量导入')
  assert.equal(detail.assigneeName, '张三')
  assert.equal(detail.iterationName, 'Sprint 1')
  assert.match(detail.description, /导入 CSV/)
  assert.deepEqual(detail.attachments.map((file) => file.fileId), ['501', '502'])
  assert.equal(detail.attachments[0].size, 2048)
})

test('normalizeIssueDetail keeps the creator name and tolerates an id-only payload', () => {
  const detail = normalizeIssueDetail({
    Response: {
      Issue: {
        Code: 5,
        Creator: { Id: 9, Name: '张三' },
        Iteration: { Code: 8, Name: 'Sprint 1' },
      },
    },
  })
  assert.equal(detail.creatorId, '9')
  assert.equal(detail.creatorName, '张三')

  const idOnly = normalizeIssueDetail({ Response: { Issue: { Code: 6, CreatorId: 12 } } })
  assert.equal(idOnly.creatorId, '12')
  assert.equal(idOnly.creatorName, undefined)
})

test('normalizeComments strips html and keeps author', () => {
  const comments = normalizeComments(fixture('comments'))
  assert.equal(comments[0].author, '李四')
  assert.equal(comments[0].content, '请补充错误码说明')
})

test('normalizeComments keeps html images as markdown so they can render', () => {
  const comments = normalizeComments({
    Response: {
      CommentList: [
        {
          CommentId: 1,
          Content: '<p>看图 <img src="https://cdn.coding.net/a.png?X-Amz-Signature=abc&amp;X-Amz-Expires=2" alt="截图" title="示例"></p>',
        },
      ],
    },
  })
  assert.match(
    comments[0].content,
    /!\[截图\]\(https:\/\/cdn\.coding\.net\/a\.png\?X-Amz-Signature=abc&X-Amz-Expires=2 "示例"\)/,
  )
})

test('normalizeComments accepts an expanded creator and leaves bare ids unresolved', () => {
  const comments = normalizeComments({
    Response: {
      CommentList: [
        { CommentId: 1, Creator: { Id: 7, Name: '张三' }, RawContent: 'a' },
        { CommentId: 2, Creator: '李四', RawContent: 'b' },
        { CommentId: 3, CreatorId: 9, RawContent: 'c' },
      ],
    },
  })
  assert.equal(comments[0].author, '张三')
  assert.equal(comments[0].creatorId, 7)
  assert.equal(comments[1].author, '李四')
  // A bare id stays unresolved here; the service labels it from project members.
  assert.equal(comments[2].author, undefined)
  assert.equal(comments[2].creatorId, 9)
})

test('coding issue links use the project name, iteration internal id and issue code', () => {
  assert.equal(
    codingIssueUrl('http://tpl.coding.udp.cntaiping.com/', 'devstudio-demo', {
      code: 101,
      iterationId: '902601',
    }),
    'http://tpl.coding.udp.cntaiping.com/p/devstudio-demo/iterations/902601/issues/101',
  )
  assert.equal(
    codingIssueUrl('http://tpl.coding.udp.cntaiping.com', 'devstudio-demo', { code: 101 }),
    'http://tpl.coding.udp.cntaiping.com/p/devstudio-demo/all/issues/101',
  )
  // The iteration 编号 is not a hidden substitute for the internal id.
  assert.equal(
    codingIssueUrl('http://tpl.coding.udp.cntaiping.com', 'devstudio-demo', {
      code: 101,
      iterationCode: '2601',
    }),
    'http://tpl.coding.udp.cntaiping.com/p/devstudio-demo/all/issues/101',
  )
  assert.equal(codingIssueUrl('', 'devstudio-demo', { code: 101 }), undefined)
})

test('iteration internal ids come from Iteration.Id or IterationId, never the code', () => {
  const issues = normalizeIssues({
    Response: {
      IssueList: [
        // Detail shape: both the expanded object and the scalar foreign key.
        { Code: 1, IterationId: 900008, Iteration: { Code: 8, Name: '', Status: '', Id: 900008 } },
        // List shape: only the scalar internal id is expanded.
        { Code: 2, IterationId: 900009, Iteration: { Code: 9, Name: '', Status: '' } },
        // Neither internal id is available: the code must not stand in.
        { Code: 3, Iteration: { Code: 10, Name: '', Status: '' } },
      ],
    },
  })
  assert.equal(issues[0].iterationId, '900008')
  assert.equal(issues[0].iterationCode, '8')
  assert.equal(issues[1].iterationId, '900009')
  assert.equal(issues[1].iterationCode, '9')
  assert.equal(issues[2].iterationId, undefined)
  assert.equal(issues[2].iterationCode, '10')

  const detail = normalizeIssueDetail({
    Response: { Issue: { Code: 4, Iteration: { Code: 8, Name: 'Sprint 1', Id: 900008 } } },
  })
  assert.equal(detail.iterationId, '900008')
})

test('an iteration code of 0 means the issue has no iteration', () => {
  const [issue] = normalizeIssues({
    Response: {
      IssueList: [
        {
          Code: 1,
          Iteration: { Code: 0, Name: '', Status: '', Id: 0 },
          IterationId: 0,
        },
      ],
    },
  })
  assert.equal(issue.iterationCode, undefined)
  assert.equal(issue.iterationId, undefined)
})

test('normalizeProjectMembers maps user ids to display names', () => {
  const members = normalizeProjectMembers({
    Response: {
      Data: {
        ProjectMembers: [
          { Id: 1, Name: '林可' },
          { Id: '002', Name: '', NamePinYin: 'zhouning' },
          { Id: 0, Name: '未指派' },
          {},
        ],
      },
    },
  })
  assert.deepEqual(members, [
    { id: '1', name: '林可' },
    { id: '2', name: 'zhouning' },
  ])
})

test('normalizeRelations reads Response.Issues', () => {
  const relations = normalizeRelations(fixture('relations'))
  assert.equal(relations[0].code, 2001)
  assert.equal(relations[0].type, 'DEFECT')
})

test('iteration labels use names and disambiguate duplicate names with the code', () => {
  const iterations = [
    { id: 1, code: '2601', name: '12 月迭代', status: 'PROCESSING' },
    { id: 2, code: '2602', name: '12 月迭代', status: 'WAIT_PROCESS' },
    { id: 3, code: '2511', name: '11 月迭代', status: 'COMPLETED' },
  ]
  assert.equal(formatIterationLabel(iterations, '2511'), '11 月迭代')
  assert.equal(formatIterationLabel(iterations, '2601'), '12 月迭代 · 2601')
  assert.equal(formatIterationLabel(iterations, '2602'), '12 月迭代 · 2602')
  assert.equal(formatIterationLabel(iterations, undefined), '全部迭代')
})
