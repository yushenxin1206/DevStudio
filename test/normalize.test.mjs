import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  normalizeComments,
  normalizeIssueDetail,
  normalizeIssues,
  normalizeIterations,
  normalizeProjects,
  normalizeRelations,
} from '../lib/index.js'

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))

test('normalizeProjects reads Response.Data.ProjectList', () => {
  const projects = normalizeProjects(fixture('projects'))
  assert.equal(projects.length, 2)
  assert.deepEqual(projects[0], { name: 'demo', displayName: 'Demo 项目', icon: undefined, archived: false })
  assert.equal(projects[1].archived, true)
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
  assert.equal(issues[1].type, 'DEFECT')
  assert.equal(issues[1].iterationCode, '8')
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

test('normalizeRelations reads Response.Issues', () => {
  const relations = normalizeRelations(fixture('relations'))
  assert.equal(relations[0].code, 2001)
  assert.equal(relations[0].type, 'DEFECT')
})
