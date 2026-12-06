import type { CodingApi } from './api.js'
import { CodingError } from './errors.js'

/**
 * Deterministic CODING fixtures used while the environment has no real token.
 * Payload shapes deliberately mirror the real gateway (envelope + PascalCase
 * fields) so `coding/normalize.ts` is exercised instead of bypassed.
 *
 * Switch back to live data with `coding.mode: real` (plus a token in
 * `coding.tokenRef`); nothing else in the plugin changes.
 */

interface MockFile {
  FileId: string
  Name: string
  Size: number
  Type: string
}

interface MockIssue {
  ProjectName: string
  Code: number
  Type: 'REQUIREMENT' | 'DEFECT' | 'MISSION'
  Name: string
  Description: string
  IssueStatusName: string
  IssueStatusType: string
  Priority: string
  Assignee: { Name: string }
  Iteration: { Code: string; Name: string }
  UpdatedAt: number
  Files: MockFile[]
}

const PROJECTS = [
  { Name: 'devstudio-demo', DisplayName: 'DevStudio 演示项目', Archived: false },
  { Name: 'payment-gateway', DisplayName: '支付网关', Archived: false },
  { Name: 'mobile-app', DisplayName: '移动端 App', Archived: false },
]

const ITERATIONS: Record<string, Array<{ Id: number; Code: number; Name: string; Status: string; StartAt: number; EndAt: number }>> = {
  'devstudio-demo': [
    { Id: 2601, Code: 2601, Name: '2026 年 12 月迭代', Status: 'PROCESSING', StartAt: 1764547200000, EndAt: 1767225600000 },
    { Id: 2511, Code: 2511, Name: '2026 年 11 月迭代', Status: 'COMPLETED', StartAt: 1761955200000, EndAt: 1764547200000 },
  ],
  'payment-gateway': [
    { Id: 2602, Code: 2602, Name: '支付稳定性专项', Status: 'PROCESSING', StartAt: 1764547200000, EndAt: 1767225600000 },
    { Id: 2512, Code: 2512, Name: '2026 年 11 月迭代', Status: 'COMPLETED', StartAt: 1761955200000, EndAt: 1764547200000 },
  ],
  'mobile-app': [
    { Id: 2603, Code: 2603, Name: '6.2 版本迭代', Status: 'PROCESSING', StartAt: 1764547200000, EndAt: 1767225600000 },
  ],
}

const ISSUES: MockIssue[] = [
  {
    ProjectName: 'devstudio-demo',
    Code: 101,
    Type: 'REQUIREMENT',
    Name: '支持从 CODING 一键发起 Agent 分析',
    Description: [
      '## 背景',
      '当前从 CODING 事项进入分析需要手工复制标题、描述和评论，信息容易遗漏。',
      '',
      '## 目标',
      '- 在 DevStudio 面板内选择事项后一键创建绑定会话',
      '- 自动生成上下文包并写入 `.devstudio/context`',
      '- 分析完成后产出可审批的阶段产物',
      '',
      '## 验收标准',
      '1. 未配置令牌时也应能用演示数据走通完整流程',
      '2. 阶段产物版本递增且可回看',
      '3. 打回后保留历史版本',
    ].join('\n'),
    IssueStatusName: '处理中',
    IssueStatusType: 'PROCESSING',
    Priority: 'P1',
    Assignee: { Name: '林可' },
    Iteration: { Code: '2601', Name: '2026 年 12 月迭代' },
    UpdatedAt: 1765000000000,
    Files: [
      { FileId: 'file-101-1', Name: '需求说明.md', Size: 2048, Type: 'md' },
      { FileId: 'file-101-2', Name: '交互草图.txt', Size: 4096, Type: 'txt' },
    ],
  },
  {
    ProjectName: 'devstudio-demo',
    Code: 102,
    Type: 'DEFECT',
    Name: '事项详情附件在深色模式下不可读',
    Description: '在深色模式下，附件链接颜色与背景接近，用户无法辨认。请在主题变量中补充对比度校验。',
    IssueStatusName: '处理中',
    IssueStatusType: 'PROCESSING',
    Priority: 'P2',
    Assignee: { Name: '周宁' },
    Iteration: { Code: '2601', Name: '2026 年 12 月迭代' },
    UpdatedAt: 1764900000000,
    Files: [],
  },
  {
    ProjectName: 'devstudio-demo',
    Code: 103,
    Type: 'REQUIREMENT',
    Name: '迭代列表支持按状态筛选',
    Description: '迭代列表需要支持“进行中 / 已结束 / 全部”筛选，并记住用户上次选择。',
    IssueStatusName: '待处理',
    IssueStatusType: 'WAIT_PROCESS',
    Priority: 'P3',
    Assignee: { Name: '陈默' },
    Iteration: { Code: '2601', Name: '2026 年 12 月迭代' },
    UpdatedAt: 1764800000000,
    Files: [],
  },
  {
    ProjectName: 'devstudio-demo',
    Code: 104,
    Type: 'MISSION',
    Name: '接入 CODING OpenAPI 网关',
    Description: '完成网关鉴权、分页与错误码映射，补齐缓存与单飞保护。',
    IssueStatusName: '已完成',
    IssueStatusType: 'COMPLETED',
    Priority: 'P2',
    Assignee: { Name: '林可' },
    Iteration: { Code: '2511', Name: '2026 年 11 月迭代' },
    UpdatedAt: 1763000000000,
    Files: [],
  },
  {
    ProjectName: 'payment-gateway',
    Code: 201,
    Type: 'DEFECT',
    Name: '支付回调偶发超时（P1）',
    Description: [
      '## 现象',
      '高峰期第三方支付回调偶发 5s 超时，导致订单状态短暂不一致。',
      '',
      '## 初步定位',
      '- 回调处理缺少幂等键，重试会重复入账',
      '- 数据库连接池在峰值时被打满',
    ].join('\n'),
    IssueStatusName: '处理中',
    IssueStatusType: 'PROCESSING',
    Priority: 'P1',
    Assignee: { Name: '赵毅' },
    Iteration: { Code: '2602', Name: '支付稳定性专项' },
    UpdatedAt: 1765100000000,
    Files: [{ FileId: 'file-201-1', Name: '回调超时日志.txt', Size: 8192, Type: 'txt' }],
  },
  {
    ProjectName: 'payment-gateway',
    Code: 202,
    Type: 'REQUIREMENT',
    Name: '支持微信支付分账',
    Description: '新增微信支付分账能力，需要覆盖分账接收方管理与失败重试。',
    IssueStatusName: '待处理',
    IssueStatusType: 'WAIT_PROCESS',
    Priority: 'P2',
    Assignee: { Name: '赵毅' },
    Iteration: { Code: '2602', Name: '支付稳定性专项' },
    UpdatedAt: 1765050000000,
    Files: [],
  },
  {
    ProjectName: 'payment-gateway',
    Code: 203,
    Type: 'DEFECT',
    Name: '退款状态同步延迟',
    Description: '退款成功后状态回写存在分钟级延迟，需要补充对账任务。',
    IssueStatusName: '已关闭',
    IssueStatusType: 'COMPLETED',
    Priority: 'P3',
    Assignee: { Name: '赵毅' },
    Iteration: { Code: '2512', Name: '2026 年 11 月迭代' },
    UpdatedAt: 1762800000000,
    Files: [],
  },
  {
    ProjectName: 'mobile-app',
    Code: 301,
    Type: 'REQUIREMENT',
    Name: '订单详情页增加物流轨迹',
    Description: '订单详情页需要展示物流轨迹时间线，支持空态与异常态。',
    IssueStatusName: '待处理',
    IssueStatusType: 'WAIT_PROCESS',
    Priority: 'P2',
    Assignee: { Name: '吴桐' },
    Iteration: { Code: '2603', Name: '6.2 版本迭代' },
    UpdatedAt: 1764700000000,
    Files: [],
  },
]

const COMMENTS: Record<string, Array<Record<string, unknown>>> = {
  'devstudio-demo:101': [
    {
      CommentId: 'c-101-1',
      CreatorName: '林可',
      Content: '<p>上下文包里需要包含关联缺陷，避免遗漏回归范围。</p>',
      CreatedAt: 1764910000000,
    },
    {
      CommentId: 'c-101-2',
      CreatorName: '周宁',
      Content: '<p>建议默认只读，写文件前必须经过审批。</p>',
      CreatedAt: 1764920000000,
    },
  ],
  'payment-gateway:201': [
    {
      CommentId: 'c-201-1',
      CreatorName: '赵毅',
      Content: '<p>已定位到第三方回调偶发重试，需要补幂等键。</p>',
      CreatedAt: 1765110000000,
    },
    {
      CommentId: 'c-201-2',
      CreatorName: '林可',
      Content: '<p>先补监控，再调整重试策略，避免放大流量。</p>',
      CreatedAt: 1765120000000,
    },
  ],
  'devstudio-demo:103': [
    {
      CommentId: 'c-103-1',
      CreatorName: '陈默',
      Content: '<p>状态筛选需要记住上次选择。</p>',
      CreatedAt: 1764810000000,
    },
  ],
}

const RELATIONS: Record<string, Array<Record<string, unknown>>> = {
  'devstudio-demo:101': [
    { Code: 102, Name: '事项详情附件在深色模式下不可读', Type: 'DEFECT', IssueStatusName: '处理中' },
  ],
  'payment-gateway:202': [
    { Code: 201, Name: '支付回调偶发超时（P1）', Type: 'DEFECT', IssueStatusName: '处理中' },
  ],
}

const ATTACHMENT_CONTENT: Record<string, string> = {
  'file-101-1': [
    '# 需求说明',
    '',
    '在 DevStudio 面板中选中事项后，一键创建绑定会话。',
    '',
    '## 流程',
    '1. 读取事项详情、评论与关联缺陷',
    '2. 生成上下文包写入 .devstudio/context',
    '3. 创建 Agent 会话并进入 analyze 阶段',
    '4. 产物保存后等待人工审批',
  ].join('\n'),
  'file-101-2': [
    '+----------------------+   +----------------------+',
    '| 项目 / 迭代 / 事项    |   | 事项详情 + Agent 产物 |',
    '+----------------------+   +----------------------+',
    '| 选择事项后点击“分析”  | → | 阶段时间线与审批按钮  |',
    '+----------------------+   +----------------------+',
  ].join('\n'),
  'file-201-1': [
    '[12:01:03] callback id=cb_9012 elapsed=5012ms status=timeout',
    '[12:01:05] callback id=cb_9012 retry=1 elapsed=342ms status=duplicate',
    '[12:01:05] WARN idempotency key missing, order=ORD-8821',
    '[12:02:11] pooled connection timeout after 3000ms',
  ].join('\n'),
}

/**
 * Mock implementation of the CODING gateway. Unknown actions fail loudly so a
 * missing fixture cannot silently turn into an empty result.
 */
export class MockCodingClient implements CodingApi {
  readonly mode = 'mock' as const

  async call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
    return this.handle(action, body) as T
  }

  attachmentContent(fileId: string): string | undefined {
    return ATTACHMENT_CONTENT[fileId]
  }

  private handle(action: string, body: Record<string, unknown>): unknown {
    switch (action) {
      case 'DescribeCodingProjects':
        return this.projects(body)
      case 'DescribeIterationList':
        return this.iterations(body)
      case 'DescribeIssueListWithPage':
        return this.issueList(body)
      case 'DescribeIssue':
        return this.issueDetail(body)
      case 'DescribeIssueCommentList':
        return this.issueComments(body)
      case 'DescribeRequirementDefectRelation':
        return this.relations(body)
      case 'DescribeIssueFileUrl':
        return this.fileUrl(body)
      default:
        throw new CodingError('NOT_FOUND', `Mock 未实现接口 ${action}`)
    }
  }

  private projects(body: Record<string, unknown>): unknown {
    const page = positiveInt(body.PageNumber, 1)
    const size = positiveInt(body.PageSize, 50)
    const start = (page - 1) * size
    return {
      Data: {
        ProjectList: PROJECTS.slice(start, start + size),
        TotalCount: PROJECTS.length,
      },
    }
  }

  private iterations(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const list = ITERATIONS[project] ?? []
    const offset = positiveInt(body.Offset, 0)
    const limit = positiveInt(body.Limit, 50)
    return { List: list.slice(offset, offset + limit), TotalCount: list.length }
  }

  private issueList(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const type = String(body.IssueType ?? 'ALL')
    const conditions = new Map<string, string>()
    for (const condition of asArray(body.Conditions)) {
      const record = asRecord(condition)
      if (record.Key && record.Value !== undefined) conditions.set(String(record.Key), String(record.Value))
    }

    const iteration = conditions.get('ITERATION')
    const status = conditions.get('STATUS')
    const keyword = (conditions.get('KEYWORD') ?? '').toLowerCase()

    const filtered = ISSUES.filter((issue) => {
      if (issue.ProjectName !== project) return false
      if (type !== 'ALL' && issue.Type !== type) return false
      if (iteration && String(issue.Iteration.Code) !== iteration) return false
      if (status && issue.IssueStatusName !== status && issue.IssueStatusType !== status) return false
      if (keyword && !`${issue.Code} ${issue.Name}`.toLowerCase().includes(keyword)) return false
      return true
    }).sort((a, b) => b.UpdatedAt - a.UpdatedAt)

    const page = positiveInt(body.PageNumber, 1)
    const size = positiveInt(body.PageSize, 50)
    const start = (page - 1) * size
    return {
      List: filtered.slice(start, start + size).map((issue) => this.summary(issue)),
      TotalCount: filtered.length,
    }
  }

  private issueDetail(body: Record<string, unknown>): unknown {
    const issue = this.findIssue(body)
    return { Issue: this.detail(issue) }
  }

  private issueComments(body: Record<string, unknown>): unknown {
    const issue = this.findIssue(body)
    return { CommentList: COMMENTS[`${issue.ProjectName}:${issue.Code}`] ?? [] }
  }

  private relations(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const code = Number(body.RequirementCode)
    const issue = ISSUES.find((item) => item.Code === code && (!project || item.ProjectName === project))
    if (!issue) throw new CodingError('NOT_FOUND', `Mock 事项 #${code} 不存在`)
    return { Issues: RELATIONS[`${issue.ProjectName}:${issue.Code}`] ?? [] }
  }

  private fileUrl(body: Record<string, unknown>): unknown {
    const fileId = String(body.FileId ?? '')
    if (!ATTACHMENT_CONTENT[fileId]) throw new CodingError('NOT_FOUND', `Mock 附件 ${fileId} 不存在`)
    return { Url: `/devstudio/api/mock/attachments/${encodeURIComponent(fileId)}` }
  }

  private findIssue(body: Record<string, unknown>): MockIssue {
    const project = String(body.ProjectName ?? '')
    const code = Number(body.IssueCode)
    const issue = ISSUES.find((item) => item.ProjectName === project && item.Code === code)
    if (!issue) throw new CodingError('NOT_FOUND', `Mock 事项 #${code} 不存在于项目 ${project}`)
    return issue
  }

  private summary(issue: MockIssue): Record<string, unknown> {
    return {
      Code: issue.Code,
      Type: issue.Type,
      Name: issue.Name,
      IssueStatusName: issue.IssueStatusName,
      IssueStatusType: issue.IssueStatusType,
      Priority: issue.Priority,
      Assignee: issue.Assignee,
      Iteration: issue.Iteration,
      UpdatedAt: issue.UpdatedAt,
    }
  }

  private detail(issue: MockIssue): Record<string, unknown> {
    return {
      ...this.summary(issue),
      ProjectName: issue.ProjectName,
      Description: issue.Description,
      Files: issue.Files,
    }
  }
}

export function mockAttachmentContent(fileId: string): string | undefined {
  return ATTACHMENT_CONTENT[fileId]
}

function positiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
