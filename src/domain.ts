export type IssueType = 'ALL' | 'REQUIREMENT' | 'DEFECT' | 'MISSION' | 'EPIC' | 'SUB_TASK'

export interface ProjectSummary {
  /** CODING `Project.Id`; only used to read project members. */
  id?: number
  name: string
  displayName: string
  icon?: string
  archived: boolean
}

/** One project member: `Id` is the user id comments refer to via `CreatorId`. */
export interface ProjectMember {
  id: string
  name?: string
}

export interface IterationSummary {
  id: number | string
  code: string
  name: string
  status: 'WAIT_PROCESS' | 'PROCESSING' | 'COMPLETED' | string
  startDate?: string
  endDate?: string
  /** `CreatedAt` as ISO text; the default-iteration rule orders by it. */
  createdAt?: string
}

/** One assignee with its own display name (multi-assignee issues). */
export interface IssueAssignee {
  id: string
  name?: string
}

export interface IssueSummary {
  code: number
  type: Exclude<IssueType, 'ALL'>
  title: string
  statusId?: number
  statusName?: string
  statusType?: string
  priority?: string
  priorityCode?: string
  assigneeId?: string
  /** All assignee user ids (multi-assignee issues); `assigneeId` is the first. */
  assigneeIds?: string[]
  /** Per-assignee identity; names here belong to the matching id, not to `assigneeName`. */
  assignees?: IssueAssignee[]
  assigneeName?: string
  /** Iteration `Code` (编号); also the segment the CODING web route addresses. */
  iterationCode?: string
  updatedAt?: number
}

export interface Attachment {
  fileId: string
  name: string
  type?: string | number
  size?: number
  url?: string
}

export interface Comment {
  id: string
  author?: string
  creatorId?: number
  content: string
  rawContent?: string
  createdAt?: number
  updatedAt?: number
  parentId?: string
  fileIds?: number[]
}

export interface IssueRelation {
  code: number
  title: string
  type: string
  statusName?: string
  relation: string
}

export interface IssueDetail extends IssueSummary {
  description: string
  attachments: Attachment[]
  comments: Comment[]
  relations: IssueRelation[]
  iterationName?: string
  /** `Creator.Id`; comments and assignees use the same user id space. */
  creatorId?: string
  creatorName?: string
  /** Browser address of this issue in the CODING web console, when it can be built. */
  codingUrl?: string
}

export interface IssueQuery {
  iteration?: string
  types?: string[]
  /** CODING `IssueStatusId` values; sent comma-separated. */
  statusIds?: string[]
  /** CODING status types, e.g. `TODO`/`PROCESSING`; excludes finished issues. */
  statusTypes?: string[]
  /** CODING user ids; `UNSPECIFIC` matches unassigned issues. */
  assignees?: string[]
  /** CODING priority codes (`0`–`3`); sent comma-separated. */
  priorities?: string[]
  keyword?: string
  limit?: number
}

/** One issue owns exactly one long-lived conversation. */
export interface IssueBinding {
  sessionId: string
  team: string
  project: string
  issueCode: number
  issueType: Exclude<IssueType, 'ALL'>
  title: string
  updatedAt: number
}

/**
 * What one conversation is opened for: a single issue, or a whole iteration.
 * Everything that must behave the same for both — the binding, the title, the
 * prompt section and the Workspace hand-off — is keyed by this union instead of
 * by a second code path.
 */
export type SessionScope =
  | { readonly kind: 'issue'; readonly project: string; readonly issueCode: number }
  | { readonly kind: 'iteration'; readonly project: string; readonly iterationCode: string }

/** One iteration owns exactly one long-lived conversation. */
export interface IterationBinding {
  sessionId: string
  team: string
  project: string
  /** Iteration `Code` (编号); the only stable iteration identity CODING offers. */
  iterationCode: string
  /** Iteration name, used as the session title's tail; falls back to the code. */
  iterationName?: string
  updatedAt: number
}

export interface IssueStatus {
  id: number
  name: string
  type: string
}
