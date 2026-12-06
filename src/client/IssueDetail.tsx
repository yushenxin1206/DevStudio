import { useState } from 'react'
import type { Comment, IssueDetail as IssueDetailModel, IssueRelation } from '../domain.js'
import { api } from './api.js'
import { styles } from './styles.js'
import type { ApiErrorView } from './store.js'

export function IssueDetail(props: {
  project?: string
  detail?: IssueDetailModel
  comments: Comment[]
  relations: IssueRelation[]
  loading?: boolean
  error?: ApiErrorView
  onAnalyze: () => void
  analyzing: boolean
  runSessionId?: string
  onOpenSession: (sessionId: string) => void
  analyzeError?: ApiErrorView
  mockMode?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [commentLimit, setCommentLimit] = useState(20)
  const [attachmentError, setAttachmentError] = useState<string | undefined>()

  if (props.error) {
    return <div style={styles.error}>{props.error.message}</div>
  }
  if (!props.detail) {
    return <div style={styles.empty}>{props.loading ? '加载中…' : '请选择事项'}</div>
  }

  const detail = props.detail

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
    <div style={styles.detailBody}>
      <h2 style={styles.detailTitle}>
        #{detail.code} {detail.title}
      </h2>

      <div style={styles.metaGrid}>
        <Meta label="类型" value={detail.type} />
        <Meta label="状态" value={detail.statusName ?? '-'} />
        <Meta label="优先级" value={detail.priority ?? '-'} />
        <Meta label="负责人" value={detail.assigneeName ?? '-'} />
        <Meta label="迭代" value={detail.iterationName ?? detail.iterationCode ?? '-'} />
      </div>

      <div style={styles.sectionTitle}>描述</div>
      <div style={{ ...styles.description, maxHeight: expanded ? undefined : 168 }}>{detail.description || '（无描述）'}</div>
      {detail.description && detail.description.length > 240 ? (
        <button type="button" style={styles.link} onClick={() => setExpanded((value) => !value)}>
          {expanded ? '收起' : '展开'}
        </button>
      ) : null}

      <div style={styles.sectionTitle}>附件（{detail.attachments.length}）</div>
      {attachmentError ? <div style={styles.error}>{attachmentError}</div> : null}
      {detail.attachments.length === 0 ? (
        <div style={styles.empty}>无附件</div>
      ) : (
        detail.attachments.map((file) => (
          <div key={file.fileId}>
            <button type="button" style={styles.link} onClick={() => void openAttachment(file.fileId)}>
              {file.name}
            </button>
            <span style={styles.hint}>{file.size ? ` · ${Math.round(file.size / 1024)} KB` : ''}</span>
          </div>
        ))
      )}

      <div style={styles.sectionTitle}>评论（{props.comments.length}）</div>
      {props.comments.length === 0 ? (
        <div style={styles.empty}>无评论</div>
      ) : (
        props.comments.slice(0, commentLimit).map((comment) => (
          <div key={comment.id} style={styles.comment}>
            <div style={styles.commentMeta}>
              {comment.author ?? '匿名'} · {comment.createdAt ? new Date(comment.createdAt).toLocaleString() : '-'}
            </div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{comment.content}</div>
          </div>
        ))
      )}
      {props.comments.length > commentLimit ? (
        <button type="button" style={styles.link} onClick={() => setCommentLimit((value) => value + 20)}>
          显示更多
        </button>
      ) : null}

      <div style={styles.sectionTitle}>关联（{props.relations.length}）</div>
      {props.relations.length === 0 ? (
        <div style={styles.empty}>无关联事项</div>
      ) : (
        props.relations.map((relation) => (
          <div key={`${relation.code}-${relation.type}`} style={styles.comment}>
            <div style={styles.commentMeta}>
              #{relation.code} [{relation.type}] {relation.statusName ?? '-'}
            </div>
            <div>{relation.title}</div>
          </div>
        ))
      )}

      {props.analyzeError ? <div style={styles.error}>{props.analyzeError.message}</div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 16, alignItems: 'center' }}>
        {props.runSessionId ? (
          <button type="button" style={styles.button} onClick={() => props.onOpenSession(props.runSessionId!)}>
            {props.mockMode ? '查看阶段产物' : '打开会话'}
          </button>
        ) : (
          <button
            type="button"
            style={{ ...styles.button, ...(props.analyzing ? styles.buttonDisabled : {}) }}
            disabled={props.analyzing}
            onClick={props.onAnalyze}
          >
            {props.analyzing ? '创建会话中…' : '让 Agent 分析'}
          </button>
        )}
        <span style={styles.hint}>
          {props.mockMode ? '演示数据：产物与审批均在 DevStudio 内完成' : '将写入 .devstudio/context 并切换到原生 Chat'}
        </span>
      </div>
    </div>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span style={styles.metaLabel}>{label}：</span>
      {value}
    </div>
  )
}
