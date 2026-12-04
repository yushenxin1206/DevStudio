export type IssueType = 'ALL' | 'REQUIREMENT' | 'DEFECT' | 'MISSION' | 'EPIC' | 'SUB_TASK'

export type RunStage = 'analyze' | 'testcases' | 'design' | 'verify'

export type StageStatus = 'idle' | 'running' | 'waiting_approval' | 'approved' | 'failed'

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
  content: string
  rawContent?: string
  createdAt?: number
  parentId?: string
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
  keyword?: string
  limit?: number
}

export interface IssueBinding {
  sessionId: string
  workspaceRoot: string
  team: string
  project: string
  issueCode: number
  issueType: Exclude<IssueType, 'ALL'>
  title: string
  lastStage: RunStage | null
  stageStatus: StageStatus
  artifacts: Array<{ stage: string; version: number; path: string; sha256: string }>
  updatedAt: number
}

export interface ArtifactEntry {
  stage: RunStage
  version: number
  format: 'md' | 'json'
  path: string
  sha256: string
  createdAt: number
  approved: boolean
}
