import type { CodingApi } from './api.js'
import { envelope, mockError, type CodingEnvelope } from './envelope.js'

/**
 * Deterministic CODING fixtures shaped exactly like document.yaml:
 * `Response` envelope, PascalCase fields, `DescribeIssueList` offset/limit
 * pagination, full project/iteration/issue/comment/attachment/relation fields,
 * and documented `Response.Error.Code` values.
 *
 * `coding.mode` only decides which CodingApi implementation is used. Every
 * caller above this file sees the same contract and normalization path.
 */

type Json = Record<string, any>

const REQUEST_ID = 'mock-request'

const PROJECTS: Json[] = [
  {
    Id: 1001,
    CreatedAt: 1767225600000,
    UpdatedAt: 1796083200000,
    Status: 1,
    Type: 2,
    MaxMember: 100,
    Name: 'devstudio-demo',
    DisplayName: 'DevStudio 演示项目',
    Description: 'DevStudio 插件联调项目',
    Icon: 'https://e.coding.net/static/project_icon/scenery-version-2-4.svg',
    TeamOwnerId: 1,
    UserOwnerId: 1,
    StartDate: 1767225600000,
    EndDate: 1830268800000,
    TeamId: 1,
    IsDemo: false,
    Archived: false,
    ProgramIds: [11],
  },
  {
    Id: 1002,
    CreatedAt: 1769904000000,
    UpdatedAt: 1796083200000,
    Status: 1,
    Type: 2,
    MaxMember: 50,
    Name: 'payment-gateway',
    DisplayName: '支付网关',
    Description: '支付网关服务',
    Icon: 'https://e.coding.net/static/project_icon/scenery-version-2-5.svg',
    TeamOwnerId: 1,
    UserOwnerId: 2,
    StartDate: 1769904000000,
    EndDate: 1830268800000,
    TeamId: 1,
    IsDemo: false,
    Archived: false,
    ProgramIds: [],
  },
  {
    Id: 1003,
    CreatedAt: 1775001600000,
    UpdatedAt: 1796083200000,
    Status: 1,
    Type: 1,
    MaxMember: 30,
    Name: 'mobile-app',
    DisplayName: '移动端 App',
    Description: '移动端客户端',
    Icon: 'https://e.coding.net/static/project_icon/scenery-version-2-6.svg',
    TeamOwnerId: 1,
    UserOwnerId: 3,
    StartDate: 1775001600000,
    EndDate: 1830268800000,
    TeamId: 1,
    IsDemo: false,
    Archived: false,
    ProgramIds: [],
  },
]

function user(id: number, name: string, avatar = ''): Json {
  return {
    Id: id,
    Status: 1,
    Avatar: avatar,
    Name: name,
    Email: `${name}@example.com`,
    TeamId: 1,
    Phone: '',
    GlobalKey: `coding-${id}`,
    TeamGlobalKey: 'coding',
  }
}

const USERS: Record<number, Json> = {
  1: user(1, '林可'),
  2: user(2, '周宁'),
  3: user(3, '陈默'),
  4: user(4, '赵毅'),
  5: user(5, '吴桐'),
  6: user(6, '史红亮'),
  7: user(7, '王欢'),
}

const UNASSIGNED = user(0, '')

function projectByName(name: string): Json {
  return PROJECTS.find((project) => project.Name === name) ?? PROJECTS[0]!
}

function issueTypeDetail(type: string): Json {
  const table: Record<string, Json> = {
    REQUIREMENT: { Id: 8500450, Name: '需求', IssueType: 'REQUIREMENT', Description: '需求描述', IsSystem: true },
    DEFECT: { Id: 8500451, Name: '缺陷', IssueType: 'DEFECT', Description: '缺陷描述', IsSystem: true },
    MISSION: { Id: 8500452, Name: '任务', IssueType: 'MISSION', Description: '任务描述', IsSystem: true },
    EPIC: { Id: 8500453, Name: '史诗', IssueType: 'EPIC', Description: '史诗描述', IsSystem: true },
    SUB_TASK: { Id: 8500454, Name: '子工作项', IssueType: 'SUB_TASK', Description: '子工作项描述', IsSystem: true },
  }
  return table[type] ?? table.REQUIREMENT!
}

function iterationSimple(code: number, name: string, status: string, id: number): Json {
  return { Code: code, Name: name, Status: status, Id: id }
}

/**
 * Real payloads expose a per-project iteration `Code` (编号) and a different
 * internal `Id`; issue detail carries both, list rows only `IterationId`.
 */
function iterationInternalId(code: number): number {
  return 900_000 + code
}

function iteration(
  project: string,
  code: number,
  name: string,
  status: 'WAIT_PROCESS' | 'PROCESSING' | 'COMPLETED',
  startAt: number,
  endAt: number,
  counts: [number, number, number],
): Json {
  const [wait, processing, completed] = counts
  const total = wait + processing + completed
  return {
    CreatedAt: startAt - 86_400_000,
    UpdatedAt: endAt,
    Name: name,
    Code: code,
    Goal: `${name} 目标`,
    StartAt: startAt,
    EndAt: endAt,
    Assignee: 1,
    Creator: 1,
    Starter: 1,
    Completer: status === 'COMPLETED' ? 1 : 0,
    Status: status,
    WaitProcessCount: wait,
    ProcessingCount: processing,
    CompletedCount: completed,
    CompletedPercent: total ? Math.round((completed / total) * 100) : 0,
    ProjectName: project,
  }
}

const ITERATIONS: Record<string, Json[]> = {
  'devstudio-demo': [
    iteration('devstudio-demo', 2601, '2026 年 12 月迭代', 'PROCESSING', 1796083200000, 1798761600000, [1, 2, 1]),
    iteration('devstudio-demo', 2511, '2026 年 11 月迭代', 'COMPLETED', 1793491200000, 1796083200000, [0, 0, 2]),
  ],
  'payment-gateway': [
    iteration('payment-gateway', 2602, '支付稳定性专项', 'PROCESSING', 1796083200000, 1798761600000, [0, 2, 0]),
    iteration('payment-gateway', 2512, '2026 年 11 月迭代', 'COMPLETED', 1793491200000, 1796083200000, [0, 0, 1]),
  ],
  'mobile-app': [
    iteration('mobile-app', 2603, '6.2 版本迭代', 'PROCESSING', 1796083200000, 1798761600000, [1, 0, 0]),
  ],
}

function issueFile(fileId: number, name: string, size: number, type: 1 | 2 | 3 | 4): Json {
  return {
    FileId: fileId,
    Name: name,
    Size: size,
    Type: type,
    Url: `/devstudio/api/mock/attachments/${fileId}`,
  }
}

const FILE_CONTENT: Record<string, string> = {
  '10101': [
    '# 需求说明',
    '',
    '在 DevStudio 面板中选中事项后，一键打开绑定对话。',
    '',
    '## 流程',
    '1. 打开事项对话，自动注入项目名称、事项类型与 ID',
    '2. Agent 通过工具查询详情、评论与关联缺陷',
    '3. 用户在输入框旁选择指令模板并发送',
    '4. 评论、改状态、关联等写操作执行前需确认',
  ].join('\n'),
  '10102': [
    '+----------------------+   +----------------------+',
    '| 项目 / 迭代 / 事项    |   | 事项详情（只读）      |',
    '+----------------------+   +----------------------+',
    '| 选择事项后点击“打开对话” | → | 原生 Chat + 指令模板 |',
    '+----------------------+   +----------------------+',
  ].join('\n'),
  '20101': [
    '[12:01:03] callback id=cb_9012 elapsed=5012ms status=timeout',
    '[12:01:05] callback id=cb_9012 retry=1 elapsed=342ms status=duplicate',
    '[12:01:05] WARN idempotency key missing, order=ORD-8821',
    '[12:02:11] pooled connection timeout after 3000ms',
  ].join('\n'),
}

/**
 * Mock image assets used by the Markdown rendering fixture. Names are looked up
 * after the route decodes percent-encoded path segments.
 */
const MOCK_IMAGES: Record<string, { contentType: string; data: string }> = {
  'diagram.svg': { contentType: 'image/svg+xml; charset=utf-8', data: svgImage('架构示意图', 640, 360, '#3B82F6') },
  '测试.svg': { contentType: 'image/svg+xml; charset=utf-8', data: svgImage('百分号编码图片', 480, 240, '#10B981') },
  'small.svg': { contentType: 'image/svg+xml; charset=utf-8', data: svgImage('缩略图 A', 160, 120, '#8B5CF6') },
  '缩略图.svg': { contentType: 'image/svg+xml; charset=utf-8', data: svgImage('缩略图 B', 160, 120, '#EC4899') },
  'wide.svg': { contentType: 'image/svg+xml; charset=utf-8', data: svgImage('超宽截图 2400 × 900', 2400, 900, '#F59E0B') },
}

function svgImage(label: string, width: number, height: number, color: string): string {
  const fontSize = Math.round(Math.min(width, height) / 10)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">`,
    `<rect width="100%" height="100%" fill="${color}"/>`,
    `<rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="4"/>`,
    `<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="${fontSize}">${label}</text>`,
    '</svg>',
  ].join('')
}

interface IssueInput {
  project: string
  code: number
  type: 'REQUIREMENT' | 'DEFECT' | 'MISSION'
  name: string
  description: string
  statusId: number
  statusName: string
  statusType: 'TODO' | 'PROCESSING' | 'COMPLETED'
  priority: '' | '0' | '1' | '2' | '3'
  /** Primary handler id (`AssigneeId` in the list payload). */
  assigneeId: number
  /** Member ids carried by `Assignees`; defaults to `[assigneeId]`. */
  assigneeIds?: number[]
  /** Mirror the real list payload where `Assignee` is null but ids are present. */
  nullAssignee?: boolean
  iterationCode: number
  iterationName: string
  iterationStatus: string
  created: number
  updated: number
  start?: number
  due?: number
  completed?: number
  storyPoint?: string
  workingHours?: number
  files?: Json[]
  labels?: Json[]
  customFields?: Json[]
  thirdLinks?: Json[]
  parent?: Json
  parentType?: string
  relationCodes?: number[]
  comments?: Json[]
}

const ZERO_EPIC = {
  Code: 0,
  Type: '',
  Name: '',
  IssueStatusId: 0,
  IssueStatusName: '',
  Priority: '',
  Assignee: { ...UNASSIGNED },
}

function simpleIssue(
  code: number,
  type: string,
  name: string,
  statusId: number,
  statusName: string,
  statusType: string,
  priority: string,
  assigneeId: number,
): Json {
  return {
    Assignee: USERS[assigneeId] ?? UNASSIGNED,
    Code: code,
    IssueStatusId: statusId,
    IssueStatusName: statusName,
    IssueStatusType: statusType,
    IssueTypeDetail: issueTypeDetail(type),
    Name: name,
    Priority: priority,
    Type: type,
  }
}

function makeIssue(input: IssueInput): Json {
  const project = projectByName(input.project)
  const assignee = USERS[input.assigneeId] ?? UNASSIGNED
  const iterationId = iterationInternalId(input.iterationCode)
  const iteration = iterationSimple(input.iterationCode, input.iterationName, input.iterationStatus, iterationId)
  const members = (input.assigneeIds ?? [input.assigneeId])
    .map((id) => USERS[id])
    .filter((member): member is Json => member !== undefined)
  return {
    ProjectName: input.project,
    Issue: {
      Epic: { ...ZERO_EPIC },
      ParentType: input.parentType ?? input.type,
      Code: input.code,
      Type: input.type,
      Name: input.name,
      Description: input.description,
      IterationId: iterationId,
      IssueStatusId: input.statusId,
      IssueStatusName: input.statusName,
      IssueStatusType: input.statusType,
      Priority: input.priority,
      AssigneeId: input.assigneeId || 0,
      Assignee: input.nullAssignee ? null : assignee,
      StartDate: input.start ?? 0,
      DueDate: input.due ?? 0,
      WorkingHours: input.workingHours ?? 0,
      Creator: USERS[1] ?? UNASSIGNED,
      StoryPoint: input.storyPoint ?? '',
      CreatedAt: input.created,
      UpdatedAt: input.updated,
      CompletedAt: input.completed ?? 0,
      ProjectModule: { Id: 0, Name: '' },
      Watchers: [USERS[1] ?? UNASSIGNED],
      Labels: input.labels ?? [],
      Files: input.files ?? [],
      RequirementType: { Id: 0, Name: '' },
      DefectType: input.type === 'DEFECT' ? { Id: 1, Name: '功能缺陷', IconUrl: '' } : { Id: 0, Name: '', IconUrl: '' },
      CustomFields: input.customFields ?? [],
      ThirdLinks: input.thirdLinks ?? [],
      SubTasks: [],
      Parent: input.parent ?? {
        ...simpleIssue(0, '', '', 0, '', '', '', 0),
        IssueTypeDetail: issueTypeDetail(''),
      },
      Iteration: iteration,
      IssueTypeDetail: issueTypeDetail(input.type),
      IssueTypeId: issueTypeDetail(input.type).Id,
      Project: project,
      Assignees: members,
    },
    Files: input.files ?? [],
    Comments: input.comments ?? [],
    RelationCodes: input.relationCodes ?? [],
  }
}

function comment(commentId: number, creatorId: number, rawContent: string, createdAt: number, parentId = 0, fileIds: number[] = []): Json {
  return {
    CommentId: commentId,
    ParentId: parentId,
    Content: `<p>${rawContent}</p>`,
    RawContent: rawContent,
    CreatorId: creatorId,
    CreatedAt: createdAt,
    UpdatedAt: createdAt,
    FileId: fileIds,
  }
}

const ISSUES: Json[] = [
  makeIssue({
    project: 'devstudio-demo',
    code: 101,
    type: 'REQUIREMENT',
    name: '支持从 CODING 一键发起 Agent 分析',
    description: [
      '## 背景',
      '当前从 CODING 事项进入分析需要手工复制标题、描述和评论，信息容易遗漏。',
      '',
      '## 目标',
      '- 在 DevStudio 面板内选择事项后一键打开常驻对话',
      '- 对话只注入项目名称、事项类型与 ID，其余信息由 Agent 通过工具查询',
      '- 输入框旁按事项类型提供常用指令模板',
      '',
      '## 验收标准',
      '1. 未配置模型时应明确提示，不伪造回答',
      '2. 同一事项重复打开对话始终复用同一个会话',
      '3. 评论、改状态、关联等写操作执行前需确认',
      '',
      '## 图片渲染验证（Mock）',
      '带 alt 与 title 的普通图片：',
      '![架构示意图](/devstudio/api/mock/images/diagram.svg "架构流程图")',
      '',
      '一行多图：![缩略图 A](/devstudio/api/mock/images/small.svg) ![缩略图 B](/devstudio/api/mock/images/%E7%BC%A9%E7%95%A5%E5%9B%BE.svg?X-Amz-Signature=abc%2Fdef%3D&X-Amz-Expires=600)',
      '',
      '超大图（2400 × 900，应限制在容器内）：',
      '![超宽截图](/devstudio/api/mock/images/wide.svg)',
      '',
      '加载失败图（应显示占位与提示）：',
      '![无法加载的图片](/devstudio/api/mock/images/missing.svg)',
      '',
      '签名过期图（应显示过期提示，不发请求）：',
      '![过期签名图](http://thumbor.coding.udp.cntaiping.com/unsafe/minio%3A9000%2Fbucket%2Fexpired.png%3FX-Amz-Date%3D20200101T000000Z%26X-Amz-Expires%3D3600%26X-Amz-Signature%3Dabc)',
      '',
      'HTML 图片：<img src="/devstudio/api/mock/images/diagram.svg" alt="HTML 图片" title="HTML 图片示例">',
      '',
      '行内代码里的图片语法保持原样：`![行内代码不应渲染](/devstudio/api/mock/images/diagram.svg)`',
      '',
      '```markdown',
      '![代码块不应渲染](/devstudio/api/mock/images/diagram.svg)',
      '```',
    ].join('\n'),
    statusId: 2,
    statusName: '处理中',
    statusType: 'PROCESSING',
    priority: '2',
    assigneeId: 1,
    iterationCode: 2601,
    iterationName: '2026 年 12 月迭代',
    iterationStatus: 'PROCESSING',
    created: 1795736000000,
    updated: 1796536000000,
    start: 1796083200000,
    due: 1798761600000,
    storyPoint: '5',
    workingHours: 12,
    files: [issueFile(10101, '需求说明.md', 2048, 1), issueFile(10102, '交互草图.txt', 4096, 1)],
    labels: [{ Id: 1, Name: 'DevStudio', Color: '#3B82F6' }],
    customFields: [{ Id: 29, ValueString: '是', Name: '需要回归' }],
    thirdLinks: [{ Id: 1, ThirdType: 'coding', Link: 'https://coding.net', Title: '原始事项' }],
    relationCodes: [102],
    comments: [
      comment(
        10101,
        1,
        [
          '查询详情时要包含关联缺陷，避免遗漏回归范围。',
          '',
          '![评论截图](/devstudio/api/mock/images/%E6%B5%8B%E8%AF%95.svg)',
        ].join('\n'),
        1796446000000,
      ),
      comment(10102, 2, '所有写操作都需要先确认。', 1796456000000, 10101),
    ],
  }),
  makeIssue({
    project: 'devstudio-demo',
    code: 102,
    type: 'DEFECT',
    name: '事项详情附件在深色模式下不可读',
    description: '在深色模式下，附件链接颜色与背景接近，用户无法辨认。请在主题变量中补充对比度校验。',
    statusId: 2,
    statusName: '处理中',
    statusType: 'PROCESSING',
    priority: '1',
    assigneeId: 2,
    // Real payloads can carry several handlers; `AssigneeId` stays the primary.
    assigneeIds: [2, 7],
    iterationCode: 2601,
    iterationName: '2026 年 12 月迭代',
    iterationStatus: 'PROCESSING',
    created: 1795836000000,
    updated: 1796436000000,
    due: 1798243200000,
    storyPoint: '2',
    workingHours: 4,
    labels: [],
    relationCodes: [],
    comments: [comment(10201, 2, '已在深色主题复现，链接对比度约 1.8:1。', 1796486000000)],
  }),
  makeIssue({
    project: 'devstudio-demo',
    code: 103,
    type: 'REQUIREMENT',
    name: '迭代列表支持按状态筛选',
    description: '迭代列表需要支持“进行中 / 已结束 / 全部”筛选，并记住用户上次选择。',
    statusId: 1,
    statusName: '未开始',
    statusType: 'TODO',
    priority: '0',
    // Primary handler missing from `Assignees`, and `Assignee` is null even in
    // the detail payload: both views must fall back to `用户 #6`.
    assigneeId: 6,
    assigneeIds: [1, 7],
    nullAssignee: true,
    iterationCode: 2601,
    iterationName: '2026 年 12 月迭代',
    iterationStatus: 'PROCESSING',
    created: 1795636000000,
    updated: 1796336000000,
    storyPoint: '3',
    labels: [{ Id: 2, Name: '体验', Color: '#10B981' }],
    customFields: [],
    relationCodes: [],
    comments: [comment(10301, 3, '状态筛选需要记住上次选择。', 1796346000000)],
  }),
  makeIssue({
    project: 'devstudio-demo',
    code: 104,
    type: 'MISSION',
    name: '接入 CODING OpenAPI 网关',
    description: '完成网关鉴权、分页与错误码映射，补齐缓存与单飞保护。',
    statusId: 3,
    statusName: '已完成',
    statusType: 'COMPLETED',
    priority: '2',
    assigneeId: 1,
    iterationCode: 2511,
    iterationName: '2026 年 11 月迭代',
    iterationStatus: 'COMPLETED',
    created: 1793536000000,
    updated: 1794536000000,
    completed: 1794536000000,
    storyPoint: '8',
    workingHours: 20,
    parent: simpleIssue(101, 'REQUIREMENT', '支持从 CODING 一键发起 Agent 分析', 2, '处理中', 'PROCESSING', '2', 1),
    parentType: 'REQUIREMENT',
    labels: [],
    customFields: [],
    relationCodes: [],
    comments: [],
  }),
  makeIssue({
    project: 'payment-gateway',
    code: 201,
    type: 'DEFECT',
    name: '支付回调偶发超时（P1）',
    description: [
      '## 现象',
      '高峰期第三方支付回调偶发 5s 超时，导致订单状态短暂不一致。',
      '',
      '## 初步定位',
      '- 回调处理缺少幂等键，重试会重复入账',
      '- 数据库连接池在峰值时被打满',
    ].join('\n'),
    statusId: 2,
    statusName: '处理中',
    statusType: 'PROCESSING',
    priority: '3',
    assigneeId: 4,
    iterationCode: 2602,
    iterationName: '支付稳定性专项',
    iterationStatus: 'PROCESSING',
    created: 1795536000000,
    updated: 1796636000000,
    start: 1796083200000,
    due: 1797897600000,
    storyPoint: '8',
    workingHours: 16,
    files: [issueFile(20101, '回调超时日志.txt', 8192, 1)],
    labels: [{ Id: 3, Name: '线上问题', Color: '#EF4444' }],
    customFields: [],
    relationCodes: [202],
    comments: [
      comment(20101, 4, '已定位到第三方回调偶发重试，需要补幂等键。', 1796646000000),
      comment(20102, 1, '先补监控，再调整重试策略，避免放大流量。', 1796656000000),
    ],
  }),
  makeIssue({
    project: 'payment-gateway',
    code: 202,
    type: 'REQUIREMENT',
    name: '支持微信支付分账',
    description: '新增微信支付分账能力，需要覆盖分账接收方管理与失败重试。',
    statusId: 1,
    statusName: '未开始',
    statusType: 'TODO',
    priority: '1',
    assigneeId: 4,
    iterationCode: 2602,
    iterationName: '支付稳定性专项',
    iterationStatus: 'PROCESSING',
    created: 1795586000000,
    updated: 1796586000000,
    storyPoint: '5',
    labels: [],
    customFields: [],
    relationCodes: [201],
    comments: [],
  }),
  makeIssue({
    project: 'payment-gateway',
    code: 203,
    type: 'DEFECT',
    name: '退款状态同步延迟',
    description: '退款成功后状态回写存在分钟级延迟，需要补充对账任务。',
    statusId: 4,
    statusName: '已关闭',
    statusType: 'COMPLETED',
    priority: '0',
    assigneeId: 4,
    iterationCode: 2512,
    iterationName: '2026 年 11 月迭代',
    iterationStatus: 'COMPLETED',
    created: 1793636000000,
    updated: 1794336000000,
    completed: 1794336000000,
    storyPoint: '3',
    labels: [],
    customFields: [],
    relationCodes: [],
    comments: [],
  }),
  makeIssue({
    project: 'mobile-app',
    code: 301,
    type: 'REQUIREMENT',
    name: '订单详情页增加物流轨迹',
    description: '订单详情页需要展示物流轨迹时间线，支持空态与异常态。',
    statusId: 1,
    statusName: '未开始',
    statusType: 'TODO',
    priority: '1',
    assigneeId: 5,
    iterationCode: 2603,
    iterationName: '6.2 版本迭代',
    iterationStatus: 'PROCESSING',
    created: 1795686000000,
    updated: 1796236000000,
    storyPoint: '5',
    labels: [],
    customFields: [],
    relationCodes: [],
    comments: [],
  }),
]

function findIssue(project: string, code: number): Json {
  const record = ISSUES.find((item) => item.ProjectName === project && item.Issue.Code === code)
  if (!record) throw mockError('ResourceNotFound', `事项 #${code} 不存在于项目 ${project}`)
  return record
}

function issueSummary(item: Json): Json {
  const issue = item.Issue
  return {
    ParentType: issue.ParentType,
    Code: issue.Code,
    Type: issue.Type,
    Name: issue.Name,
    Description: issue.Description,
    IterationId: issue.IterationId,
    IssueStatusId: issue.IssueStatusId,
    IssueStatusName: issue.IssueStatusName,
    IssueStatusType: issue.IssueStatusType,
    Priority: issue.Priority,
    // Real `DescribeIssueList` rows carry only the scalar id here; the member
    // names come from `Assignees` below.
    AssigneeId: issue.AssigneeId ?? issue.Assignee?.Id ?? 0,
    Assignee: null,
    StartDate: issue.StartDate,
    DueDate: issue.DueDate,
    WorkingHours: issue.WorkingHours,
    CreatorId: issue.Creator?.Id ?? 0,
    StoryPoint: issue.StoryPoint,
    CreatedAt: issue.CreatedAt,
    UpdatedAt: issue.UpdatedAt,
    CompletedAt: issue.CompletedAt,
    // Real `DescribeIssueList` rows carry `IterationId` plus `Iteration.Code`,
    // but not the nested `Iteration.Id` that detail payloads also expose.
    Iteration: {
      Code: issue.Iteration.Code,
      Name: issue.Iteration.Name,
      Status: issue.Iteration.Status,
    },
    IssueTypeDetail: issue.IssueTypeDetail,
    IssueTypeId: issue.IssueTypeId,
    ParentCode: issue.Parent?.Code ?? 0,
    ParentId: issue.Parent?.Code ?? 0,
    Labels: issue.Labels,
    CustomFields: issue.CustomFields,
    Assignees: issue.Assignees,
  }
}

function relation(item: Json): Json {
  return simpleIssue(
    item.Issue.Code,
    item.Issue.Type,
    item.Issue.Name,
    item.Issue.IssueStatusId,
    item.Issue.IssueStatusName,
    item.Issue.IssueStatusType,
    item.Issue.Priority,
    item.Issue.Assignee?.Id ?? 0,
  )
}

export class MockCodingClient implements CodingApi {
  readonly mode = 'mock' as const

  async call<T>(
    action: string,
    body: Record<string, unknown> = {},
    _options: { retry?: boolean } = {},
  ): Promise<CodingEnvelope<T>> {
    return envelope(this.handle(action, body) as T, `${REQUEST_ID}-${action}`)
  }

  attachmentContent(fileId: string): string | undefined {
    return FILE_CONTENT[fileId]
  }

  imageContent(name: string): { contentType: string; data: string } | undefined {
    return MOCK_IMAGES[name]
  }

  private handle(action: string, body: Record<string, unknown>): unknown {
    switch (action) {
      case 'DescribeCodingCurrentUser':
        return this.currentUser()
      case 'DescribeUserProjects':
        return this.userProjects(body)
      case 'DescribeIterationList':
        return this.iterations(body)
      case 'DescribeIssueList':
        return this.issueList(body)
      case 'DescribeIssue':
        return this.issueDetail(body)
      case 'DescribeIssueCommentList':
        return this.issueComments(body)
      case 'DescribeProjectMembers':
        return this.projectMembers(body)
      case 'DescribeRequirementDefectRelation':
        return this.relations(body)
      case 'DescribeIssueFileUrl':
        return this.fileUrl(body)
      case 'DescribeProjectIssueStatusList':
        return this.issueStatuses(body)
      case 'CreateIssueComment':
        return this.createComment(body)
      case 'ModifyIssue':
        return this.modifyIssue(body)
      case 'CreateRequirementDefectRelation':
        return this.createRelation(body)
      default:
        throw mockError('InvalidParameter', `Mock 未实现接口 ${action}`)
    }
  }

  private currentUser(): unknown {
    return { User: USERS[1]! }
  }

  private userProjects(body: Record<string, unknown>): unknown {
    const userId = positiveInt(body.UserId, 0, 'UserId')
    if (!userId) throw mockError('MissingParameter', '缺少参数 UserId')
    const name = String(body.ProjectName ?? '').toLowerCase()
    const filtered = PROJECTS.filter(
      (project) =>
        project.Archived === false &&
        (!name || String(project.Name).toLowerCase().includes(name)),
    )
    return { ProjectList: filtered }
  }

  private iterations(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const all = ITERATIONS[project]
    if (!all) throw mockError('ResourceNotFound', `项目 ${project} 不存在`)
    const offset = nonNegativeInt(body.Offset, 0, 'Offset')
    const limit = positiveInt(body.Limit, 20, 'Limit')
    const status = asStringArray(body.Status)
    const keywords = String(body.Keywords ?? '').toLowerCase()
    const filtered = all.filter((item) => {
      if (status.length && !status.includes(item.Status)) return false
      if (keywords && !String(item.Name).toLowerCase().includes(keywords)) return false
      return true
    })
    return {
      Data: {
        TotalRow: filtered.length,
        List: filtered.slice(offset, offset + limit),
      },
    }
  }

  private issueList(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    if (!PROJECTS.some((item) => item.Name === project)) {
      throw mockError('ResourceNotFound', `项目 ${project} 不存在`)
    }
    const type = String(body.IssueType ?? 'ALL')
    const conditions = new Map<string, Record<string, unknown>>()
    for (const condition of asArray(body.Conditions)) {
      const record = asRecord(condition)
      const key = String(record.Key ?? '')
      if (key) conditions.set(key, record)
    }
    const valueOf = (key: string): string => {
      const record = conditions.get(key)
      return record?.Value === undefined ? '' : String(record.Value)
    }
    const iteration = valueOf('ITERATION')
    const status = valueOf('STATUS')
    const assigneeFilter = readAssigneeCondition(conditions.get('ASSIGNEE'))
    const priority = valueOf('PRIORITY')
    const keyword = valueOf('KEYWORD').toLowerCase()
    const issueTypes = valueOf('ISSUE_TYPE')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const statusTypes = valueOf('STATUS_TYPE')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    const filtered = ISSUES.filter((item) => {
      const issue = item.Issue
      if (item.ProjectName !== project) return false
      if (type !== 'ALL' && issue.Type !== type) return false
      if (issueTypes.length > 0 && !issueTypes.includes(String(issue.Type))) return false
      if (statusTypes.length > 0 && !statusTypes.includes(String(issue.IssueStatusType))) return false
      if (iteration && String(issue.Iteration.Code) !== iteration) return false
      if (status && !matchesMultiValue(status, issue.IssueStatusId)) return false
      if (assigneeFilter) {
        const ids = new Set<string>()
        const primary = issue.AssigneeId ?? issue.Assignee?.Id ?? 0
        if (primary) ids.add(String(primary))
        for (const member of asArray(issue.Assignees)) {
          const id = asRecord(member).Id
          if (id) ids.add(String(id))
        }
        if (assigneeFilter.unspecified) {
          if (ids.size > 0) return false
        } else if (!assigneeFilter.ids.some((id) => ids.has(id))) return false
      }
      if (priority && !matchesMultiValue(priority, issue.Priority)) return false
      if (keyword && !`${issue.Code} ${issue.Name}`.toLowerCase().includes(keyword)) return false
      return true
    })
    const sortKey = String(body.SortKey ?? 'CODE')
    const sortValue = String(body.SortValue ?? 'DESC')
    filtered.sort((left, right) => compare(left.Issue, right.Issue, sortKey) * (sortValue === 'ASC' ? 1 : -1))
    const offset = nonNegativeInt(body.Offset, 0, 'Offset')
    const limit = positiveInt(body.Limit, 20, 'Limit')
    return {
      IssueList: filtered.slice(offset, offset + limit).map(issueSummary),
    }
  }

  private issueDetail(body: Record<string, unknown>): unknown {
    const record = findIssue(String(body.ProjectName ?? ''), Number(body.IssueCode))
    return { Issue: record.Issue }
  }

  private issueComments(body: Record<string, unknown>): unknown {
    const record = findIssue(String(body.ProjectName ?? ''), Number(body.IssueCode))
    return { CommentList: record.Comments }
  }

  /**
   * Comment payloads only carry `CreatorId`, so the workbench reads member
   * names from here. Fixture comments use the same user ids as `USERS`.
   */
  private projectMembers(body: Record<string, unknown>): unknown {
    const projectId = positiveInt(body.ProjectId, 0, 'ProjectId')
    if (!PROJECTS.some((project) => Number(project.Id) === projectId)) {
      throw mockError('ResourceNotFound', `项目 ${projectId} 不存在`)
    }
    const pageNumber = positiveInt(body.PageNumber, 1, 'PageNumber')
    const pageSize = positiveInt(body.PageSize, 20, 'PageSize')
    const members = Object.values(USERS)
    const offset = (pageNumber - 1) * pageSize
    return {
      Data: {
        PageNumber: pageNumber,
        PageSize: pageSize,
        TotalCount: members.length,
        ProjectMembers: members.slice(offset, offset + pageSize),
      },
    }
  }

  private relations(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const code = Number(body.RequirementCode)
    const source = findIssue(project, code)
    const codes = source.RelationCodes as number[]
    const issues = codes.map((relationCode) => relation(findIssue(project, relationCode)))
    return { Issues: issues }
  }

  private fileUrl(body: Record<string, unknown>): unknown {
    const record = findIssue(String(body.ProjectName ?? ''), Number(body.IssueCode))
    const fileId = Number(body.FileId)
    const files = record.Files as Json[]
    const file = files.find((item) => Number(item.FileId) === fileId)
    if (!file) throw mockError('ResourceNotFound', `附件 ${fileId} 不存在`)
    return {
      Url: file.Url,
      AttachmentFileUrl: files.map((item) => item.Url),
      DescriptionImageUrl: [],
      CommentImageUrl: [],
    }
  }

  private issueStatuses(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    if (!PROJECTS.some((item) => item.Name === project)) {
      throw mockError('ResourceNotFound', `项目 ${project} 不存在`)
    }
    const issueType = String(body.IssueType ?? 'REQUIREMENT')
    return {
      ProjectIssueStatusList: ISSUE_STATUSES.map((status, index) => ({
        IssueType: issueType,
        IssueStatusId: status.id,
        IsDefault: index === 0,
        Sort: index,
        IssueStatus: {
          Id: status.id,
          Index: status.id,
          Name: status.name,
          Type: status.type,
          Description: '',
          IsSystem: true,
        },
      })),
    }
  }

  private createComment(body: Record<string, unknown>): unknown {
    const record = findIssue(String(body.ProjectName ?? ''), Number(body.IssueCode))
    const content = String(body.Content ?? '').trim()
    if (!content) throw mockError('MissingParameter', 'Content 必填')
    const parentId = Number(body.ParentId ?? 0)
    const comments = record.Comments as Json[]
    if (parentId && !comments.some((item) => Number(item.CommentId) === parentId)) {
      throw mockError('InvalidParameterValue', `父评论 ${parentId} 不存在`)
    }
    const nextId = comments.reduce((max, item) => Math.max(max, Number(item.CommentId) || 0), 0) + 1
    comments.push(comment(nextId, 1, content, Date.now(), parentId))
    record.Issue.UpdatedAt = Date.now()
    return { RequestId: `mock-comment-${nextId}` }
  }

  private modifyIssue(body: Record<string, unknown>): unknown {
    const record = findIssue(String(body.ProjectName ?? ''), Number(body.IssueCode))
    const statusId = Number(body.StatusId)
    const status = ISSUE_STATUSES.find((item) => item.id === statusId)
    if (!status) throw mockError('InvalidParameterValue', `状态 ${statusId} 不存在`)
    record.Issue.IssueStatusId = status.id
    record.Issue.IssueStatusName = status.name
    record.Issue.IssueStatusType = status.type
    record.Issue.UpdatedAt = Date.now()
    return { RequestId: `mock-modify-${record.Issue.Code}` }
  }

  private createRelation(body: Record<string, unknown>): unknown {
    const project = String(body.ProjectName ?? '')
    const requirement = findIssue(project, Number(body.RequirementCode))
    const defect = findIssue(project, Number(body.DefectCode))
    const codes = requirement.RelationCodes as number[]
    if (!codes.includes(defect.Issue.Code)) codes.push(defect.Issue.Code)
    requirement.Issue.UpdatedAt = Date.now()
    return { RequestId: `mock-relation-${requirement.Issue.Code}-${defect.Issue.Code}` }
  }
}

const ISSUE_STATUSES = [
  { id: 1, name: '未开始', type: 'TODO' },
  { id: 2, name: '处理中', type: 'PROCESSING' },
  { id: 3, name: '已完成', type: 'COMPLETED' },
  { id: 4, name: '已关闭', type: 'COMPLETED' },
] as const

export function mockAttachmentContent(fileId: string): string | undefined {
  return FILE_CONTENT[fileId]
}

function compare(left: Json, right: Json, sortKey: string): number {
  const fields: Record<string, string> = {
    UPDATED_AT: 'UpdatedAt',
    CREATED_AT: 'CreatedAt',
    PRIORITY: 'Priority',
  }
  const key = fields[sortKey] ?? 'Code'
  const a = left[key]
  const b = right[key]
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a ?? '').localeCompare(String(b ?? ''))
}

function positiveInt(value: unknown, fallback: number, field: string): number {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
    throw mockError('InvalidParameterValue', `${field} 必须是正整数`)
  }
  return parsed
}

function nonNegativeInt(value: unknown, fallback: number, field: string): number {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
    throw mockError('InvalidParameterValue', `${field} 必须是非负整数`)
  }
  return parsed
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item))
}

/** CODING multi-select conditions are comma-separated; `UNSPECIFIC` means id 0. */
function matchesMultiValue(condition: string, value: unknown): boolean {
  const wanted = condition
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (wanted.length === 0) return true
  const actual = String(value ?? '')
  return wanted.some((item) =>
    item === 'UNSPECIFIC' ? actual === '0' || actual === '' : item === actual,
  )
}

/**
 * Mirror the documented `ASSIGNEE` contract: `Value` is a comma-separated list
 * of user ids and `ConstValue` is only `UNSPECIFIC`. The mock used to stringify
 * anything, which hid malformed filters (names, arrays, empty values) that the
 * real gateway answers by ignoring the condition.
 */
function readAssigneeCondition(
  condition: Record<string, unknown> | undefined,
): { ids: string[]; unspecified: boolean } | undefined {
  if (!condition) return undefined
  const { ConstValue, Value } = condition
  if (ConstValue !== undefined && ConstValue !== null && ConstValue !== '') {
    if (ConstValue !== 'UNSPECIFIC') {
      throw mockError('InvalidParameter', 'ASSIGNEE 的 ConstValue 只支持 UNSPECIFIC')
    }
    if (Value !== undefined && Value !== null) {
      throw mockError('InvalidParameter', 'ASSIGNEE 的 Value 与 ConstValue 不能同时使用')
    }
    return { ids: [], unspecified: true }
  }
  if (Value === undefined || Value === null) return undefined
  if (typeof Value !== 'string') {
    throw mockError('InvalidParameter', 'ASSIGNEE 的 Value 必须是逗号分隔的用户 ID 字符串')
  }
  const ids = Value.split(',').map((item) => item.trim()).filter(Boolean)
  if (ids.length === 0) {
    throw mockError('InvalidParameter', 'ASSIGNEE 的 Value 不能为空；未指派请使用 UNSPECIFIC')
  }
  for (const id of ids) {
    if (!/^[1-9]\d*$/.test(id)) {
      throw mockError('InvalidParameter', `ASSIGNEE 的值必须是用户 ID，收到 ${id}`)
    }
  }
  return { ids, unspecified: false }
}
