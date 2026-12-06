import type { CodingMode, Config } from './config.js'
import { resolveGateway } from './config.js'
import type { CodingApi } from './coding/api.js'
import { CodingClient } from './coding/client.js'
import { MockCodingClient } from './coding/mock.js'
import { TtlCache, type CacheResult } from './coding/cache.js'
import { CodingError } from './coding/errors.js'
import {
  normalizeAttachmentUrlFrom,
  normalizeComments,
  normalizeIssueDetail,
  normalizeIterations,
  normalizeIssues,
  normalizeProjects,
  normalizeRelations,
} from './coding/normalize.js'
import type {
  Comment,
  IssueDetail,
  IssueQuery,
  IssueRelation,
  IssueSummary,
  IterationSummary,
  ProjectSummary,
} from './domain.js'
import { FileKV } from './kv.js'
import type { Logger } from './logging.js'
import { resolveRoot, shortHash } from './paths.js'
import type { Context } from './types.js'

export class CodingService {
  readonly client: CodingApi
  readonly mode: CodingMode
  private readonly mock?: MockCodingClient
  private readonly cache: TtlCache
  private readonly kv: FileKV

  constructor(private readonly ctx: Context, private readonly config: Config, private readonly logger: Logger) {
    this.mode = config.coding.mode
    if (this.mode === 'mock') {
      this.mock = new MockCodingClient()
      this.client = this.mock
    } else {
      this.client = new CodingClient({
        gateway: resolveGateway(config),
        authMode: config.coding.authMode,
        timeoutMs: config.coding.timeoutMs,
        resolveToken: () => this.resolveToken(),
      })
    }
    this.kv = new FileKV(`${resolveRoot(config.workspace.root)}/.devstudio/cache`)
    this.cache = new TtlCache(this.kv)
  }

  async authState(): Promise<{ configured: boolean }> {
    if (this.mode === 'mock') return { configured: true }
    try {
      const credentials = this.credentials()
      if (!credentials) return { configured: Boolean(await this.resolveToken()) }
      const info = (await credentials.describe(this.config.coding.tokenRef as never)) as {
        configured?: boolean
      }
      return { configured: Boolean(info?.configured) }
    } catch {
      return { configured: Boolean(await this.resolveToken()) }
    }
  }

  async listProjects(team: string, force = false): Promise<CacheResult<ProjectSummary[]>> {
    return this.cache.get(
      `devstudio.cache.projects:${this.mode}:${team}`,
      this.config.cache.projectsTtlMs,
      () => this.fetchProjects(),
      force,
    )
  }

  async listIterations(project: string, force = false): Promise<CacheResult<IterationSummary[]>> {
    return this.cache.get(
      `devstudio.cache.iterations:${this.mode}:${project}`,
      this.config.cache.iterationsTtlMs,
      () => this.fetchIterations(project),
      force,
    )
  }

  async listIssues(project: string, query: IssueQuery, force = false): Promise<CacheResult<IssueSummary[]>> {
    const key = `devstudio.cache.issues:${this.mode}:${project}:${query.iteration ?? ''}:${shortHash(JSON.stringify(query))}`
    return this.cache.get(
      key,
      this.config.cache.issuesTtlMs,
      () => this.fetchIssues(project, query),
      force,
    )
  }

  async getIssue(project: string, code: number, force = false): Promise<CacheResult<IssueDetail>> {
    return this.cache.get(
      `devstudio.cache.issue:${this.mode}:${project}:${code}`,
      this.config.cache.detailTtlMs,
      async () => normalizeIssueDetail(await this.client.call('DescribeIssue', {
        ProjectName: project,
        IssueCode: code,
        ShowImageOutUrl: true,
      })),
      force,
    )
  }

  async getComments(project: string, code: number, force = false): Promise<CacheResult<Comment[]>> {
    return this.cache.get(
      `devstudio.cache.comments:${this.mode}:${project}:${code}`,
      this.config.cache.detailTtlMs,
      async () => normalizeComments(await this.client.call('DescribeIssueCommentList', {
        ProjectName: project,
        IssueCode: code,
        ShowFileId: true,
      })),
      force,
    )
  }

  async getRelations(project: string, code: number, force = false): Promise<CacheResult<IssueRelation[]>> {
    return this.cache.get(
      `devstudio.cache.relations:${this.mode}:${project}:${code}`,
      this.config.cache.relationsTtlMs,
      async () => normalizeRelations(await this.client.call('DescribeRequirementDefectRelation', {
        ProjectName: project,
        RequirementCode: code,
      })),
      force,
    )
  }

  async getAttachmentUrl(project: string, code: number, fileId: string): Promise<string> {
    const payload = await this.client.call('DescribeIssueFileUrl', {
      ProjectName: project,
      IssueCode: code,
      FileId: Number.isFinite(Number(fileId)) ? Number(fileId) : fileId,
    })
    const url = normalizeAttachmentUrlFrom(payload, fileId)
    if (!url) throw new CodingError('NOT_FOUND', '附件地址不存在')
    return url
  }

  get kvStore(): FileKV {
    return this.kv
  }

  /** Mock-only attachment preview; returns undefined in real mode. */
  attachmentPreview(fileId: string): string | undefined {
    return this.mock?.attachmentContent(fileId)
  }

  dispose(): void {
    this.cache.clear()
  }

  private credentials() {
    return this.ctx.get<{
      resolve(ref: unknown): Promise<{ value?: string } | string | undefined>
      describe(ref: unknown): Promise<unknown>
    }>('credentials')
  }

  private async resolveToken(): Promise<string | undefined> {
    const credentials = this.credentials()
    if (!credentials) return undefined
    const resolved = (await credentials.resolve(this.config.coding.tokenRef as never)) as
      | { value?: string }
      | string
      | undefined
    if (typeof resolved === 'string') return resolved || undefined
    return resolved?.value || undefined
  }

  private async fetchProjects(): Promise<ProjectSummary[]> {
    const collected: ProjectSummary[] = []
    for (let page = 1; page <= this.config.coding.maxPages; page += 1) {
      const payload = await this.client.call('DescribeCodingProjects', {
        PageNumber: page,
        PageSize: this.config.coding.pageSize,
      })
      const items = normalizeProjects(payload)
      collected.push(...items)
      if (items.length < this.config.coding.pageSize) break
    }
    return dedupeBy(collected, (item) => item.name)
  }

  private async fetchIterations(project: string): Promise<IterationSummary[]> {
    const collected: IterationSummary[] = []
    for (let page = 0; page < this.config.coding.maxPages; page += 1) {
      const payload = await this.client.call('DescribeIterationList', {
        ProjectName: project,
        Offset: page * this.config.coding.pageSize,
        Limit: this.config.coding.pageSize,
      })
      const items = normalizeIterations(payload)
      collected.push(...items)
      if (items.length < this.config.coding.pageSize) break
    }
    return dedupeBy(collected, (item) => item.code)
  }

  private async fetchIssues(project: string, query: IssueQuery): Promise<IssueSummary[]> {
    const collected: IssueSummary[] = []
    const limit = Math.min(query.limit ?? this.config.coding.pageSize, this.config.coding.pageSize * this.config.coding.maxPages)
    const conditions = buildConditions(query)

    for (let page = 1; page <= this.config.coding.maxPages && collected.length < limit; page += 1) {
      const payload = await this.client.call('DescribeIssueListWithPage', {
        ProjectName: project,
        IssueType: query.type ?? 'ALL',
        Conditions: conditions,
        SortKey: 'UPDATED_AT',
        SortValue: 'DESC',
        PageNumber: page,
        PageSize: this.config.coding.pageSize,
        ExcludeSubTask: false,
        ShowSubIssues: true,
      })
      const items = normalizeIssues(payload)
      collected.push(...items)
      if (items.length < this.config.coding.pageSize) break
    }
    return dedupeBy(collected, (item) => String(item.code)).slice(0, limit)
  }
}

export function buildConditions(query: IssueQuery): Array<{ Key: string; Value: string }> {
  const conditions: Array<{ Key: string; Value: string }> = []
  if (query.iteration) conditions.push({ Key: 'ITERATION', Value: String(query.iteration) })
  if (query.status) conditions.push({ Key: 'STATUS', Value: query.status })
  if (query.keyword) conditions.push({ Key: 'KEYWORD', Value: query.keyword })
  return conditions
}

function dedupeBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  const output: T[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (seen.has(key)) continue
    seen.add(key)
    output.push(item)
  }
  return output
}
