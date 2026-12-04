import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import type { ArtifactEntry, RunStage } from '../domain.js'

export interface ArtifactManifest {
  sessionId: string
  project: string
  issueCode: number
  issueType: string
  repo: string
  model: string
  stages: ArtifactEntry[]
}

/**
 * Persist one stage artifact under `<root>/.devstudio/runs/<sessionId>/`.
 * Versions increment per stage; the manifest records every version with its
 * sha256 so the panel can verify content later.
 */
export async function saveArtifact(input: {
  workspaceRoot: string
  sessionId: string
  project: string
  issueCode: number
  issueType: string
  stage: RunStage
  format: 'md' | 'json'
  content: string
  model?: string
}): Promise<{ path: string; version: number; sha256: string }> {
  const root = resolve(input.workspaceRoot)
  const runDir = safeJoin(root, '.devstudio', 'runs', input.sessionId)
  const stageDir = safeJoin(runDir, input.stage)
  await mkdir(stageDir, { recursive: true })

  const manifest = await readManifest(runDir).catch(() => undefined)
  const version = nextVersion(manifest, input.stage)
  const file = safeJoin(stageDir, `v${version}.${input.format}`)
  const data = Buffer.from(input.content, 'utf8')
  const sha256 = createHash('sha256').update(data).digest('hex')

  await writeFile(file, data)
  const relative = file.slice(root.length + 1).split(sep).join('/')

  const entry: ArtifactEntry = {
    stage: input.stage,
    version,
    format: input.format,
    path: relative,
    sha256,
    createdAt: Date.now(),
    approved: false,
  }
  const nextManifest: ArtifactManifest = {
    sessionId: input.sessionId,
    project: input.project,
    issueCode: input.issueCode,
    issueType: input.issueType,
    repo: root,
    model: input.model ?? 'unknown',
    stages: [...(manifest?.stages ?? []), entry],
  }
  await mkdir(dirname(join(runDir, 'manifest.json')), { recursive: true })
  await writeFile(join(runDir, 'manifest.json'), JSON.stringify(nextManifest, null, 2), 'utf8')

  return { path: relative, version, sha256 }
}

export async function readManifest(runDir: string): Promise<ArtifactManifest> {
  const raw = await readFile(join(runDir, 'manifest.json'), 'utf8')
  return JSON.parse(raw) as ArtifactManifest
}

function nextVersion(manifest: ArtifactManifest | undefined, stage: RunStage): number {
  if (!manifest) return 1
  const versions = manifest.stages.filter((entry) => entry.stage === stage).map((entry) => entry.version)
  return versions.length ? Math.max(...versions) + 1 : 1
}

/** Resolve and verify a path stays inside the run root (path traversal guard). */
function safeJoin(root: string, ...segments: string[]): string {
  const target = resolve(root, ...segments)
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error('artifact path escapes workspace root')
  }
  return target
}
