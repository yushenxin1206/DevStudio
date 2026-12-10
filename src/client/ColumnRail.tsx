import { ChevronRightIcon } from './Icons.js'

/** A thin vertical rail shown when a browse column is collapsed. */
export function ColumnRail(props: {
  label: string
  count: number
  active: boolean
  controlsId: string
  onExpand: () => void
}) {
  return (
    <button
      type="button"
      className="ds-rail"
      aria-expanded={false}
      aria-current={props.active ? 'true' : undefined}
      aria-controls={props.controlsId}
      aria-label={`展开${props.label}侧栏`}
      title={`展开${props.label}侧栏（当前 ${props.count} 项）`}
      onClick={props.onExpand}
    >
      <ChevronRightIcon />
      <span className="ds-rail-label">{props.label}</span>
      <span className="ds-rail-count">{props.count}</span>
    </button>
  )
}
