export type IssueType = 'ALL' | 'REQUIREMENT' | 'DEFECT' | 'MISSION' | 'EPIC' | 'SUB_TASK'

export interface ProjectSummary {
  name: string
  displayName: string
  icon?: string
  archived: boolean
}

export interface IterationSummary {
  id: number | string
  code: string
  name: string
  status: 'WAIT_PROCESS' | 'PROCESSING' | 'COMPLETED' | string
  startDate?: string
  endDate?: string
}

export interface IssueSummary {
  code: number
  type: Exclude<IssueType, 'ALL'>
  title: string
  statusName?: string
  statusType?: string
  priority?: string
  priorityCode?: string
  assigneeId?: string
  assigneeName?: string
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
}

export interface IssueQuery {
  iteration?: string
  type?: IssueType
  status?: string
  /** CODING user id, comma-separated ids, or `UNSPECIFIC`. */
  assignee?: string
  /** CODING priority code (`0`–`3`), comma-separated codes are accepted. */
  priority?: string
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

export interface IssueStatus {
  id: number
  name: string
  type: string
}
