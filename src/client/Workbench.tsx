import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ColumnRail } from './ColumnRail.js'
import { ChatIcon, RefreshIcon } from './Icons.js'
import { IssueDetail } from './IssueDetail.js'
import { IssueList } from './IssueList.js'
import { formatIterationLabel } from './presentation.js'
import { rememberScopeHandoff } from './handoff.js'
import { subscribeIssueReveal } from './reveal.js'
import { ScopePane } from './ScopePane.js'
import {
  clearIssueFilters,
  collapseColumns,
  dismissRevealNotice,
  getSnapshot,
  goBackTrail,
  goToTrail,
  hydrate,
  loadIssues,
  openConversation,
  openIterationConversation,
  openRelated,
  refreshCurrent,
  reportOpenFailure,
  retryRelations,
  revealPendingIssue,
  runRevealNoticeAction,
  selectIssue,
  selectIteration,
  selectProject,
  subscribe,
  toggleColumn,
  toggleCompletedIterations,
  toggleCompletedIssues,
  updateIssueFilter,
} from './store.js'
import type { RevealNoticeAction } from './store.js'
import { workspaceCss } from './styles.js'

export interface WorkbenchProps {
  /** Hand a session to the native chat; it may reject when DSH cannot open the id. */
  openSession: (sessionId: string) => void | Promise<void>
}

const SCOPE_PANE_ID = 'devstudio-scope-pane'
const ISSUE_PANE_ID = 'devstudio-issue-pane'

const REVEAL_ACTION_LABELS: Record<RevealNoticeAction, string> = {
  'show-completed': '显示已结束',
  'clear-filters': '清除筛选',
  'refresh-issues': '刷新列表',
}

export function Workbench({ openSession }: WorkbenchProps) {
  const state = useSyncExternalStore(subscribe, getSnapshot)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [paneWidth, setPaneWidth] = useState(0)
  const [iterationOpening, setIterationOpening] = useState(false)
  const compactTier = useRef(0)
  const hydrated = useRef(false)

  // A conversation click switches to this panel before the issue can be shown.
  // Hydrate first, then apply the recorded intent: selecting the issue earlier
  // would be overwritten by the panel's own project/iteration restore.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      await hydrate()
      if (cancelled) return
      hydrated.current = true
      await revealPendingIssue()
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // The panel can already be mounted when the composer action is clicked; then
  // hydrate is done and the intent only needs to be applied.
  useEffect(
    () =>
      subscribeIssueReveal(() => {
        if (hydrated.current) void revealPendingIssue()
      }),
    [],
  )

  useEffect(() => {
    const node = rootRef.current
    if (!node) return
    setPaneWidth(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) setPaneWidth(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const tier = paneWidth === 0 ? 0 : paneWidth < 760 ? 2 : paneWidth < 1000 ? 1 : 0
  const narrow = tier >= 2
  useEffect(() => {
    if (tier === compactTier.current) return
    const previous = compactTier.current
    compactTier.current = tier
    if (tier <= previous) return
    // Only shrink when crossing into a narrower tier; never fight a manual expand.
    if (tier === 2) collapseColumns(['scope', 'issues'])
    else if (tier === 1) collapseColumns(['scope'])
  }, [tier])

  const collapsed = state.layout.collapsed
  const project = state.projects.find((item) => item.name === state.project)
  const projectLabel = project?.displayName || state.project || '选择项目'
  const iterationLabel = formatIterationLabel(state.iterations, state.iteration)
  const revealNotice = state.revealNotice
  const revealAction = revealNotice?.action
  const refreshing = state.refreshing
  const loading = Boolean(
    state.loading.projects || state.loading.iterations || state.loading.issues || state.loading.detail,
  )

  const onOpenConversation = async () => {
    const opened = await openConversation()
    if (!opened) return
    try {
      await openSession(opened.sessionId)
      // Remember the conversation the host opened: picking another Workspace in
      // the chat's hero starts a *different* Session, and this is how the issue
      // follows the user to it.
      if (state.project && state.issueCode) {
        rememberScopeHandoff({
          sessionId: opened.sessionId,
          scope: { kind: 'issue', project: state.project, issueCode: state.issueCode },
          title: opened.title,
        })
      }
    } catch (error) {
      // Without this the rejection died in the click handler and the panel
      // looked unresponsive.
      reportOpenFailure(error)
    }
  }

  // Iteration conversations follow the same hand-off as issues: the scope is
  // what moves, so the Workspace-switch prompt and the adopted binding are the
  // same records.
  const onOpenIterationConversation = async () => {
    if (iterationOpening) return
    setIterationOpening(true)
    try {
      const project = state.project
      const iteration = state.iteration
      const opened = await openIterationConversation()
      if (!opened || !project || !iteration) return
      try {
        await openSession(opened.sessionId)
        rememberScopeHandoff({
          sessionId: opened.sessionId,
          scope: { kind: 'iteration', project, iterationCode: iteration },
          title: opened.title,
        })
      } catch (error) {
        // This entry sits in the top bar, outside the detail pane's error row.
        reportOpenFailure(error, 'toast')
      }
    } finally {
      setIterationOpening(false)
    }
  }

  // The scope lives in the breadcrumb, so the entry is only usable once both
  // halves are picked; "全部迭代" has no iteration code to carry.
  const iterationEntryReason = !state.project
    ? '先选择项目'
    : !state.iteration
      ? '「全部迭代」没有迭代编号，先选择一个迭代'
      : '从当前迭代新建一条会话，Agent 上下文为项目名与迭代编号'
  const iterationEntryDisabled =
    !state.project || !state.iteration || state.opening || iterationOpening || refreshing

  return (
    <div ref={rootRef} className={`devstudio-root${narrow ? ' is-narrow' : ''}`}>
      <style>{workspaceCss}</style>

      <div className="ds-topbar">
        <div className="ds-brand">
          <span className="ds-brand-dot">DS</span>
          DevStudio
        </div>
        <div className="ds-crumb">
          <span>项目</span>
          <strong>{projectLabel}</strong>
          <span className="ds-crumb-sep">/</span>
          <span>迭代</span>
          <strong>{iterationLabel}</strong>
        </div>
        <button
          type="button"
          className={`ds-ghost-btn${iterationOpening ? ' is-busy' : ''}`}
          disabled={iterationEntryDisabled}
          aria-busy={iterationOpening}
          title={iterationEntryReason}
          onClick={() => void onOpenIterationConversation()}
        >
          <ChatIcon />
          {iterationOpening ? '打开中…' : '从迭代新建会话'}
        </button>
        <span className="ds-spacer" />
        <span className="ds-status-pill">
          <span className="ds-pulse" />
          {healthLabel(state.health)}
        </span>
        <span className="ds-refresh-state" role="status" aria-live="polite">
          {refreshing ? '正在更新…' : ''}
        </span>
        <button
          type="button"
          className={`ds-ghost-btn${refreshing ? ' is-busy' : ''}`}
          disabled={refreshing || loading}
          aria-busy={refreshing}
          onClick={() => void refreshCurrent()}
        >
          <span className={`ds-refresh-icon${refreshing ? ' is-spinning' : ''}`} aria-hidden="true">
            <RefreshIcon />
          </span>
          {refreshing ? '更新中…' : '全部刷新'}
        </button>
      </div>

      {revealNotice ? (
        <div className="ds-reveal-notice" role="status" aria-live="polite">
          <span>{revealNotice.text}</span>
          {revealAction ? (
            <button
              type="button"
              className="ds-reveal-dismiss"
              onClick={() => void runRevealNoticeAction(revealAction)}
            >
              {REVEAL_ACTION_LABELS[revealAction]}
            </button>
          ) : null}
          <button type="button" className="ds-reveal-dismiss" onClick={dismissRevealNotice}>
            知道了
          </button>
        </div>
      ) : null}

      <div className="ds-body" aria-busy={refreshing} inert={refreshing}>
        <section
          id={SCOPE_PANE_ID}
          className={`ds-pane ds-scope-pane${collapsed.scope ? ' is-collapsed' : ''}`}
          aria-label="范围"
        >
          {collapsed.scope ? (
            <ColumnRail
              label="范围"
              count={state.iterations.length}
              active={Boolean(state.project)}
              controlsId={SCOPE_PANE_ID}
              onExpand={() => toggleColumn('scope', narrow)}
            />
          ) : (
            <ScopePane
              projects={state.projects}
              project={state.project}
              iterations={state.iterations}
              iteration={state.iteration}
              loadingProjects={state.loading.projects}
              loadingIterations={state.loading.iterations}
              showCompletedIterations={state.showCompletedIterations}
              error={state.errors.projects ?? state.errors.iterations}
              health={state.health}
              controlsId={SCOPE_PANE_ID}
              onSelectProject={(name) => void selectProject(name)}
              onSelectIteration={(code) => void selectIteration(code)}
              onToggleCompleted={toggleCompletedIterations}
              onCollapse={() => toggleColumn('scope')}
            />
          )}
        </section>

        <section
          id={ISSUE_PANE_ID}
          className={`ds-pane ds-issue-pane${collapsed.issues ? ' is-collapsed' : ''}`}
          aria-label="事项"
        >
          {collapsed.issues ? (
            <ColumnRail
              label="事项"
              count={state.issues.length}
              active={state.issueCode !== undefined}
              controlsId={ISSUE_PANE_ID}
              onExpand={() => toggleColumn('issues', narrow)}
            />
          ) : (
            <IssueList
              items={state.issues}
              selected={
                state.issues.some((item) => item.code === state.issueCode) ? state.issueCode : undefined
              }
              onSelect={(code) => void selectIssue(code)}
              loading={state.loading.issues}
              error={state.errors.issues}
              meta={state.meta.issues}
              filters={state.filters}
              statusOptions={state.statusOptions}
              assigneeOptions={state.assigneeOptions}
              showCompleted={state.showCompletedIssues}
              onFilterChange={updateIssueFilter}
              onToggleCompleted={toggleCompletedIssues}
              onClearFilters={clearIssueFilters}
              onRefresh={() => {
                if (state.project) void loadIssues(state.project, state.iteration, true)
              }}
              onOpenIterationSession={
                state.project && state.iteration ? () => void onOpenIterationConversation() : undefined
              }
              onCollapse={() => toggleColumn('issues')}
              controlsId={ISSUE_PANE_ID}
            />
          )}
        </section>

        <section className="ds-pane ds-detail-pane" aria-label="详情">
          <IssueDetail
            project={state.project}
            detail={state.detail}
            comments={state.comments}
            relations={state.relations}
            relationsLoading={state.loading.relations}
            relationsError={state.errors.relations}
            relationsUnsupported={state.relationsUnsupported}
            trail={state.trail}
            trailIndex={state.trailIndex}
            loading={state.loading.detail}
            error={state.errors.detail}
            opening={state.opening}
            openError={state.errors.open}
            onOpenConversation={() => void onOpenConversation()}
            onOpenRelation={(relation) => void openRelated(relation)}
            onRetryRelations={() => void retryRelations()}
            onBack={() => void goBackTrail()}
            onGoToTrail={(index) => void goToTrail(index)}
          />
        </section>
      </div>
      {state.notice ? (
        <div className="ds-toast" role="status">
          {state.notice}
        </div>
      ) : null}
    </div>
  )
}

function healthLabel(health: ReturnType<typeof getSnapshot>['health']): string {
  if (!health) return '连接中…'
  if (health.mode === 'mock') return `CODING Mock · v${health.version}`
  return health.configured ? `CODING 已连接 · v${health.version}` : '未配置 CODING 令牌'
}
