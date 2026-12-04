import { useEffect, useSyncExternalStore } from 'react'
import { IssueDetail } from './IssueDetail.js'
import { IssueList } from './IssueList.js'
import { IterationList } from './IterationList.js'
import { ProjectList } from './ProjectList.js'
import {
  analyze,
  getSnapshot,
  hydrate,
  loadIssues,
  loadIterations,
  loadProjects,
  refreshCurrent,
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

  useEffect(() => {
    void hydrate()
  }, [])

  const onAnalyze = async () => {
    const sessionId = await analyze()
    if (sessionId) openSession(sessionId)
  }

  return (
    <div style={styles.root}>
      <div style={styles.toolbar}>
        <span style={styles.title}>DevStudio</span>
        <span style={styles.hint}>
          {state.health
            ? state.health.configured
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
            onSelect={(name) => void selectProject(name)}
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
            onSelect={(code) => void selectIteration(code)}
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
            onSelect={(code) => void selectIssue(code)}
            loading={state.loading.issues}
            error={state.errors.issues}
            meta={state.meta.issues}
            onRefresh={() => state.project && void loadIssues(state.project, state.iteration, true)}
          />
        </section>

        <section style={styles.detailColumn} aria-label="详情">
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
            onOpenSession={openSession}
          />
        </section>
      </div>
    </div>
  )
}
