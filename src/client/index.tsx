import { Workbench } from './Workbench.js'

/** Mirrors DSH's branded `MainPanelId`; `main` is keyed by this id. */
const PANEL_ID = 'devstudio'

export const inject = ['slots', 'uiWorkspace']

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
}

function DevStudioIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 5h3.2a3 3 0 0 1 0 6H5V5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}
