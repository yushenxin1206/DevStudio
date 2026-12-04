import { CodingError } from '../coding/errors.js'
import type { Context, ToolRunContext } from '../types.js'

export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema object for the arguments. */
  parameters: Record<string, unknown>
  /** JSON Schema object for the canonical value returned by `run`. */
  outputSchema: Record<string, unknown>
  run: (args: Record<string, any>, exec: ToolRunContext) => Promise<unknown>
  renderText: (output: any, args: Record<string, any>) => string
}

/**
 * Adapter between the documented tool spec and DSH's raw `ToolDefinition`.
 * This is the M0 checkpoint for field-name drift: the rest of the plugin never
 * touches `ctx.tools` directly.
 */
export function registerTool(ctx: Context, spec: ToolSpec): void {
  ctx.tools.register({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    output: {
      schema: spec.outputSchema,
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: spec.renderText(value, (_args ?? {}) as Record<string, any>) },
      ],
    },
    execute: async (args: unknown, exec: ToolRunContext) => {
      validateArguments((args ?? {}) as Record<string, unknown>, spec.parameters)
      return spec.run((args ?? {}) as Record<string, any>, exec)
    },
  })
}

/** Minimal validation for raw JSON Schema tools (DSH validates typed `defineTool` tools itself). */
export function validateArguments(args: Record<string, unknown>, schema: Record<string, unknown>): void {
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : []

  for (const key of required) {
    if (args[key] === undefined || args[key] === null || args[key] === '') {
      throw new CodingError('INVALID_ARGUMENT', `缺少参数 ${key}`)
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const property = properties[key]
    if (!property || value === undefined) continue
    const expected = property.type
    if (expected === 'string' && typeof value !== 'string') {
      throw new CodingError('INVALID_ARGUMENT', `参数 ${key} 应为字符串`)
    }
    if (expected === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      throw new CodingError('INVALID_ARGUMENT', `参数 ${key} 应为数字`)
    }
    if (expected === 'boolean' && typeof value !== 'boolean') {
      throw new CodingError('INVALID_ARGUMENT', `参数 ${key} 应为布尔值`)
    }
    if (expected === 'array' && !Array.isArray(value)) {
      throw new CodingError('INVALID_ARGUMENT', `参数 ${key} 应为数组`)
    }
    if (Array.isArray(property.enum) && !property.enum.includes(value)) {
      throw new CodingError('INVALID_ARGUMENT', `参数 ${key} 取值无效`)
    }
  }
}
