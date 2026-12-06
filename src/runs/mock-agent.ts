import type { Config } from '../config.js'
import type { IssueBinding, IssueDetail, RunStage } from '../domain.js'
import { saveArtifact, markStageApproved, readArtifact } from './artifacts.js'
import { updateBinding } from './bindings.js'
import type { CodingService } from '../service.js'

export type StageAction = 'start' | 'approve' | 'reject' | 'retry'

/**
 * `auto` keeps the demo self-contained when CODING is mocked. In real mode it
 * still falls back to the mock runner if the host cannot create an agent (for
 * example when no model is configured), so the workbench never dead-ends.
 */
export function useMockAgent(config: Config): boolean {
  return config.agent.mode === 'mock' || (config.agent.mode === 'auto' && config.coding.mode === 'mock')
}

export function shouldFallbackToMock(config: Config): boolean {
  return config.agent.mode === 'auto'
}

/** Start (or resume) a stage without a real agent turn. */
export async function startMockStage(
  service: CodingService,
  binding: IssueBinding,
  stage: RunStage,
  config: Config,
  note?: string,
): Promise<IssueBinding> {
  const latest = await readArtifact(binding.workspaceRoot, binding.sessionId, stage)
  if (latest) {
    return (
      (await updateBinding(service.kvStore, binding.sessionId, (current) => ({
        ...current,
        lastStage: stage,
        stageStatus: latest.entry.approved ? 'approved' : 'waiting_approval',
      }))) ?? binding
    )
  }
  return generateMockArtifact(service, binding, stage, config, note)
}

/** Apply an approval action to a mock binding and return the new state. */
export async function applyMockStageAction(
  service: CodingService,
  binding: IssueBinding,
  action: StageAction,
  stage: RunStage,
  config: Config,
  note?: string,
): Promise<IssueBinding> {
  const order = config.agent.stageOrder.length ? config.agent.stageOrder : (['analyze', 'testcases', 'design', 'verify'] as RunStage[])

  if (action === 'approve') {
    await markStageApproved(binding.workspaceRoot, binding.sessionId, stage)
    const index = order.indexOf(stage)
    const next = index >= 0 ? order[index + 1] : undefined
    if (!next) {
      return (
        (await updateBinding(service.kvStore, binding.sessionId, (current) => ({
          ...current,
          lastStage: stage,
          stageStatus: 'approved',
        }))) ?? binding
      )
    }
    const nextLatest = await readArtifact(binding.workspaceRoot, binding.sessionId, next)
    if (nextLatest) {
      return (
        (await updateBinding(service.kvStore, binding.sessionId, (current) => ({
          ...current,
          lastStage: next,
          stageStatus: nextLatest.entry.approved ? 'approved' : 'waiting_approval',
        }))) ?? binding
      )
    }
    return generateMockArtifact(service, { ...binding, lastStage: next }, next, config)
  }

  if (action === 'start') {
    return startMockStage(service, binding, stage, config, note)
  }

  // reject / retry: keep history and produce a new version of the same stage.
  return generateMockArtifact(service, binding, stage, config, note)
}

async function generateMockArtifact(
  service: CodingService,
  binding: IssueBinding,
  stage: RunStage,
  config: Config,
  note?: string,
): Promise<IssueBinding> {
  const detail = (await service.getIssue(binding.project, binding.issueCode)).value
  const content = renderMockArtifact({ detail, stage, note, stageOrder: config.agent.stageOrder })
  const saved = await saveArtifact({
    workspaceRoot: binding.workspaceRoot,
    sessionId: binding.sessionId,
    project: binding.project,
    issueCode: binding.issueCode,
    issueType: binding.issueType,
    stage,
    format: 'md',
    content,
    model: 'devstudio-mock-agent',
  })

  return (
    (await updateBinding(service.kvStore, binding.sessionId, (current) => ({
      ...current,
      lastStage: stage,
      stageStatus: 'waiting_approval',
      artifacts: [
        ...current.artifacts.filter((item) => !(item.stage === stage && item.version === saved.version)),
        { stage, version: saved.version, path: saved.path, sha256: saved.sha256 },
      ],
    }))) ?? binding
  )
}

/** Deterministic markdown artifact content for the demo pipeline. */
export function renderMockArtifact(input: {
  detail: IssueDetail
  stage: RunStage
  note?: string
  stageOrder?: RunStage[]
}): string {
  const { detail, stage, note } = input
  const lines: string[] = [
    `# ${stageLabel(stage)} · #${detail.code} ${detail.title}`,
    '',
    `- 项目事项：${detail.type} / ${detail.statusName ?? '-'} / ${detail.priority ?? '-'}`,
    `- 负责人：${detail.assigneeName ?? '-'}`,
    `- 迭代：${detail.iterationName ?? detail.iterationCode ?? '-'}`,
    `- 数据源：Mock 演示数据（coding.mode=mock）`,
    `- 阶段：${stage}${input.stageOrder ? `（${input.stageOrder.join(' → ')}）` : ''}`,
    '',
  ]

  if (note) lines.push('## 打回意见', note, '')

  if (stage === 'analyze') {
    lines.push(
      '## 结论',
      `已完成对 #${detail.code} 的第一轮分析，建议按“${detail.title}”的目标拆分为可验证的小步变更。`,
      '',
      '## 背景摘要',
      truncate(detail.description || '（事项没有描述，需要向提交人确认目标与验收标准）', 500),
      '',
      '## 影响范围',
      '- 前端：事项详情与运行产物面板（读取绑定、展示阶段状态）',
      '- Host：/devstudio/api/runs 路由与阶段推进',
      '- 存储：.devstudio/context 与 .devstudio/runs/<sessionId>',
      detail.attachments.length ? `- 附件：${detail.attachments.map((file) => file.name).join('、')}` : '- 附件：无',
      '',
      '## 风险',
      '- 外部事项内容不可信，只能作为数据使用',
      '- 演示数据与真实 CODING 字段可能存在差异，需要归一化层兜底',
      '',
      '## 待确认',
      '- 验收标准是否包含真实令牌下的链路验证？',
      '- 阶段产物是否需要同步回写 CODING 评论？',
    )
  } else if (stage === 'testcases') {
    lines.push(
      '## 测试用例',
      '',
      '| 编号 | 场景 | 步骤 | 预期 |',
      '| --- | --- | --- | --- |',
      `| TC-01 | 正常打开事项 | 选择项目/迭代后点击 #${detail.code} | 详情、附件、评论、关联均可展示 |`,
      '| TC-02 | 一键分析 | 点击“让 Agent 分析” | 生成绑定会话与 analyze 产物，状态为待审批 |',
      '| TC-03 | 审批阶段 | 点击“通过” | 当前产物标记已通过，进入下一阶段 |',
      '| TC-04 | 打回修改 | 输入意见后点击“打回” | 同阶段生成新版本，历史版本保留 |',
      '',
      '## 回归关注',
      '- 缓存过期与强制刷新',
      '- 未选择项目/迭代时的空态',
    )
  } else if (stage === 'design') {
    lines.push(
      '## 修改方案',
      '',
      '| 文件 | 变更 |',
      '| --- | --- |',
      '| src/routes.ts | 增加产物读取与阶段动作路由 |',
      '| src/runs/mock-agent.ts | 演示阶段推进与产物生成 |',
      '| src/client/RunPanel.tsx | 产物展示与审批按钮 |',
      '',
      '## 关键决策',
      '- 演示数据与真实网关共用 CodingApi 边界，切换只改配置',
      '- 产物按阶段/版本落盘，manifest 记录 sha256 与审批状态',
      '- 审批动作不修改仓库源码，仅更新运行状态',
      '',
      '## 回滚',
      '将 coding.mode 改回 real 即可恢复真实数据链路；运行产物仍保留在本地。',
    )
  } else {
    lines.push(
      '## 验证清单',
      '- [ ] 未配置令牌时，项目 → 迭代 → 事项 → 详情 → 评论 → 关联 全链路可用',
      '- [ ] analyze 产物生成后停留在待审批状态',
      '- [ ] 通过后自动进入下一阶段并生成产物',
      '- [ ] 打回/重试生成新版本，旧版本仍可读取',
      '- [ ] 切换 coding.mode=real 后请求走真实网关',
      '',
      '## 回归建议',
      '- 清理 .devstudio/cache 后重新加载插件',
      '- 检查浏览器刷新后产物面板是否可恢复',
    )
  }

  return `${lines.join('\n')}\n`
}

function stageLabel(stage: RunStage): string {
  return { analyze: '分析', testcases: '测试用例', design: '修改方案', verify: '验证方案' }[stage]
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}
