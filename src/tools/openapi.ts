import { isActionWhitelisted, isValidActionName } from '../actions.js'
import { CodingError } from '../coding/errors.js'
import type { CodingService } from '../service.js'
import type { Context } from '../types.js'
import { registerTool } from './registry.js'

const TOOL_NAME = 'coding_open_api'

/**
 * One generic CODING OpenAPI tool. It only validates the request shape and
 * delegates the call, result shaping and truncation to the service.
 */
export function registerOpenApiTool(ctx: Context, service: CodingService): void {
  registerTool(ctx, {
    name: TOOL_NAME,
    description: [
      '透传调用 CODING OpenAPI。',
      '入参：Action 和 params（JSON 字符串，解析成对象后原样透传）。',
      '返回：{ action, data, truncated? }，data 是字符串；发生截断时会追加说明。',
      'Action 不可用或参数不对会返回上游错误。',
    ].join(''),
    parameters: {
      type: 'object',
      properties: {
        Action: {
          type: 'string',
          description: 'CODING OpenAPI Action，区分大小写，必须命中白名单；白名单里的 * 表示放行全部 Action。',
        },
        params: {
          type: 'string',
          description: 'CODING 业务参数的 JSON 字符串，解析后必须是对象；省略时按空对象处理。',
        },
      },
      required: ['Action'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        data: { type: 'string' },
        truncated: { type: 'boolean' },
      },
      required: ['action', 'data'],
      additionalProperties: false,
    },
    renderText: (out) => JSON.stringify(out, null, 2),
    async run(args, exec) {
      const action = String(args.Action ?? '').trim()
      if (!isValidActionName(action)) {
        throw new CodingError('INVALID_ARGUMENT', 'Action 名称无效')
      }
      if (!isActionWhitelisted(service.allowedActions, action)) {
        throw new CodingError('INVALID_ARGUMENT', `Action ${action} 不在允许列表`)
      }
      const params = parseParams(args.params)
      return service.callOpenApi(action, params, exec?.callId)
    },
  })
}

function parseParams(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (typeof value !== 'string') {
    throw new CodingError('INVALID_ARGUMENT', 'params 必须是 JSON 字符串')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new CodingError('INVALID_ARGUMENT', 'params 不是合法 JSON')
  }
  if (!isRecord(parsed)) {
    throw new CodingError('INVALID_ARGUMENT', 'params 解析后必须是对象')
  }
  return parsed
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
