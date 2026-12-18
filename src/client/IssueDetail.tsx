import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Comment, IssueDetail as IssueDetailModel, IssueRelation } from '../domain.js'
import { api } from './api.js'
import { ChatIcon, CheckIcon, FileIcon, InboxIcon } from './Icons.js'
import { Markdown } from './Markdown.js'
import { commentTime, priorityBadge, statusTone, typeLabel } from './presentation.js'
import { MAX_TRAIL, type ApiErrorView, type TrailNode } from './store.js'

const RELATION_PAGE = 6
const GROUP_THRESHOLD = 20
const TYPE_ORDER = ['DEFECT', 'REQUIREMENT', 'MISSION', 'EPIC', 'SUB_TASK']

export function IssueDetail(props: {
  project?: string
  detail?: IssueDetailModel
  comments: Comment[]
  relations: IssueRelation[]
  relationsLoading?: boolean
  relationsError?: ApiErrorView
  relationsUnsupported?: boolean
  trail: TrailNode[]
  trailIndex: number
  loading?: boolean
  error?: ApiErrorView
  onOpenConversation: () => void
  onOpenRelation: (relation: IssueRelation) => void
  onRetryRelations: () => void
  onBack: () => void
  onGoToTrail: (index: number) => void
  opening: boolean
  openError?: ApiErrorView
}) {
  const [expanded, setExpanded] = useState(false)
  const [commentLimit, setCommentLimit] = useState(20)
  const [attachmentError, setAttachmentError] = useState<string | undefined>()
  const [relationQuery, setRelationQuery] = useState('')
  const [relationLimit, setRelationLimit] = useState(RELATION_PAGE)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const titleRef = useRef<HTMLHeadingElement | null>(null)
  const detailCode = props.detail?.code

  // Every visited issue starts with its own surface state; the path itself is
  // kept by the store.
  useEffect(() => {
    setExpanded(false)
    setCommentLimit(20)
    setRelationQuery('')
    setRelationLimit(RELATION_PAGE)
    setOpenGroups({})
    scrollRef.current?.scrollTo({ top: 0 })
    if (detailCode !== undefined) titleRef.current?.focus()
  }, [detailCode])

  const nav = props.trail.length > 0 ? (
    <TrailNav
      trail={props.trail}
      trailIndex={props.trailIndex}
      onBack={props.onBack}
      onGoToTrail={props.onGoToTrail}
    />
  ) : null

  if (props.error) {
    return (
      <>
        {nav}
        <div className="ds-detail-empty">
          <div className="ds-empty-icon">
            <InboxIcon />
          </div>
          <strong>{props.error.kind === 'not_found' ? '事项不存在或已被删除' : '详情加载失败'}</strong>
          <p>{props.error.message}</p>
        </div>
      </>
    )
  }
  if (!props.detail) {
    return (
      <>
        {nav}
        <div className="ds-detail-empty">
          <div className="ds-empty-icon">
            <InboxIcon />
          </div>
          <strong>{props.loading ? '加载中…' : '选择一个事项'}</strong>
          <p>从左侧列表选择事项后，这里显示只读详情；打开对话由右上角入口进入。</p>
        </div>
      </>
    )
  }

  const detail = props.detail
  const priority = priorityBadge(detail.priorityCode, detail.priority)
  const iteration = detail.iterationName ?? detail.iterationCode ?? '-'
  const metaLine = [
    detail.priority ? `优先级 ${detail.priority}` : undefined,
    detail.assigneeName ?? '未指派',
  ]
    .filter(Boolean)
    .join(' · ')
  const atLimit = props.trail.length >= MAX_TRAIL
  const total = props.relations.length
  const query = relationQuery.trim().toLowerCase()
  const filtered = query
    ? props.relations.filter(
        (relation) =>
          String(relation.code).includes(query) || relation.title.toLowerCase().includes(query),
      )
    : props.relations
  const grouped = total > GROUP_THRESHOLD

  const openAttachment = async (fileId: string) => {
    setAttachmentError(undefined)
    try {
      const result = await api.attachmentUrl(props.project ?? '', detail.code, fileId)
      window.open(result.data.url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      setAttachmentError(String((error as Error)?.message ?? error))
    }
  }

  const renderRelation = (relation: IssueRelation) => {
    const self = relation.code === detail.code
    const blocked = self || atLimit
    return (
      <button
        key={`${relation.code}-${relation.type}`}
        type="button"
        className={`ds-relation-row${blocked ? ' is-blocked' : ''}`}
        disabled={blocked}
        title={self ? '当前事项' : atLimit ? '已到最深一层' : `打开 #${relation.code}`}
        onClick={() => props.onOpenRelation(relation)}
      >
        <span className="ds-r-code">#{relation.code}</span>
        <span className={`ds-type-label ${relation.type.toLowerCase()}`}>
          {typeLabel(relation.type)}
        </span>
        <span className={`ds-pill ${statusTone(undefined, relation.statusName)}`}>
          <span className="ds-dot" />
          {relation.statusName ?? '-'}
        </span>
        <span className="ds-r-title">{relation.title}</span>
        <span className="ds-r-action">
          {self ? '当前事项' : atLimit ? '已到最深一层' : '打开 →'}
        </span>
      </button>
    )
  }

  const groups = groupRelations(filtered)
  const toggleGroup = (type: string) => {
    setOpenGroups((value) => ({ ...value, [type]: !value[type] }))
  }

  return (
    <>
      {nav}
      <div className="ds-detail-head">
        <div className="ds-detail-kicker">
          <span className="ds-code">#{detail.code}</span>
          <span>·</span>
          <span>{typeLabel(detail.type)}</span>
          <span>·</span>
          <span>迭代 {iteration}</span>
        </div>
        <div className="ds-detail-title-row">
          <h2 className="ds-detail-title" ref={titleRef} tabIndex={-1}>
            {detail.title}
          </h2>
          {detail.codingUrl ? (
            // Same handoff as Markdown external links: target=_blank lets the
            // desktop host open the address in the system browser.
            <a
              className="ds-ghost-btn ds-coding-link"
              href={detail.codingUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              在 CODING 中打开 <span aria-hidden="true">↗</span>
            </a>
          ) : null}
          <button
            type="button"
            className="ds-primary-btn"
            disabled={props.opening}
            onClick={props.onOpenConversation}
          >
            <ChatIcon />
            {props.opening ? '打开中…' : '打开对话'}
          </button>
        </div>
        <div className="ds-detail-badges">
          <span className={`ds-pill ${statusTone(detail.statusType, detail.statusName)}`}>
            <span className="ds-dot" />
            {detail.statusName || '未知状态'}
          </span>
          <span className={`ds-type-label ${detail.type.toLowerCase()}`}>{typeLabel(detail.type)}</span>
          <span className="ds-detail-meta-line">{metaLine}</span>
        </div>
        {props.openError ? <div className="ds-error">{props.openError.message}</div> : null}
      </div>

      <div className="ds-detail-scroll" ref={scrollRef}>
        <div className="ds-meta-grid">
          <Meta label="类型" value={typeLabel(detail.type)} />
          <Meta label="状态" value={detail.statusName ?? '-'} />
          <Meta
            label="优先级"
            value={
              priority ? (
                <span className={`ds-pill ds-priority ${priority.tone}`}>{priority.label}</span>
              ) : (
                '-'
              )
            }
          />
          <Meta label="负责人" value={detail.assigneeName ?? '未指派'} />
          <Meta label="创建人" value={creatorLabel(detail)} />
          <Meta label="迭代" value={iteration} />
        </div>

        <section className="ds-section">
          <div className="ds-section-head">
            <h3>描述</h3>
            <span className="ds-spacer" />
            {detail.description && detail.description.length > 120 ? (
              <button type="button" className="ds-text-link" onClick={() => setExpanded((value) => !value)}>
                {expanded ? '收起' : '展开'}
              </button>
            ) : null}
          </div>
          <div className={`ds-description${expanded ? ' is-expanded' : ''}`}>
            {detail.description ? <Markdown text={detail.description} /> : '（无描述）'}
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h3>附件</h3>
            <span className="ds-section-count">{detail.attachments.length}</span>
          </div>
          {attachmentError ? <div className="ds-error">{attachmentError}</div> : null}
          {detail.attachments.length === 0 ? (
            <div className="ds-placeholder">无附件</div>
          ) : (
            detail.attachments.map((file) => (
              <button
                key={file.fileId}
                type="button"
                className="ds-attachment-row"
                onClick={() => void openAttachment(file.fileId)}
              >
                <span className="ds-file-icon">
                  <FileIcon />
                </span>
                <span className="ds-attachment-name">{file.name}</span>
                <span className="ds-attachment-size">{formatSize(file.size)}</span>
              </button>
            ))
          )}
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h3>评论</h3>
            <span className="ds-section-count">{props.comments.length}</span>
          </div>
          {props.comments.length === 0 ? (
            <div className="ds-placeholder">无评论</div>
          ) : (
            props.comments.slice(0, commentLimit).map((comment) => {
              const author = comment.author ?? (comment.creatorId ? `用户 #${comment.creatorId}` : '匿名')
              return (
                <div key={comment.id} className="ds-comment">
                  <span className="ds-avatar">{author.slice(0, 1)}</span>
                  <div className="ds-comment-main">
                    <div className="ds-c-meta">
                      <strong>{author}</strong>
                      <span>{commentTime(comment.createdAt)}</span>
                    </div>
                    <div className="ds-c-body">
                      <Markdown text={comment.content} />
                    </div>
                  </div>
                </div>
              )
            })
          )}
          {props.comments.length > commentLimit ? (
            <button type="button" className="ds-text-link" onClick={() => setCommentLimit((value) => value + 20)}>
              显示更多
            </button>
          ) : null}
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h3>关联事项</h3>
            <span className="ds-section-count">
              {props.relationsLoading
                ? '…'
                : props.relationsError || props.relationsUnsupported
                  ? '—'
                  : total}
            </span>
          </div>

          {props.relationsLoading ? (
            <div className="ds-rel-state">关联事项加载中…</div>
          ) : props.relationsError ? (
            <div className="ds-rel-error">
              <strong>{relationErrorTitle(props.relationsError.kind)}</strong>
              <p>{props.relationsError.message}</p>
              <button type="button" className="ds-rel-retry" onClick={props.onRetryRelations}>
                重试
              </button>
            </div>
          ) : props.relationsUnsupported ? (
            <div className="ds-rel-empty is-info">
              <span className="ds-rel-tag">说明</span>
              <strong>
                {detail.type === 'DEFECT' ? '缺陷侧关联暂不支持' : '该事项类型暂不支持关联事项'}
              </strong>
              <p>
                {detail.type === 'DEFECT'
                  ? 'CODING 只提供需求侧的关联查询；缺陷所属需求暂无法在这里读取，因此不再请求接口。'
                  : 'CODING 的关联接口以需求编号为查询条件，当前事项类型没有可读取的关联来源。'}
              </p>
            </div>
          ) : total === 0 ? (
            <div className="ds-rel-empty">
              <strong>暂无关联事项</strong>
              <p>该事项还没有建立关联。在 CODING 中建立关联后，这里会显示可点击的事项。</p>
            </div>
          ) : (
            <>
              {atLimit ? <div className="ds-rel-hint">已到最深一层，返回后可继续查看</div> : null}
              {grouped ? (
                <div className="ds-rel-tools">
                  <label className="ds-rel-search">
                    <span aria-hidden="true">⌕</span>
                    <input
                      type="search"
                      value={relationQuery}
                      placeholder="搜索编号或标题…"
                      aria-label="搜索关联事项"
                      onChange={(event) => setRelationQuery(event.target.value)}
                    />
                    {relationQuery ? (
                      <button
                        type="button"
                        className="ds-rel-search-clear"
                        aria-label="清除关联搜索"
                        onClick={() => setRelationQuery('')}
                      >
                        ×
                      </button>
                    ) : null}
                  </label>
                </div>
              ) : null}

              {filtered.length === 0 ? (
                <div className="ds-rel-empty">
                  <strong>没有匹配的关联事项</strong>
                  <button type="button" className="ds-text-link" onClick={() => setRelationQuery('')}>
                    清除搜索
                  </button>
                </div>
              ) : grouped ? (
                groups.map((group) => {
                  const open = query !== '' || Boolean(openGroups[group.type])
                  return (
                    <div key={group.type} className="ds-rel-group">
                      <button
                        type="button"
                        className="ds-rel-group-head"
                        aria-expanded={open}
                        onClick={() => toggleGroup(group.type)}
                      >
                        <span className="ds-rel-caret" aria-hidden="true">
                          {open ? '▾' : '▸'}
                        </span>
                        <span>{typeLabel(group.type)}</span>
                        <span className="ds-rel-group-count">{group.items.length}</span>
                      </button>
                      {open ? (
                        <div className="ds-rel-list">{group.items.map(renderRelation)}</div>
                      ) : null}
                    </div>
                  )
                })
              ) : (
                <>
                  <div className="ds-rel-list">{filtered.slice(0, relationLimit).map(renderRelation)}</div>
                  {filtered.length > relationLimit ? (
                    <button
                      type="button"
                      className="ds-rel-more"
                      onClick={() => setRelationLimit((value) => value + 20)}
                    >
                      展开剩余 {filtered.length - relationLimit} 条 ▾
                    </button>
                  ) : null}
                </>
              )}
            </>
          )}
        </section>

        <div className="ds-inline-note">
          <span className="ds-check">
            <CheckIcon />
          </span>
          事项详情只读；唯一入口是右上角「打开对话」。
        </div>
      </div>
    </>
  )
}

/** Breadcrumb + back affordance for the in-panel path stack. */
function TrailNav(props: {
  trail: TrailNode[]
  trailIndex: number
  onBack: () => void
  onGoToTrail: (index: number) => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const indexes = visibleTrailIndexes(props.trail.length, props.trailIndex)
  const nodes: ReactNode[] = []

  for (let position = 0; position < indexes.length; position += 1) {
    const index = indexes[position]!
    const previous = indexes[position - 1]
    if (previous !== undefined && index - previous > 1) {
      const hidden = index - previous - 1
      nodes.push(
        <button
          key={`gap-${index}`}
          type="button"
          className="ds-crumb-gap"
          aria-label={`展开中间 ${hidden} 层`}
          onClick={() => setListOpen((value) => !value)}
        >
          … {hidden} 层
        </button>,
      )
    } else if (position > 0) {
      nodes.push(
        <span key={`sep-${index}`} className="ds-crumb-arrow" aria-hidden="true">
          ›
        </span>,
      )
    }
    const node = props.trail[index]!
    const active = index === props.trailIndex
    nodes.push(
      <button
        key={`node-${index}-${node.code}`}
        type="button"
        className={`ds-crumb-node${active ? ' is-active' : ''}`}
        title={node.title ?? `#${node.code}`}
        aria-current={active ? 'page' : undefined}
        disabled={active}
        onClick={() => props.onGoToTrail(index)}
      >
        <span className="ds-crumb-code">#{node.code}</span>
        {typeLabel(node.type)}
      </button>,
    )
  }

  return (
    <div className="ds-path-nav">
      <button
        type="button"
        className="ds-back-btn"
        disabled={props.trailIndex <= 0}
        aria-label="返回上一层"
        onClick={props.onBack}
      >
        ← 返回
      </button>
      <div className="ds-path-crumbs">{nodes}</div>
      <span className="ds-trail-depth">
        {props.trailIndex + 1} / {MAX_TRAIL}
      </span>
      {listOpen ? (
        <div className="ds-trail-pop" role="menu" aria-label="浏览路径">
          {props.trail.map((node, index) => (
            <button
              key={`${index}-${node.code}`}
              type="button"
              role="menuitem"
              className={index === props.trailIndex ? 'is-active' : undefined}
              onClick={() => {
                setListOpen(false)
                props.onGoToTrail(index)
              }}
            >
              <span className="ds-crumb-code">#{node.code}</span>
              <span>{typeLabel(node.type)}</span>
              <span className="ds-trail-pop-title">{node.title ?? ''}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Keep the first node and the two most recent ones; the current node is always visible. */
function visibleTrailIndexes(length: number, index: number): number[] {
  if (length <= 4) return Array.from({ length }, (_, position) => position)
  const keep = new Set([0, length - 2, length - 1, index])
  return [...keep].sort((left, right) => left - right)
}

/** Distinguish permission/network/upstream failures from "not supported". */
function relationErrorTitle(kind: ApiErrorView['kind']): string {
  switch (kind) {
    case 'permission':
      return '无权限查看关联事项'
    case 'network':
      return '网络异常，关联事项加载失败'
    case 'not_found':
      return '关联事项不存在或无权访问'
    case 'rate_limit':
      return '关联请求过于频繁'
    default:
      return '关联接口返回异常'
  }
}

function groupRelations(relations: IssueRelation[]): Array<{ type: string; items: IssueRelation[] }> {
  const map = new Map<string, IssueRelation[]>()
  for (const relation of relations) {
    const list = map.get(relation.type)
    if (list) list.push(relation)
    else map.set(relation.type, [relation])
  }
  return [...map.entries()]
    .sort((left, right) => typeRank(left[0]) - typeRank(right[0]))
    .map(([type, items]) => ({ type, items }))
}

function typeRank(type: string): number {
  const index = TYPE_ORDER.indexOf(type)
  return index === -1 ? TYPE_ORDER.length : index
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="ds-meta-item">
      <span className="ds-label">{label}</span>
      <span className="ds-value">{value}</span>
    </div>
  )
}

/** Mirrors the comment fallback: a name, or the id when CODING gave us only that. */
function creatorLabel(detail: IssueDetailModel): string {
  if (detail.creatorName) return detail.creatorName
  return detail.creatorId ? `用户 #${detail.creatorId}` : '-'
}

function formatSize(size?: number): string {
  if (!size) return ''
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  if (size >= 1024) return `${(size / 1024).toFixed(size >= 10 * 1024 ? 0 : 1)} KB`
  return `${size} B`
}
