import { useEffect, useState, useSyncExternalStore } from 'react'
import { IssueDetail } from './IssueDetail.js'
import { IssueList } from './IssueList.js'
import { IterationList } from './IterationList.js'
import { ProjectList } from './ProjectList.js'
import { RunPanel } from './RunPanel.js'
import {
  analyze,
  getSnapshot,
  hydrate,
  loadIssues,
  loadIterations,
  loadProjects,
  loadRun,
  loadStageArtifact,
  refreshCurrent,
  runStageAction,
  selectIssue,
  selectIteration,
  selectProject,
  subscribe,
} from './store.js'
import { styles } from './styles.js'

export interface WorkbenchProps {
  openSession: (sessionId: string) => void
}

export function Workbench({ openSession }: WorkbenchProps) {
  const state = useSyncExternalStore(subscribe, getSnapshot)
  const [tab, setTab] = useState<'detail' | 'run'>('detail')

  useEffect(() => {
    void hydrate()
  }, [])

  const onAnalyze = async () => {
    const sessionId = await analyze()
    if (!sessionId) return
    setTab('run')
    // A mock session has no native chat counterpart; keep the demo in-panel.
    if (state.health?.mode === 'real') openSession(sessionId)
  }

  return (
    <div style={styles.root}>
      <div style={styles.toolbar}>
        <span style={styles.title}>DevStudio</span>
        <span style={styles.hint}>
          {state.health
            ? state.health.mode === 'mock'
              ? `演示数据 · v${state.health.version}`
              : state.health.configured
                ? `CODING 已配置 · v${state.health.version}`
                : '未配置 CODING 令牌（设置 → 凭据）'
            : '连接中…'}
        </span>
        <span style={styles.spacer} />
        <button type="button" style={styles.buttonSecondary} onClick={() => void refreshCurrent()}>
          全部刷新
        </button>
      </div>

      <div style={styles.columns}>
        <section style={styles.projectColumn} aria-label="项目">
          <ProjectList
            items={state.projects}
            selected={state.project}
            onSelect={(name) => {
              setTab('detail')
              void selectProject(name)
            }}
            loading={state.loading.projects}
            error={state.errors.projects}
            meta={state.meta.projects}
            onRefresh={() => void loadProjects(true)}
          />
        </section>

        <section style={styles.iterationColumn} aria-label="迭代">
          <IterationList
            items={state.iterations}
            selected={state.iteration}
            onSelect={(code) => {
              setTab('detail')
              void selectIteration(code)
            }}
            loading={state.loading.iterations}
            error={state.errors.iterations}
            meta={state.meta.iterations}
            onRefresh={() => state.project && void loadIterations(state.project, true)}
          />
        </section>

        <section style={styles.issueColumn} aria-label="事项">
          <IssueList
            items={state.issues}
            selected={state.issueCode}
            onSelect={(code) => {
              setTab('detail')
              void selectIssue(code)
            }}
            loading={state.loading.issues}
            error={state.errors.issues}
            meta={state.meta.issues}
            onRefresh={() => state.project && void loadIssues(state.project, state.iteration, true)}
          />
        </section>

        <section style={styles.detailColumn} aria-label="详情">
          <div style={styles.tabBar} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'detail'}
              style={{ ...styles.tab, ...(tab === 'detail' ? styles.tabActive : {}) }}
              onClick={() => setTab('detail')}
            >
              事项详情
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'run'}
              style={{ ...styles.tab, ...(tab === 'run' ? styles.tabActive : {}) }}
              onClick={() => setTab('run')}
            >
              Agent 产物
              {state.runSessionId ? <span style={styles.tabBadge}>{state.run?.manifest.stages.length ?? 0}</span> : null}
            </button>
            <span style={styles.spacer} />
            {tab === 'run' && state.runSessionId ? (
              <span style={styles.hint}>{state.health?.mode === 'mock' ? '演示 Agent · 可审批' : '真实 Agent'}</span>
            ) : null}
          </div>

          {tab === 'detail' ? (
            <IssueDetail
              project={state.project}
              detail={state.detail}
              comments={state.comments}
              relations={state.relations}
              loading={state.loading.detail}
              error={state.errors.detail}
              analyzeError={state.errors.analyze}
              analyzing={state.analyzing}
              runSessionId={state.runSessionId}
              onAnalyze={() => void onAnalyze()}
              onOpenSession={(sessionId) => {
                if (state.health?.mode === 'mock') setTab('run')
                else openSession(sessionId)
              }}
              mockMode={state.health?.mode === 'mock'}
            />
          ) : state.runSessionId ? (
            <RunPanel
              run={state.run}
              artifact={state.artifact}
              loading={state.loading.run}
              error={state.errors.run}
              busy={state.runBusy}
              notice={state.runNotice}
              canOpenSession={state.health?.mode === 'real'}
              onAction={(action, stage, note) => void runStageAction(action, stage, note)}
              onSelectStage={(stage) => void loadStageArtifact(stage)}
              onRefresh={() => void loadRun()}
              onOpenSession={() => openSession(state.runSessionId!)}
            />
          ) : (
            <div style={styles.empty}>选择事项并点击“让 Agent 分析”，这里会显示阶段产物与审批按钮。</div>
          )}
        </section>
      </div>
    </div>
  )
}
