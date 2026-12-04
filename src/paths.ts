import { createHash } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'

/** Stable short hash for cache keys and filter fingerprints. */
export function shortHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16)
}

/** Resolve a configured workspace root relative to the host process cwd. */
export function resolveRoot(root: string): string {
  return isAbsolute(root) ? root : resolve(process.cwd(), root)
}
