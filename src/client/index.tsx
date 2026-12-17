import { ConfigPage } from './ConfigPage.js'
import type { ConfigFormLike, PathOp, SettingsWriteResult } from './ConfigPage.js'
import { dropUsedHandoff, noteMainSessionChange } from './handoff.js'
import { IssueHandoff } from './IssueHandoff.js'
import { IssueLink } from './IssueLink.js'
import { IssueTemplates } from './IssueTemplates.js'
import { registerIssuePanelSelector } from './reveal.js'
import { Workbench } from './Workbench.js'
import { clearSelectionMemory } from './store.js'
import { writeSettingsWithRetry, type SettingsRemoteLike } from '../settings-write.js'

/** Mirrors DSH's branded `MainPanelId`; `main` is keyed by this id. */
const PANEL_ID = 'devstudio'
const CONFIG_NAMESPACE = 'devstudio'

export const inject = [
  'slots',
  'layout',
  'uiWorkspace',
  'uiSession',
  'configForms',
  'remote',
  'remote.settings',
]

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
          openSession: (sessionId: string) => openSessionInChat(ctx, sessionId),
        }),
      },
      Workbench,
    ),
  )

  // Common instruction templates next to the native chat input. The component
  // hides itself unless the session is bound to a DevStudio issue.
  ctx.slots.inject('conversation.input.left', function* () {
    yield ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: 'devstudio-issue-link',
        order: 25,
      },
      IssueLink,
    )
    yield ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: 'devstudio-templates',
        order: 30,
      },
      IssueTemplates,
    )
  })

  // The hand-off prompt takes the composer dock: its own row above the editor,
  // so it never covers the input. It hides itself unless the Host just opened a
  // blank conversation by switching Workspace away from the issue's own.
  ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.dock',
        id: 'devstudio-handoff',
        order: 10,
      },
      IssueHandoff,
    ),
  )

  // The bundle detail page in the DSH Plugins module. `devstudio` is this
  // bundle's profile entry id; the page only appears while the Host serves its
  // config namespace.
  const form = ctx.configForms.get(CONFIG_NAMESPACE) as ConfigFormLike
  const remoteSettings = ctx.remote?.settings as SettingsRemoteLike | undefined
  const formWithReasons: ConfigFormLike = {
    getSnapshot: () => form.getSnapshot(),
    subscribe: (listener) => form.subscribe(listener),
    // Talk to the Remote namespace directly so the Host's `settings/rejected`
    // message reaches the page instead of collapsing into `false`. A stale
    // revision is retried once after re-reading the namespace.
    mutateDetailed: async (ops: PathOp[], expectedRevision?: number): Promise<SettingsWriteResult> => {
      if (remoteSettings === undefined) return { ok: false, error: missingSettingsReason() }
      const result = await writeSettingsWithRetry(remoteSettings, CONFIG_NAMESPACE, ops, expectedRevision)
      return result.ok ? { ok: true } : { ok: false, error: result.error }
    },
    mutate: async (ops, expectedRevision) => (await formWithReasons.mutateDetailed!(ops, expectedRevision)).ok,
    dispose: () => form.dispose?.(),
  }
  ctx.effect(() => () => { void form.dispose?.() }, 'devstudio: config form')

  // The composer action records the issue, then asks the client layout to show
  // this panel. The workbench applies the intent after its own hydrate.
  ctx.effect(
    () => registerIssuePanelSelector(() => ctx.layout.selectPanel(PANEL_ID)),
    'devstudio: issue reveal panel switch',
  )

  // Deactivating or uninstalling the plugin must not leave the last pick
  // behind. Quitting the app already clears it: the memory is session-scoped.
  ctx.effect(() => () => clearSelectionMemory(), 'devstudio: selection memory')
  // A Workspace switch opens a *different* Session, so the issue can only be
  // carried over by asking the person to accept it. This watcher records the
  // blank conversation the switch opened; it never selects, renames or adopts
  // anything by itself.
  ctx.effect(() => followIssueHandoff(ctx), 'devstudio: issue conversation handoff')
  ctx.effect(
    () =>
      ctx.configForms.whileServed([CONFIG_NAMESPACE], () =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: '@devstudio/dsh-coding',
            },
            () => <ConfigPage form={formWithReasons} />,
          ),
        ),
      ),
    'devstudio: config page',
  )
}

const OPEN_SESSION_RETRIES = 3
const OPEN_SESSION_RETRY_MS = 250

/**
 * Watch the main-Session selection and record a hand-off offer.
 *
 * Picking another Workspace in the hero does not move the conversation: the
 * host resolves a blank member of that Workspace or asks for a new Session,
 * and the Session this plugin opened stays where it was. Nothing in the Host
 * says whether that pick meant "continue this issue there" or "start something
 * new", and the plugin must not guess — so this watcher only records *that* a
 * blank conversation replaced the issue's own, and the composer action
 * `IssueHandoff` asks the person to confirm.
 *
 * A conversation that started a turn stops the offer: the issue belongs to a
 * pre-send hand-off only. Host-native conversations are never touched; the
 * action is rendered inside their composer and does nothing until clicked.
 * @returns the disposer of both subscriptions; undefined when this client
 *   exposes no main-Session source.
 */
function followIssueHandoff(ctx: any): (() => void) | undefined {
  const current = ctx.get?.('uiSession')?.adapter?.current
  if (typeof current?.getSnapshot !== 'function' || typeof current.subscribe !== 'function') return undefined
  const list = ctx.get?.('sessions')?.list
  const blankOf = (sessionId: string): boolean | undefined =>
    list?.getSnapshot?.()?.byId?.[sessionId]?.blank
  let previous: string | undefined = current.getSnapshot()?.key
  const unsubscribeCurrent = current.subscribe(() => {
    const next: string | undefined = current.getSnapshot()?.key
    if (next === previous) return
    const from = previous
    previous = next
    noteMainSessionChange(from, next, blankOf)
  })
  // Sending the first message in either conversation settles the offer without
  // any selection change, so the same blank flag also retires it here.
  const unsubscribeList = list?.subscribe?.(() => dropUsedHandoff(blankOf))
  return () => {
    unsubscribeCurrent()
    unsubscribeList?.()
  }
}

/**
 * Hand one session to the native chat. `uiWorkspace.openSession()` throws
 * synchronously for an id the client Session catalog has not listed yet — the
 * conversation this plugin just created, or one outside the loaded list pages —
 * and that throw used to disappear inside the async click handler, so the panel
 * never moved. Pull the catalog and retry, then let the caller report the
 * failure instead of swallowing it.
 */
async function openSessionInChat(ctx: any, sessionId: string): Promise<void> {
  let lastError: unknown
  for (let attempt = 0; attempt <= OPEN_SESSION_RETRIES; attempt += 1) {
    try {
      // Awaited on purpose: the host's call is synchronous today, but awaiting
      // also catches a rejected promise if a future host makes it async.
      await ctx.uiWorkspace.openSession(sessionId)
      return
    } catch (error) {
      lastError = error
      if (!isUnknownSession(error) || attempt === OPEN_SESSION_RETRIES) break
      await refreshSessionCatalog(ctx)
      await new Promise((resolve) => setTimeout(resolve, OPEN_SESSION_RETRY_MS * (attempt + 1)))
    }
  }
  throw lastError
}

/** The host's `sessions.retain: unknown session <id>` refusal. */
function isUnknownSession(error: unknown): boolean {
  return /unknown session/i.test(String((error as Error)?.message ?? error))
}

/** Best effort: force one Session-list pull so a just-created id becomes known. */
async function refreshSessionCatalog(ctx: any): Promise<void> {
  try {
    await ctx.get?.('sessions')?.refresh?.()
  } catch {
    // The retry still runs; the caller reports the original failure.
  }
}

function missingSettingsReason(): { code: string; message: string } {
  return {
    code: 'settings/unavailable',
    message: '当前宿主没有提供 settings Remote 命名空间，配置只能通过 Profile 的 cordis.patch.yml 修改。',
  }
}

function DevStudioIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 5h3.2a3 3 0 0 1 0 6H5V5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}
