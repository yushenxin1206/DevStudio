import { useState, type CSSProperties } from 'react'
import type { ArtifactEntry, RunStage } from '../domain.js'
import type { ArtifactView, RunView, StageAction } from './api.js'
import { styles } from './styles.js'
import type { ApiErrorView } from './store.js'

const STAGES: Array<{ stage: RunStage; label: string }> = [
  { stage: 'analyze', label: '分析' },
  { stage: 'testcases', label: '测试用例' },
  { stage: 'design', label: '修改方案' },
  { stage: 'verify', label: '验证方案' },
]

const STATUS_TEXT: Record<string, string> = {
  idle: '未开始',
  running: '进行中',
  waiting_approval: '待审批',
  approved: '已通过',
  failed: '失败',
}

export function RunPanel(props: {
  run?: RunView
  artifact?: ArtifactView
  loading?: boolean
  error?: ApiErrorView
  busy: boolean
  notice?: string
  canOpenSession: boolean
  onAction: (action: StageAction, stage: RunStage, note?: string) => void
  onSelectStage: (stage: RunStage) => void
  onRefresh: () => void
  onOpenSession: () => void
}) {
  const [note, setNote] = useState('')

  if (props.error) {
    return <div style={styles.error}>{props.error.message}</div>
  }
  if (!props.run) {
    return <div style={styles.empty}>{props.loading ? '正在读取运行状态…' : '尚未创建运行会话'}</div>
  }

  const binding = props.run.binding
  const current = binding.lastStage
  const status = binding.stageStatus
  const done = status === 'approved'
  const artifact = props.artifact

  return (
    <div style={styles.runBody}>
      <div style={styles.runHeader}>
        <span style={styles.title}>Agent 运行</span>
        <span style={styles.badge}>{STATUS_TEXT[status] ?? status}</span>
        <span style={styles.spacer} />
        <span style={styles.hint}>{shortSession(binding.sessionId)}</span>
      </div>

      {props.notice ? <div style={styles.notice}>{props.notice}</div> : null}

      <div style={styles.stageRow}>
        {STAGES.map((item, index) => {
          const entry = latestEntry(props.run!.manifest.stages, item.stage)
          const active = current === item.stage
          return (
            <button
              key={item.stage}
              type="button"
              style={{
                ...styles.stageChip,
                ...(active ? styles.stageChipActive : {}),
                ...(entry?.approved ? styles.stageChipDone : {}),
              }}
              title={`查看 ${item.label} 产物`}
              onClick={() => props.onSelectStage(item.stage)}
            >
              <span style={styles.stageIndex}>{index + 1}</span>
              <span>{item.label}</span>
              <span style={styles.stageMeta}>
                {entry ? `v${entry.version}${entry.approved ? ' · 已批' : ''}` : '未开始'}
              </span>
            </button>
          )
        })}
      </div>

      {artifact ? (
        <div style={styles.artifactBlock}>
          <div style={styles.artifactMeta}>
            <span>
              {stageLabel(artifact.stage)} · v{artifact.version} · {artifact.format.toUpperCase()}
            </span>
            <span style={styles.spacer} />
            <span title={artifact.sha256}>sha {artifact.sha256.slice(0, 8)}</span>
            <span>{artifact.approved ? ' · 已通过' : ' · 待审批'}</span>
          </div>
          <pre style={styles.artifactContent}>{artifact.content}</pre>
        </div>
      ) : (
        <div style={styles.empty}>{props.loading ? '产物加载中…' : '当前阶段还没有产物'}</div>
      )}

      <div style={styles.approvalBar}>
        <textarea
          style={styles.noteInput}
          value={note}
          placeholder="打回/补充意见（可选）：例如补充异常场景、指出遗漏的影响范围…"
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
        <div style={styles.buttonRow}>
          <button
            type="button"
            style={withDisabled(styles.buttonSecondary, props.busy || done)}
            disabled={props.busy || done}
            onClick={() => props.onAction('start', current ?? 'analyze', note)}
          >
            开始/继续
          </button>
          <button
            type="button"
            style={withDisabled(styles.button, props.busy || done)}
            disabled={props.busy || done}
            onClick={() => props.onAction('approve', current ?? 'analyze', note)}
          >
            通过
          </button>
          <button
            type="button"
            style={withDisabled(styles.buttonSecondary, props.busy)}
            disabled={props.busy}
            onClick={() => props.onAction('reject', current ?? 'analyze', note)}
          >
            打回
          </button>
          <button
            type="button"
            style={withDisabled(styles.buttonSecondary, props.busy)}
            disabled={props.busy}
            onClick={() => props.onAction('retry', current ?? 'analyze', note)}
          >
            重试
          </button>
          <span style={styles.spacer} />
          <button type="button" style={styles.buttonSecondary} disabled={props.loading} onClick={props.onRefresh}>
            刷新
          </button>
          {props.canOpenSession ? (
            <button type="button" style={styles.buttonSecondary} onClick={props.onOpenSession}>
              打开原生会话
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function latestEntry(entries: ArtifactEntry[], stage: RunStage): ArtifactEntry | undefined {
  return entries
    .filter((entry) => entry.stage === stage)
    .reduce<ArtifactEntry | undefined>((latest, entry) => (!latest || entry.version > latest.version ? entry : latest), undefined)
}

function stageLabel(stage: RunStage): string {
  return STAGES.find((item) => item.stage === stage)?.label ?? stage
}

function shortSession(sessionId: string): string {
  return sessionId.length > 14 ? `${sessionId.slice(0, 11)}…` : sessionId
}

function withDisabled(base: CSSProperties, disabled: boolean): CSSProperties {
  return disabled ? { ...base, ...styles.buttonDisabled } : base
}
