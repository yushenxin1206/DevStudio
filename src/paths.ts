import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'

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
