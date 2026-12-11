import type { IterationSummary, ProjectSummary } from '../domain.js'
import { ChevronLeftIcon } from './Icons.js'
import { formatIterationLabel } from './presentation.js'
import type { ApiErrorView, ViewState } from './store.js'

const ITERATION_STATUS: Record<string, string> = {
  WAIT_PROCESS: '未开始',
  PROCESSING: '进行中',
  COMPLETED: '已结束',
}

export function ScopePane(props: {
  projects: ProjectSummary[]
  project?: string
  iterations: IterationSummary[]
  iteration?: string
  loadingProjects?: boolean
  loadingIterations?: boolean
  showCompletedIterations: boolean
  error?: ApiErrorView
  health?: ViewState['health']
  controlsId?: string
  onSelectProject: (name: string) => void
  onSelectIteration: (code: string) => void
  onToggleCompleted: () => void
  onCollapse?: () => void
}) {
  const error = props.error
  // The selected iteration stays visible even when it is finished.
  const visibleIterations = props.showCompletedIterations
    ? props.iterations
    : props.iterations.filter((item) => item.status !== 'COMPLETED' || item.code === props.iteration)
  return (
    <div className="ds-pane-inner">
      <div className="ds-pane-head">
        <span>范围</span>
        <span className="ds-spacer" />
        {props.onCollapse ? (
          <button
            type="button"
            className="ds-icon-btn"
            title="收起范围侧栏"
            aria-label="收起范围侧栏"
            aria-expanded
            aria-controls={props.controlsId}
            onClick={props.onCollapse}
          >
            <ChevronLeftIcon />
          </button>
        ) : null}
      </div>
      <div className="ds-scope-scroll">
        <div className="ds-scope-label">项目</div>
        {error ? <div className="ds-error">{error.message}</div> : null}
        {props.projects.length === 0 ? (
          <div className="ds-scope-label" style={{ letterSpacing: 0, fontWeight: 400 }}>
            {props.loadingProjects ? '加载中…' : '暂无项目'}
          </div>
        ) : (
          props.projects.map((project) => {
            const active = project.name === props.project
            return (
              <button
                key={project.name}
                type="button"
                className={`ds-project-row${active ? ' is-active' : ''}`}
                aria-current={active ? 'true' : undefined}
                title={project.displayName || project.name}
                onClick={() => props.onSelectProject(project.name)}
              >
                <span className="ds-project-avatar">{initials(project.displayName || project.name)}</span>
                <span className="ds-project-name">{project.displayName || project.name}</span>
              </button>
            )
          })
        )}

        <div className="ds-scope-label-row">
          <div className="ds-scope-label">迭代</div>
          <button
            type="button"
            className="ds-scope-toggle"
            aria-pressed={props.showCompletedIterations}
            onClick={props.onToggleCompleted}
          >
            {props.showCompletedIterations ? '仅看未结束' : '查看全部'}
          </button>
        </div>
        {visibleIterations.length === 0 ? (
          <div className="ds-scope-label" style={{ letterSpacing: 0, fontWeight: 400 }}>
            {props.loadingIterations ? '加载中…' : '暂无迭代'}
          </div>
        ) : (
          <div className="ds-iteration-list">
            {visibleIterations.map((iteration) => {
              const active = iteration.code === props.iteration
              return (
                <button
                  key={iteration.code}
                  type="button"
                  className={`ds-iteration-row${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  title={iteration.name}
                  onClick={() => props.onSelectIteration(iteration.code)}
                >
                  <span className="ds-iter-name">{formatIterationLabel(props.iterations, iteration.code)}</span>
                  <span className="ds-iter-state">{ITERATION_STATUS[iteration.status] ?? iteration.status}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div className="ds-scope-foot">
        <strong>数据源</strong>
        {sourceCopy(props.health)}
      </div>
    </div>
  )
}

function sourceCopy(health: ViewState['health']): string {
  if (!health) return '正在连接 CODING…'
  if (health.mode === 'mock') return '当前为 Mock 数据；写操作执行前会弹出确认。'
  if (!health.configured) {
    return '未配置 CODING 令牌；请在「插件 → 已安装插件 → DevStudio → 连接」中填写访问令牌。'
  }
  return 'CODING 实时数据；写操作执行前会弹出确认。'
}

function initials(name: string): string {
  const camel = name.match(/[A-Z][a-z0-9]*/g)
  if (camel && camel.length > 1) return camel.map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  const words = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
  if (words) return words.slice(0, 2).toUpperCase()
  return name.slice(0, 2)
}
