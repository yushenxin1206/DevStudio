import type {
  Attachment,
  Comment,
  IssueDetail,
  IssueRelation,
  IssueStatus,
  IssueSummary,
  IssueType,
  IterationSummary,
  ProjectMember,
  ProjectSummary,
} from '../domain.js'

type UnknownRecord = Record<string, unknown>

/** Project list: `Response.Data.ProjectList` (also tolerates `Response.ProjectList`). */
export function normalizeProjects(payload: unknown): ProjectSummary[] {
  const list = listFrom(payload, ['ProjectList', 'Projects', 'List'])
  return list.map((item) => {
    const record = asRecord(item)
    const id = num(record.Id)
    return {
      ...(id !== undefined ? { id } : {}),
      name: str(record.Name) ?? str(record.name) ?? '',
      displayName: str(record.DisplayName) ?? str(record.Name) ?? '',
      icon: str(record.Icon),
      archived: bool(record.Archived),
    }
  }).filter((item) => item.name !== '')
}

/**
 * Project members: `Response.Data.ProjectMembers`. Comment payloads carry only
 * `CreatorId`, so this is the name source used to label comments and creators.
 */
export function normalizeProjectMembers(payload: unknown): ProjectMember[] {
  const list = listFrom(payload, ['ProjectMembers', 'MemberList', 'List'])
  return list
    .map((item) => {
      const record = asRecord(item)
      const id = userId(record.Id) ?? userId(record.UserId)
      if (id === undefined) return undefined
      const name = str(record.Name) ?? str(record.NamePinYin)
      return name ? { id, name } : { id }
    })
    .filter((item): item is ProjectMember => item !== undefined)
}

/** Current user: `Response.User.Id`; no other field is needed by the plugin. */
export function normalizeCurrentUser(payload: unknown): { id?: number; username?: string } {
  const record = asRecord(unwrap(payload))
  const user = asRecord(record.User ?? record.user ?? record)
  const id = num(user.Id ?? user.id)
  // CODING access tokens carry a "token username"; the current user's GlobalKey
  // is the closest identity used for git basic auth when a legacy credential
  // only stored the token itself.
  const username = str(user.GlobalKey) ?? str(user.Name) ?? str(user.Email)
  return {
    ...(id !== undefined && Number.isInteger(id) && id > 0 ? { id } : {}),
    ...(username ? { username } : {}),
  }
}

/** Iteration list: `Response.Data.List`; the API identifies iterations by Code. */
export function normalizeIterations(payload: unknown): IterationSummary[] {
  const list = listFrom(payload, ['List', 'IterationList', 'Iterations'])
  return list.map((item) => {
    const record = asRecord(item)
    const code = record.Code ?? record.Id ?? ''
    const rawId = record.Id ?? record.Code ?? code
    return {
      id: typeof rawId === 'number' || typeof rawId === 'string' ? rawId : String(rawId),
      code: String(code),
      name: str(record.Name) ?? '',
      status: str(record.Status) ?? 'WAIT_PROCESS',
      startDate: dateStr(record.StartAt ?? record.StartDate),
      endDate: dateStr(record.EndAt ?? record.EndDate),
      createdAt: timestampStr(record.CreatedAt ?? record.CreatedTime),
    }
  }).filter((item) => item.code !== '')
}

/** Issue list: `Response.Data.List`. */
export function normalizeIssues(payload: unknown): IssueSummary[] {
  const list = listFrom(payload, ['List', 'IssueList', 'Issues'])
  return list.map(normalizeIssueSummary).filter((item): item is IssueSummary => item !== undefined)
}

export function normalizeIssueSummary(input: unknown): IssueSummary | undefined {
  const record = asRecord(input)
  const code = num(record.Code ?? record.IssueCode ?? record.code)
  if (code === undefined) return undefined
  const iteration = asRecord(record.Iteration)
  // The web route needs the iteration's internal id; `Iteration.Code` is the
  // per-project 编号 and must never be used as a substitute. Detail payloads
  // carry it as `Iteration.Id`; list rows only carry the scalar `IterationId`.
  const iterationId = nonZeroText(iteration.Id) ?? nonZeroText(record.IterationId)
  // `Assignee` is null in `DescribeIssueList`; only `AssigneeId` (scalar) and
  // `Assignees` (full member objects) are populated there.
  const assignee = asRecord(record.Assignee)
  const assigneeEntries = asArray(record.Assignees).map((item) => {
    const member = asRecord(item)
    // `Assignees` is normally a user object list, but tolerate bare ids too.
    return { id: userId(member.Id) ?? userId(item), name: str(member.Name) }
  })
  const priorityCode = str(record.Priority)
  // `Assignees` is the roster (id + name). `AssigneeId` only marks the primary
  // handler; it becomes an extra option only when that id is missing from the
  // roster, in which case the UI labels it `用户 #id`.
  const primaryId =
    userId(record.AssigneeId) ??
    userId(assignee.Id) ??
    assigneeEntries[0]?.id
  const assigneeIds = [
    ...new Set(
      [primaryId, ...assigneeEntries.map((entry) => entry.id)].filter(
        (value): value is string => value !== undefined,
      ),
    ),
  ]
  // Names must be read from the user object that owns the id: `assigneeName`
  // below only describes the primary assignee and must not label every member.
  const assigneeNames = new Map<string, string>()
  const rememberName = (id: string | undefined, name: string | undefined) => {
    if (id && name && !assigneeNames.has(id)) assigneeNames.set(id, name)
  }
  rememberName(userId(assignee.Id), str(assignee.Name))
  for (const entry of assigneeEntries) rememberName(entry.id, entry.name)
  const assignees = assigneeIds.map((id) => {
    const name = assigneeNames.get(id)
    return name ? { id, name } : { id }
  })
  // The list and the detail panel both render `assigneeName`, so a nameless
  // primary falls back to the same `用户 #id` text the filter option uses.
  const assigneeName =
    (primaryId ? assigneeNames.get(primaryId) : undefined) ??
    // An `Assignee` object without an id cannot be attributed to another member.
    (userId(assignee.Id) === undefined ? str(assignee.Name) : undefined) ??
    str(record.AssigneeName) ??
    (primaryId ? `用户 #${primaryId}` : undefined)
  return {
    code,
    type: normalizeIssueType(record.Type ?? record.IssueType) as Exclude<IssueType, 'ALL'>,
    title: str(record.Name) ?? str(record.Title) ?? `#${code}`,
    statusId: num(record.IssueStatusId),
    statusName: str(record.IssueStatusName) ?? str(record.StatusName),
    statusType: str(record.IssueStatusType),
    priority: priorityLabel(priorityCode),
    priorityCode,
    ...(assigneeIds.length > 0 ? { assigneeId: assigneeIds[0], assigneeIds, assignees } : {}),
    assigneeName,
    ...(iterationId !== undefined ? { iterationId } : {}),
    iterationCode: nonZeroText(iteration.Code) ?? nonZeroText(record.IterationCode),
    updatedAt: num(record.UpdatedAt),
  }
}

/** Issue detail: `Response.Issue` (also tolerates `Response.Data`). */
export function normalizeIssueDetail(payload: unknown): IssueDetail {
  const record = asRecord(extractIssue(payload))
  const summary = normalizeIssueSummary(record) ?? {
    code: num(record.Code) ?? 0,
    type: 'REQUIREMENT' as const,
    title: str(record.Name) ?? '',
  }
  const iteration = asRecord(record.Iteration)
  const creator = asRecord(record.Creator)
  const creatorId = userId(record.CreatorId) ?? userId(creator.Id)
  const creatorName = str(creator.Name) ?? str(record.CreatorName)
  return {
    ...summary,
    ...(creatorId !== undefined ? { creatorId } : {}),
    ...(creatorName !== undefined ? { creatorName } : {}),
    description: str(record.Description) ?? '',
    attachments: normalizeAttachments(record.Files),
    comments: [],
    relations: [],
    iterationName: str(iteration.Name),
  }
}

/** Comments: `Response.CommentList` (also tolerates `Response.Data.List`). */
export function normalizeComments(payload: unknown): Comment[] {
  const list = listFrom(payload, ['CommentList', 'List', 'Comments'])
  return list.map((item) => {
    const record = asRecord(item)
    const creator = asRecord(record.Creator)
    // A bare id may be the only author information CODING returns; keep it so
    // the service can turn it into a member name.
    const creatorId = num(record.CreatorId) ?? num(creator.Id)
    return {
      id: String(record.CommentId ?? record.Id ?? ''),
      // CODING's comment payload only carries `CreatorId`; some gateways also
      // expand the author. Keep every shape here so the service can resolve the
      // remaining ids to member names without losing a name that is present.
      author:
        str(record.CreatorName) ??
        str(asRecord(record.Creator).Name) ??
        str(record.Author) ??
        str(record.Creator),
      creatorId,
      content: stripHtml(str(record.RawContent) ?? str(record.Content) ?? ''),
      rawContent: str(record.Content),
      createdAt: num(record.CreatedAt),
      updatedAt: num(record.UpdatedAt),
      parentId: record.ParentId ? String(record.ParentId) : undefined,
      fileIds: asArray(record.FileId).map((id) => num(id)).filter((id): id is number => id !== undefined),
    }
  })
}

/** Relations: `Response.Issues` (requirement → related items). */
export function normalizeRelations(payload: unknown): IssueRelation[] {
  const list = listFrom(payload, ['Issues', 'IssueList', 'List'])
  return list.map((item) => {
    const record = asRecord(item)
    return {
      code: num(record.Code) ?? 0,
      title: str(record.Name) ?? '',
      type: normalizeIssueType(record.Type ?? record.IssueType),
      statusName: str(record.IssueStatusName),
      relation: 'related',
    }
  })
}

/** Status list: `Response.ProjectIssueStatusList` (id, name, type per issue type). */
export function normalizeIssueStatuses(payload: unknown): IssueStatus[] {
  const list = listFrom(payload, ['ProjectIssueStatusList', 'List', 'IssueStatusList'])
  return list
    .map((item) => {
      const record = asRecord(item)
      const status = asRecord(record.IssueStatus)
      const id = num(record.IssueStatusId ?? status.Id ?? record.Id)
      if (id === undefined) return undefined
      return {
        id,
        name: str(status.Name) ?? str(record.Name) ?? String(id),
        type: str(status.Type) ?? str(record.Type) ?? 'TODO',
      }
    })
    .filter((item): item is IssueStatus => item !== undefined)
}

/** Attachment URL: `Response.Url`, or a list of pre-signed URLs. */
export function normalizeAttachmentUrl(payload: unknown): string | undefined {
  const record = asRecord(payload)
  return (
    str(record.Url) ??
    firstString(record.AttachmentFileUrl) ??
    firstString(record.DescriptionImageUrl) ??
    firstString(record.CommentImageUrl)
  )
}

export function normalizeAttachmentUrlFrom(payload: unknown, fileId: string): string | undefined {
  const direct = normalizeAttachmentUrl(payload)
  if (direct) return direct
  const record = asRecord(payload)
  const items = asArray(record.AttachmentFileUrl)
  for (const item of items) {
    if (typeof item === 'string') return item
    const entry = asRecord(item)
    if (String(entry.FileId ?? '') === fileId) return str(entry.Url) ?? str(entry.DownloadUrl)
  }
  return undefined
}

function normalizeAttachments(input: unknown): Attachment[] {
  return asArray(input).map((item) => {
    const record = asRecord(item)
    return {
      fileId: String(record.FileId ?? record.Id ?? ''),
      name: str(record.Name) ?? '',
      type: record.Type as string | number | undefined,
      size: num(record.Size),
      url: str(record.Url),
    }
  }).filter((item) => item.fileId !== '')
}

function extractIssue(payload: unknown): unknown {
  const root = unwrap(payload)
  if (root.Issue) return root.Issue
  const data = asRecord(root.Data)
  if (data.Issue) return data.Issue
  return payload
}

function listFrom(payload: unknown, keys: string[]): unknown[] {
  const record = unwrap(payload)
  const data = asRecord(record.Data)
  for (const key of keys) {
    if (Array.isArray(record[key])) return record[key] as unknown[]
    if (Array.isArray(data[key])) return data[key] as unknown[]
  }
  if (Array.isArray(payload)) return payload
  return []
}

/** Tolerate both the full CODING envelope and its already-unwrapped `Response`. */
function unwrap(payload: unknown): UnknownRecord {
  const record = asRecord(payload)
  const response = asRecord(record.Response)
  return Object.keys(response).length ? response : record
}

export function normalizeIssueType(value: unknown): IssueType {
  const text = String(value ?? '').toUpperCase()
  if (text === 'DEFECT') return 'DEFECT'
  if (text === 'MISSION') return 'MISSION'
  if (text === 'EPIC') return 'EPIC'
  if (text === 'SUB_TASK' || text === 'SUBTASK') return 'SUB_TASK'
  if (text === 'ALL') return 'ALL'
  return 'REQUIREMENT'
}

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function codeText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return str(value)
}

/** CODING uses `0` for "no iteration"; it must not show as an iteration or a link. */
function nonZeroText(value: unknown): string | undefined {
  const text = codeText(value)
  return text === undefined || Number(text) === 0 ? undefined : text
}

/**
 * Assignee identity used by the `ASSIGNEE` condition. The contract wants a
 * user id; `AssigneeId` is only a fallback because some payloads omit it or
 * send 0 while the user object still carries the real id.
 *
 * Both number and string ids are canonicalised to one decimal string so the
 * same user can never be counted twice (e.g. `12`, `"12"` and `"0012"`).
 */
function userId(value: unknown): string | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : undefined
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim().replace(/^0+(?=\d)/, '')
  return /^[1-9]\d*$/.test(text) ? text : undefined
}

function bool(value: unknown): boolean {
  return value === true || value === 'true' || value === 1
}

/** CODING stores priority as `0`–`3`; the UI uses human-readable labels. */
function priorityLabel(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  return { '0': '低', '1': '中', '2': '高', '3': '紧急' }[value] ?? value
}

function dateStr(value: unknown): string | undefined {
  const n = num(value)
  if (n !== undefined && n > 0) {
    const date = new Date(n)
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10)
  }
  return str(value)
}

/**
 * Full-precision variant of `dateStr` for creation/update times: ordering must
 * not collapse two iterations created on the same day into one value. CODING
 * uses millisecond timestamps; `-28800000` is its "not set" sentinel and, like
 * any unparsable text, yields `undefined` instead of a fake date.
 */
function timestampStr(value: unknown): string | undefined {
  const n = num(value)
  if (n !== undefined && n > 0) {
    const date = new Date(n)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  const text = str(value)
  return text !== undefined && !Number.isNaN(Date.parse(text)) ? text : undefined
}

function firstString(value: unknown): string | undefined {
  return asArray(value).find((item): item is string => typeof item === 'string')
}

function stripHtml(html: string): string {
  return html
    .replace(/<img\b[^>]*>/gi, (tag) => `\n${htmlImageToMarkdown(tag)}\n`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .trim()
}

/** Keep HTML images in comment bodies so the Markdown renderer can show them. */
function htmlImageToMarkdown(tag: string): string {
  const src = htmlAttribute(tag, 'src')
  if (!src) return ''
  const alt = (htmlAttribute(tag, 'alt') ?? '').replace(/\]/g, '\\]')
  const title = htmlAttribute(tag, 'title')
  const suffix = title ? ` "${title.replace(/"/g, '\\"')}"` : ''
  return `![${alt}](${src}${suffix})`
}

function htmlAttribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}
