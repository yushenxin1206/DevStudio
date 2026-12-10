/**
 * Canonical string form of one raw CODING response. JSON-serializable data
 * becomes a JSON string; anything else falls back to its ordinary string form.
 * The same string is what the tool returns and what gets truncated.
 */
export function stringifyResult(
  data: unknown,
  maxChars: number,
): { data: string; truncated?: boolean } {
  let text: string
  try {
    const json = JSON.stringify(data)
    text = json === undefined ? String(data) : json
  } catch {
    text = String(data)
  }
  if (text.length <= maxChars) return { data: text }
  return {
    data: `${text.slice(0, maxChars)}\n[已截断] 返回内容超过上限，仅含前 ${maxChars} 字符；如需完整数据请用 PageSize / Limit 分页或缩小查询范围`,
    truncated: true,
  }
}
