import { useState, type ReactNode } from 'react'
import type { Comment, IssueDetail as IssueDetailModel, IssueRelation } from '../domain.js'
import { api } from './api.js'
import { ChatIcon, CheckIcon, FileIcon, InboxIcon } from './Icons.js'
import { commentTime, statusTone, typeLabel } from './presentation.js'
import type { ApiErrorView } from './store.js'

export function IssueDetail(props: {
  project?: string
  detail?: IssueDetailModel
  comments: Comment[]
  relations: IssueRelation[]
  loading?: boolean
  error?: ApiErrorView
  onOpenConversation: () => void
  opening: boolean
  openError?: ApiErrorView
}) {
  const [expanded, setExpanded] = useState(false)
  const [commentLimit, setCommentLimit] = useState(20)
  const [attachmentError, setAttachmentError] = useState<string | undefined>()

  if (props.error) {
    return (
      <div className="ds-detail-empty">
        <div className="ds-empty-icon">
          <InboxIcon />
        </div>
        <strong>详情加载失败</strong>
        <p>{props.error.message}</p>
      </div>
    )
  }
  if (!props.detail) {
    return (
      <div className="ds-detail-empty">
        <div className="ds-empty-icon">
          <InboxIcon />
        </div>
        <strong>{props.loading ? '加载中…' : '选择一个事项'}</strong>
        <p>从左侧列表选择事项后，这里显示只读详情；打开对话由右上角入口进入。</p>
      </div>
    )
  }

  const detail = props.detail
  const iteration = detail.iterationName ?? detail.iterationCode ?? '-'
  const metaLine = [
    detail.priority ? `优先级 ${detail.priority}` : undefined,
    detail.assigneeName ?? '未指派',
  ]
    .filter(Boolean)
    .join(' · ')

  const openAttachment = async (fileId: string) => {
    setAttachmentError(undefined)
    try {
      const result = await api.attachmentUrl(props.project ?? '', detail.code, fileId)
      window.open(result.data.url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      setAttachmentError(String((error as Error)?.message ?? error))
    }
  }

  return (
    <>
      <div className="ds-detail-head">
        <div className="ds-detail-kicker">
          <span className="ds-code">#{detail.code}</span>
          <span>·</span>
          <span>{typeLabel(detail.type)}</span>
          <span>·</span>
          <span>迭代 {iteration}</span>
        </div>
        <div className="ds-detail-title-row">
          <h2 className="ds-detail-title">{detail.title}</h2>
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

      <div className="ds-detail-scroll">
        <div className="ds-meta-grid">
          <Meta label="类型" value={typeLabel(detail.type)} />
          <Meta label="状态" value={detail.statusName ?? '-'} />
          <Meta label="优先级" value={detail.priority ?? '-'} />
          <Meta label="负责人" value={detail.assigneeName ?? '未指派'} />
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
            {detail.description ? <Description text={detail.description} /> : '（无描述）'}
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h3>附件</h3>
            <span className="ds-section-count">{detail.attachments.length}</span>
          </div>
          {attachmentError ? <div className="ds-error">{attachmentError}</div> : null}
          {detail.attachments.length === 0 ? (
            <div style={{ color: 'var(--ds-faint)', fontSize: 11 }}>无附件</div>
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
            <div style={{ color: 'var(--ds-faint)', fontSize: 11 }}>无评论</div>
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
                    <div className="ds-c-body">{comment.content}</div>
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
            <h3>关联</h3>
            <span className="ds-section-count">{props.relations.length}</span>
          </div>
          {props.relations.length === 0 ? (
            <div style={{ color: 'var(--ds-faint)', fontSize: 11 }}>无关联事项</div>
          ) : (
            props.relations.map((relation) => (
              <div key={`${relation.code}-${relation.type}`} className="ds-relation-row">
                <span className="ds-r-code">#{relation.code}</span>
                <span className={`ds-pill ${statusTone(undefined, relation.statusName)}`}>
                  <span className="ds-dot" />
                  {relation.statusName ?? '-'}
                </span>
                <span className="ds-r-title">{relation.title}</span>
              </div>
            ))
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

/** Small, dependency-free renderer for the Markdown-style descriptions CODING returns. */
function Description({ text }: { text: string }) {
  const nodes: ReactNode[] = []
  let list: string[] = []
  const flushList = () => {
    if (list.length === 0) return
    nodes.push(
      <ul key={`list-${nodes.length}`} className="ds-rich-list">
        {list.map((item, index) => (
          <li key={index}>{inline(item)}</li>
        ))}
      </ul>,
    )
    list = []
  }

  text.split('\n').forEach((rawLine, index) => {
    const line = rawLine.trimEnd()
    if (!line.trim()) {
      flushList()
      return
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      flushList()
      nodes.push(
        <h4 key={`h-${index}`} className="ds-rich-heading">
          {inline(heading[1] ?? '')}
        </h4>,
      )
      return
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      list.push(bullet[1] ?? '')
      return
    }
    flushList()
    const ordered = /^\d+\.\s+(.*)$/.exec(line)
    nodes.push(
      <p key={`p-${index}`} className="ds-rich-p">
        {inline(ordered ? `${index + 1}. ${ordered[1] ?? ''}` : line)}
      </p>,
    )
  })
  flushList()

  return <div className="ds-rich">{nodes}</div>
}

function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter(Boolean)
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
      if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
      return part
    })
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="ds-meta-item">
      <span className="ds-label">{label}</span>
      <span className="ds-value">{value}</span>
    </div>
  )
}

function formatSize(size?: number): string {
  if (!size) return ''
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  if (size >= 1024) return `${(size / 1024).toFixed(size >= 10 * 1024 ? 0 : 1)} KB`
  return `${size} B`
}
