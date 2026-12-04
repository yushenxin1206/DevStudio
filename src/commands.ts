import type { Config } from './config.js'
import type { RunStage } from './domain.js'
import type { Logger } from './logging.js'
import { getBindingBySession, updateBinding } from './runs/bindings.js'
import { makeUserMessage, renderStagePrompt } from './runs/launcher.js'
import type { CodingService } from './service.js'
import type { Context } from './types.js'

const STAGE_DESCRIPTIONS: Array<[RunStage, string]> = [
  ['analyze', '基于当前事项做需求/缺陷分析'],
  ['testcases', '生成测试用例'],
  ['design', '生成修改方案'],
  ['verify', '生成验证方案'],
]

/** `/ds-analyze` and friends: drive the bound issue session without a model turn. */
export function registerCommands(ctx: Context, service: CodingService, config: Config, logger: Logger): void {
  for (const [stage, description] of STAGE_DESCRIPTIONS) {
    ctx.commands.register({
      name: `ds-${stage}`,
      description,
      handler: async (invocation: any) => {
        const agent = invocation?.agent
        if (!agent?.id) return { kind: 'error', text: '命令必须在 DSH 会话内执行' }

        const binding = await getBindingBySession(service.kvStore, agent.id)
        if (!binding) {
          return { kind: 'error', text: '当前会话未绑定 CODING 事项，请先在 DevStudio 面板点击“让 Agent 分析”' }
        }

        const note = typeof invocation.rawInput === 'string' ? invocation.rawInput.trim() : ''
        const text = renderStagePrompt(stage, binding) + (note ? `\n补充要求：${note}` : '')
        agent.followup(makeUserMessage(text))
        await updateBinding(service.kvStore, agent.id, (current) => ({
          ...current,
          lastStage: stage,
          stageStatus: 'running',
        }))
        logger.info(`stage ${stage} queued for session ${agent.id}`)
        return { kind: 'success', text: `已进入 ${stage} 阶段` }
      },
    })
  }

  ctx.commands.register({
    name: 'ds-status',
    description: '查看当前事项绑定与阶段状态',
    handler: async (invocation: any) => {
      const agent = invocation?.agent
      if (!agent?.id) return { kind: 'error', text: '命令必须在 DSH 会话内执行' }
      const binding = await getBindingBySession(service.kvStore, agent.id)
      if (!binding) return { kind: 'error', text: '当前会话未绑定 CODING 事项' }
      return {
        kind: 'success',
        text: [
          `项目：${binding.project}`,
          `事项：#${binding.issueCode} ${binding.title}`,
          `阶段：${binding.lastStage ?? '-'} (${binding.stageStatus})`,
          `产物：${binding.artifacts.length} 个`,
          `阶段顺序：${config.agent.stageOrder.join(' → ')}`,
        ].join('\n'),
      }
    },
  })
}
