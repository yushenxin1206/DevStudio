import type { Config } from '../config.js'
import type { RunStage } from '../domain.js'
import type { CodingService } from '../service.js'
import type { Context, ToolRunContext } from '../types.js'
import { getBindingBySession, putBinding } from '../runs/bindings.js'
import { saveArtifact } from '../runs/artifacts.js'
import { resolveWorkspaceRoot } from '../runs/launcher.js'
import { registerTool } from './registry.js'

const STAGES: RunStage[] = ['analyze', 'testcases', 'design', 'verify']

/** One write tool: persist a stage artifact for the current session's issue. */
export function registerArtifactTool(ctx: Context, service: CodingService, config: Config): void {
  registerTool(ctx, {
    name: 'devstudio_save_artifact',
    description:
      '把当前阶段的结论保存为产物文件（.devstudio/runs/<sessionId>/<stage>/v<n>.md|json），并更新 manifest。仅在完成阶段输出后调用。',
    parameters: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: STAGES, description: '阶段名' },
        format: { type: 'string', enum: ['md', 'json'], description: '产物格式，默认 md' },
        content: { type: 'string', description: '完整产物内容' },
        summary: { type: 'string', description: '一句话摘要（可选）' },
      },
      required: ['stage', 'content'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        version: { type: 'number' },
        sha256: { type: 'string' },
        stage: { type: 'string' },
      },
      required: ['path', 'version', 'sha256', 'stage'],
    },
    renderText: (out) => `已保存 ${out.stage} 产物 v${out.version}: ${out.path}`,
    async run(args, exec: ToolRunContext) {
      const stage = args.stage as RunStage
      const sessionId = exec.agent?.id
      if (!sessionId) {
        throw new Error('devstudio_save_artifact 必须在 DSH 会话内调用')
      }
      const binding = await getBindingBySession(service.kvStore, sessionId)
      const workspaceRoot = binding?.workspaceRoot ?? resolveWorkspaceRoot(config, String(args.project ?? ''))
      const saved = await saveArtifact({
        workspaceRoot,
        sessionId,
        project: binding?.project ?? '',
        issueCode: binding?.issueCode ?? 0,
        issueType: binding?.issueType ?? 'REQUIREMENT',
        stage,
        format: args.format === 'json' ? 'json' : 'md',
        content: String(args.content),
      })

      if (binding) {
        await putBinding(service.kvStore, {
          ...binding,
          artifacts: [
            ...binding.artifacts.filter((item) => !(item.stage === stage && item.version === saved.version)),
            { stage, version: saved.version, path: saved.path, sha256: saved.sha256 },
          ],
          updatedAt: Date.now(),
        })
      }

      return { ...saved, stage }
    },
  })
}
