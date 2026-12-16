import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

/** Stable short hash for cache keys and filter fingerprints. */
export function shortHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16)
}

/** Resolve a configured workspace root relative to the host process cwd. */
export function resolveRoot(root: string): string {
  return isAbsolute(root) ? root : resolve(process.cwd(), root)
}

/**
 * DSH home that all profiles share. The host-provided profile home wins, then
 * `DSH_HOME`, then the DSH default `~/.dsh`. Never the process cwd: that is the
 * profile directory in the desktop app and an arbitrary launch directory in
 * the CLI, so anything stored under it becomes effectively unfindable.
 */
export function resolveDshHome(explicit?: string): string {
  const home = explicit?.trim() || process.env.DSH_HOME?.trim()
  return home ? resolve(home) : resolve(homedir(), '.dsh')
}

/** Shared plugin state root: `<DSH_HOME>/devstudio`, never the process cwd. */
export function resolveDevstudioHome(explicit?: string): string {
  return join(resolveDshHome(explicit), 'devstudio')
}

/** Plugin log directory: `<DSH_HOME>/devstudio/logs`, one file per day. */
export function resolveLogDir(explicit?: string): string {
  return join(resolveDevstudioHome(explicit), 'logs')
}

/** Host-provided profile home, when the deployment exposes a profile context. */
export function profileHome(ctx: { get<T = unknown>(name: string): T | undefined }): string | undefined {
  try {
    const profile = ctx.get<{ home?: unknown }>('profileContext')
    return typeof profile?.home === 'string' ? profile.home : undefined
  } catch {
    return undefined
  }
}
