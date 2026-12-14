import { isActionWhitelisted, isReadAction, isValidActionName } from '../actions.js'
import type { CodingService } from '../service.js'
import type {
  ApprovalLike,
  Context,
  PermissionPresetsLike,
  PreToolDecision,
} from '../types.js'

const TOOL_NAME = 'coding_open_api'

/**
 * Per-call approval policy. Reads and writes differ; write confirmation follows
 * the host preset instead of always asking, so Auto review and full access keep
 * their intended behavior.
 */
export function registerOpenApiApproval(ctx: Context, service: CodingService): void {
  ctx.on?.('tools/pre-execute', async (exec, next): Promise<PreToolDecision> => {
    if (String(exec?.name ?? '') !== TOOL_NAME) return next()
    const action = String(exec?.arguments?.Action ?? '').trim()
    if (!isValidActionName(action) || !isActionWhitelisted(service.allowedActions, action)) {
      return { kind: 'deny', reason: `Action ${action || '(缺失)'} 不在允许列表` }
    }
    if (isReadAction(action)) return { kind: 'allow' }

    const session = exec?.agent?.session
    const presets = ctx.get<PermissionPresetsLike>('permissionPresets')
    let preset: string | undefined
    if (session && presets) {
      try {
        preset = presets.current(session)
      } catch {
        preset = undefined
      }
    }
    if (preset === 'read-only') {
      return { kind: 'deny', reason: `只读权限不允许执行 ${action}` }
    }
    if (preset === 'danger-full-access' || preset === 'auto') {
      return { kind: 'allow' }
    }

    const approval = ctx.get<ApprovalLike>('approval')
    const policy = session && approval
      ? approval.overrideOf?.(session) ?? approval.config?.policy ?? 'ask'
      : 'ask'
    if (policy === 'never') return { kind: 'allow' }

    return {
      kind: 'ask',
      reason: `DevStudio 写操作：${action}`,
      displayReason: {
        en: `DevStudio wants to run ${action}.`,
        zh: `DevStudio 请求执行 ${action}。`,
      },
    }
  })
}
