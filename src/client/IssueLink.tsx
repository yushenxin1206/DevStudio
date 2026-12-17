import { requestIssueReveal } from './reveal.js'
import { useSessionBinding } from './useSessionBinding.js'
import { templateCss } from './styles.js'

interface IssueLinkProps {
  sessionId?: string
}

/**
 * Compact "issue #code" action in `conversation.input.left`. It only appears
 * for a conversation bound to a DevStudio issue; clicking it opens the
 * workbench at that issue instead of filling the composer.
 */
export function IssueLink(props: IssueLinkProps) {
  const binding = useSessionBinding(props.sessionId)
  if (!binding) return null

  return (
    <span className="devstudio-issue-link">
      <style>{templateCss}</style>
      <button
        type="button"
        className="devstudio-issue-link-btn"
        title={`在 DevStudio 中打开 ${binding.project}#${binding.issueCode}：${binding.title}`}
        onClick={() =>
          requestIssueReveal({ project: binding.project, issueCode: binding.issueCode })
        }
      >
        事项 #{binding.issueCode}
      </button>
    </span>
  )
}
