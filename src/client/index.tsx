import { ConfigPage } from './ConfigPage.js'
import { IssueTemplates } from './IssueTemplates.js'
import { Workbench } from './Workbench.js'

/** Mirrors DSH's branded `MainPanelId`; `main` is keyed by this id. */
const PANEL_ID = 'devstudio'

export const inject = ['slots', 'uiWorkspace', 'configForms']

/**
 * Client half: one sidebar entry plus its keyed main panel. Browsing stays in
 * this panel; handing an issue to an agent switches to the native Chat through
 * `ctx.uiWorkspace.openSession()`.
 */
export function apply(ctx: any): void {
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => 'DevStudio',
      },
      DevStudioIcon,
    ),
  )

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        order: 20,
        inject: () => ({
          openSession: (sessionId: string) => ctx.uiWorkspace.openSession(sessionId),
        }),
      },
      Workbench,
    ),
  )

  // Common instruction templates next to the native chat input. The component
  // hides itself unless the session is bound to a DevStudio issue.
  ctx.slots.inject('conversation.input.left', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: 'devstudio-templates',
        order: 30,
      },
      IssueTemplates,
    ),
  )

  // The bundle detail page in the DSH Plugins module. `devstudio` is this
  // bundle's profile entry id; the page only appears while the Host serves its
  // config namespace.
  const form = ctx.configForms.get('devstudio')
  ctx.effect(() => () => { void form.dispose?.() }, 'devstudio: config form')
  ctx.effect(
    () =>
      ctx.configForms.whileServed(['devstudio'], () =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: '@devstudio/dsh-coding',
            },
            () => <ConfigPage form={form} />,
          ),
        ),
      ),
    'devstudio: config page',
  )
}

function DevStudioIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 5h3.2a3 3 0 0 1 0 6H5V5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}
