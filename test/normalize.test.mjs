import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  formatIterationLabel,
  normalizeComments,
  normalizeCurrentUser,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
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
  assert.equal(issues[0].assigneeName, undefined)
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
