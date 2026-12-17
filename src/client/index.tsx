import { ConfigPage } from './ConfigPage.js'
import type { ConfigFormLike, PathOp, SettingsWriteResult } from './ConfigPage.js'
import { api } from './api.js'
import {
  clearSessionMove,
  forgetIssueHandoff,
  noteSessionMove,
  pendingIssueHandoff,
  rememberIssueHandoff,
  takeSessionMove,
} from './handoff.js'
import { IssueTemplates } from './IssueTemplates.js'
import { Workbench } from './Workbench.js'
import { clearSelectionMemory } from './store.js'
import { writeSettingsWithRetry, type SettingsRemoteLike } from '../settings-write.js'

/** Mirrors DSH's branded `MainPanelId`; `main` is keyed by this id. */
const PANEL_ID = 'devstudio'
const CONFIG_NAMESPACE = 'devstudio'

export const inject = ['slots', 'uiWorkspace', 'uiSession', 'configForms', 'remote', 'remote.settings']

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

  // Deactivating or uninstalling the plugin must not leave the last pick
  // behind. Quitting the app already clears it: the memory is session-scoped.
  ctx.effect(() => () => clearSelectionMemory(), 'devstudio: selection memory')
  // The Workspace chip in a blank conversation opens a *different* Session, so
  // the issue only stays attached while this watcher hands it over. Watching the
  // chip itself is what keeps every other new blank conversation out of it.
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
 * Keep the issue attached to the conversation the user is about to start.
 *
 * Picking another Workspace in the hero does not move the conversation: the
 * host resolves a blank member of that Workspace or asks for a new Session
 * (`createInWorkspace`), and the Session this plugin opened stays where it was.
 * The new one is reached only through this selection change, and it carries no
 * identity shared with the old one, so the panel reports it to the host while
 * both sides are still pre-send.
 *
 * The same shape is produced by the sidebar's New Session, its Workspace rows
 * and the shortcuts, none of which is this conversation. `watchWorkspaceChip`
 * therefore marks the one navigation that carries the conversation's own draft;
 * adopting is limited to it whenever that marking is available.
 * @returns the disposer of both subscriptions; undefined when this client
 *   exposes no main-Session source.
 */
function followIssueHandoff(ctx: any): (() => void) | undefined {
  const current = ctx.get?.('uiSession')?.adapter?.current
  if (typeof current?.getSnapshot !== 'function' || typeof current.subscribe !== 'function') return undefined
  const chip = watchWorkspaceChip(ctx)
  let previous: string | undefined = current.getSnapshot()?.key
  const unsubscribe = current.subscribe(() => {
    const next: string | undefined = current.getSnapshot()?.key
    if (next === previous) return
    const from = previous
    previous = next
    void adoptMovedIssue(ctx, from, next, chip.chipOnly)
  })
  return () => {
    unsubscribe()
    chip.dispose()
  }
}

/** Wrappers over the two Workspace navigation entries that open a conversation. */
interface ChipWatch {
  /** Whether a navigation can be told apart from the chip's; false leaves the older rule. */
  readonly chipOnly: boolean
  dispose(): void
}

/**
 * Mark the Workspace chip's navigation, and only that one.
 *
 * `openWorkspace` receives the conversation's own draft adopter (`beforeOpen`)
 * exactly when the hero carries the composition into another Workspace. Every
 * other entry — the sidebar's New Session, a Workspace row, a shortcut — either
 * passes none or reaches `openWorkspace` from `startSession`, whose own draft
 * initialization is a new conversation, not this one.
 *
 * DSH emits no event for a Workspace switch, so this is the only exact signal;
 * the wrappers restore the original methods when the plugin unloads. When the
 * service cannot be patched the watcher falls back to the previous rule instead
 * of losing the hand-off.
 */
function watchWorkspaceChip(ctx: any): ChipWatch {
  const navigation = ctx.get?.('uiWorkspace')
  const open = navigation?.openWorkspace
  if (typeof open !== 'function') return { chipOnly: false, dispose: () => {} }
  const originals: Array<{ name: string; own: boolean; value: unknown }> = []
  const restoreAll = (): void => {
    for (const entry of originals.reverse()) {
      try {
        if (entry.own) navigation[entry.name] = entry.value
        else delete navigation[entry.name]
      } catch {
        // The service is going away with this client; nothing to restore.
      }
    }
  }
  const shadow = (name: string, value: unknown): void => {
    originals.push({ name, own: Object.hasOwn(navigation, name), value })
  }
  const originalOpen = open.bind(navigation)
  const start = navigation.startSession
  let starting = false
  if (typeof start === 'function') {
    const originalStart = start.bind(navigation)
    navigation.startSession = (...args: any[]) => {
      starting = true
      try {
        return originalStart(...args)
      } finally {
        starting = false
      }
    }
    shadow('startSession', start)
  }
  navigation.openWorkspace = (...args: any[]) => {
    const token = noteSessionMove(args[1] !== undefined && !starting ? 'workspace-chip' : 'other')
    const opening = originalOpen(...args)
    // The picked Session is published before this call settles; anything still
    // pending afterwards belongs to a navigation that selected nothing.
    void Promise.resolve(opening).then(
      () => { setTimeout(() => clearSessionMove(token), 0) },
      () => { setTimeout(() => clearSessionMove(token), 0) },
    )
    return opening
  }
  shadow('openWorkspace', open)
  if (!Object.hasOwn(navigation, 'openWorkspace')) {
    // The service refused the shadow; nothing was marked, so the older rule runs.
    restoreAll()
    return { chipOnly: false, dispose: () => {} }
  }
  return { chipOnly: true, dispose: restoreAll }
}

/**
 * Hand the issue to the conversation the selection just moved to.
 *
 * Only a pre-send move counts: the conversation left behind must not have
 * started a turn, and the one picked up must be blank too. An unknown row falls
 * through to the host, which refuses a target that already holds a conversation.
 * A successful hand-off keeps following, so switching Workspace twice keeps the
 * issue with the conversation that continues.
 */
async function adoptMovedIssue(
  ctx: any,
  from: string | undefined,
  to: string | undefined,
  chipOnly: boolean,
): Promise<void> {
  const movedBy = takeSessionMove()
  const handoff = pendingIssueHandoff()
  if (handoff === undefined) return
  const byId = ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId
  if (byId?.[handoff.sessionId]?.blank === false) {
    // The conversation was used, so it stopped being a pre-send hand-off.
    forgetIssueHandoff()
    return
  }
  // A conversation opened by any other entry is a new conversation of its own,
  // never this issue: leave it alone.
  if (chipOnly && movedBy !== 'workspace-chip') return
  if (from !== handoff.sessionId) return
  if (to === undefined || to === handoff.sessionId) return
  if (byId?.[to] !== undefined && byId[to].blank !== true) {
    forgetIssueHandoff()
    return
  }
  try {
    await api.adoptSession(to, handoff.project, handoff.issueCode)
    rememberIssueHandoff({ ...handoff, sessionId: to })
  } catch {
    // The host refuses a conversation it cannot adopt, and logs the reason.
    forgetIssueHandoff()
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
