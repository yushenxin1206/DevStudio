import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeIterations, pickDefaultIteration, resolveIterationSelection } from '../lib/index.js'

/** Minimal normalized iteration; `createdAt` is ISO text as returned by normalizeIterations. */
function iteration(code, status, createdAt) {
  return { id: code, code, name: `迭代 ${code}`, status, createdAt }
}

test('有进行中的迭代时，只在进行中的里面取最近创建的一个', () => {
  const iterations = [
    iteration('2601', 'PROCESSING', '2026-11-30T00:00:00.000Z'),
    iteration('2602', 'PROCESSING', '2026-12-10T00:00:00.000Z'),
    // 更晚创建的已结束/未开始迭代不参与
    iteration('2511', 'COMPLETED', '2026-12-20T00:00:00.000Z'),
    iteration('2701', 'WAIT_PROCESS', '2026-12-25T00:00:00.000Z'),
  ]
  assert.equal(pickDefaultIteration(iterations)?.code, '2602')
})

test('没有进行中的迭代时，在全部迭代里取最近创建的一个', () => {
  const iterations = [
    iteration('2512', 'COMPLETED', '2026-11-30T00:00:00.000Z'),
    iteration('2511', 'COMPLETED', '2026-10-31T00:00:00.000Z'),
    iteration('2602', 'WAIT_PROCESS', '2026-12-10T00:00:00.000Z'),
  ]
  assert.equal(pickDefaultIteration(iterations)?.code, '2602')
  assert.equal(pickDefaultIteration([]), undefined)
})

test('创建时间相同时按迭代编号取较大者，且与接口顺序无关', () => {
  const createdAt = '2026-12-01T00:00:00.000Z'
  const forward = [
    iteration('2601', 'PROCESSING', createdAt),
    iteration('2602', 'PROCESSING', createdAt),
  ]
  assert.equal(pickDefaultIteration(forward)?.code, '2602')
  assert.equal(pickDefaultIteration([...forward].reverse())?.code, '2602')
})

test('创建时间缺失或不可解析时排在有时间之后', () => {
  assert.equal(
    pickDefaultIteration([
      iteration('2701', 'PROCESSING'),
      iteration('2702', 'PROCESSING', '不是时间'),
      iteration('2601', 'PROCESSING', '2026-11-30T00:00:00.000Z'),
    ])?.code,
    '2601',
  )
})

test('全部缺失时按编号取较大者；编号不可比时保留接口顺序', () => {
  assert.equal(
    pickDefaultIteration([iteration('2601', 'PROCESSING'), iteration('2602', 'PROCESSING')])?.code,
    '2602',
  )
  const named = [iteration('alpha', 'PROCESSING'), iteration('beta', 'PROCESSING')]
  assert.equal(pickDefaultIteration(named)?.code, 'alpha')
  assert.equal(pickDefaultIteration([...named].reverse())?.code, 'beta')
})

test('normalizeIterations 保留 CreatedAt 的毫秒精度，哨兵与缺失值不伪造时间', () => {
  const iterations = normalizeIterations({
    Data: {
      TotalRow: 4,
      List: [
        { Code: 8, Name: '同毫秒 A', Status: 'PROCESSING', CreatedAt: 1599027192000 },
        { Code: 9, Name: '同毫秒 B', Status: 'PROCESSING', CreatedAt: 1599027192001 },
        { Code: 10, Name: '未设置', Status: 'WAIT_PROCESS', CreatedAt: -28800000 },
        { Code: 11, Name: '缺失', Status: 'WAIT_PROCESS' },
      ],
    },
  })
  assert.equal(iterations[0].createdAt, '2020-09-02T06:13:12.000Z')
  assert.equal(iterations[1].createdAt, '2020-09-02T06:13:12.001Z')
  // 同一天创建也能分出先后，不会退化成按日比较
  assert.equal(
    pickDefaultIteration(iterations.filter((item) => item.status === 'PROCESSING'))?.code,
    '9',
  )
  assert.equal(iterations[2].createdAt, undefined)
  assert.equal(iterations[3].createdAt, undefined)
})

test('没有历史选择时按默认规则，并返回当前默认供下次持久化', () => {
  const iterations = [
    iteration('2601', 'WAIT_PROCESS', '2026-12-15T00:00:00.000Z'),
    iteration('2602', 'PROCESSING', '2026-12-10T00:00:00.000Z'),
  ]
  assert.deepEqual(resolveIterationSelection(iterations), { code: '2602', defaultCode: '2602' })
  assert.deepEqual(resolveIterationSelection(iterations, { defaultCode: '2602' }), {
    code: '2602',
    defaultCode: '2602',
  })
})

test('历史选择还在且默认迭代未变时保留用户选择', () => {
  const iterations = [
    iteration('2601', 'PROCESSING', '2026-11-30T00:00:00.000Z'),
    iteration('2602', 'PROCESSING', '2026-12-10T00:00:00.000Z'),
  ]
  // 用户手动选了较旧的 2601；重开面板/刷新时默认仍是 2602，应保留 2601。
  assert.deepEqual(resolveIterationSelection(iterations, { code: '2601', defaultCode: '2602' }), {
    code: '2601',
    defaultCode: '2602',
  })
  // 新出现一个未开始的迭代不会改变默认规则，也就不该打断用户的选择。
  const withWaiting = [...iterations, iteration('2701', 'WAIT_PROCESS', '2026-12-15T00:00:00.000Z')]
  assert.equal(
    resolveIterationSelection(withWaiting, { code: '2601', defaultCode: '2602' }).code,
    '2601',
  )
})

test('默认迭代变了（出现更新的进行中迭代）时改用默认，不固定在旧迭代', () => {
  const iterations = [
    iteration('2601', 'PROCESSING', '2026-11-30T00:00:00.000Z'),
    iteration('2602', 'PROCESSING', '2026-12-10T00:00:00.000Z'),
    iteration('2603', 'PROCESSING', '2026-12-15T00:00:00.000Z'),
  ]
  assert.deepEqual(resolveIterationSelection(iterations, { code: '2602', defaultCode: '2602' }), {
    code: '2603',
    defaultCode: '2603',
  })
})

test('历史迭代已不在列表或列表为空时回默认', () => {
  assert.equal(
    resolveIterationSelection([iteration('2602', 'PROCESSING', '2026-12-10T00:00:00.000Z')], {
      code: '2599',
      defaultCode: '2599',
    }).code,
    '2602',
  )
  assert.deepEqual(resolveIterationSelection([], { code: '2601', defaultCode: '2601' }), {
    code: undefined,
    defaultCode: undefined,
  })
})
