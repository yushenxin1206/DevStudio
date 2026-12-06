import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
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
  await writeManifest(runDir, nextManifest)

  return { path: relative, version, sha256 }
}

export async function readManifest(runDir: string): Promise<ArtifactManifest> {
  const raw = await readFile(join(runDir, 'manifest.json'), 'utf8')
  return JSON.parse(raw) as ArtifactManifest
}

/** Latest artifact for a stage, optionally pinned to a version. */
export async function readArtifact(
  workspaceRoot: string,
  sessionId: string,
  stage: RunStage,
  version?: number,
): Promise<{ entry: ArtifactEntry; content: string } | undefined> {
  const root = resolve(workspaceRoot)
  const runDir = safeJoin(root, '.devstudio', 'runs', sessionId)
  const manifest = await readManifest(runDir).catch(() => undefined)
  const entry = latestEntry(manifest, stage, version)
  if (!entry) return undefined
  const content = await readFile(safeJoin(root, entry.path), 'utf8')
  return { entry, content }
}

/** Mark the latest artifact of a stage approved and persist the manifest. */
export async function markStageApproved(
  workspaceRoot: string,
  sessionId: string,
  stage: RunStage,
): Promise<ArtifactEntry | undefined> {
  const root = resolve(workspaceRoot)
  const runDir = safeJoin(root, '.devstudio', 'runs', sessionId)
  const manifest = await readManifest(runDir).catch(() => undefined)
  const entry = latestEntry(manifest, stage)
  if (!manifest || !entry) return undefined
  const approved: ArtifactEntry = { ...entry, approved: true }
  await writeManifest(runDir, {
    ...manifest,
    stages: manifest.stages.map((item) =>
      item.stage === stage && item.version === entry.version ? approved : item,
    ),
  })
  return approved
}

/** True when any version of the stage has already been persisted. */
export async function hasStage(workspaceRoot: string, sessionId: string, stage: RunStage): Promise<boolean> {
  const runDir = safeJoin(resolve(workspaceRoot), '.devstudio', 'runs', sessionId)
  const manifest = await readManifest(runDir).catch(() => undefined)
  return Boolean(manifest?.stages.some((entry) => entry.stage === stage))
}

function latestEntry(
  manifest: ArtifactManifest | undefined,
  stage: RunStage,
  version?: number,
): ArtifactEntry | undefined {
  if (!manifest) return undefined
  const entries = manifest.stages.filter((entry) => entry.stage === stage)
  if (!entries.length) return undefined
  if (version !== undefined) return entries.find((entry) => entry.version === version)
  return entries.reduce((latest, entry) => (entry.version > latest.version ? entry : latest))
}

async function writeManifest(runDir: string, manifest: ArtifactManifest): Promise<void> {
  await mkdir(runDir, { recursive: true })
  await writeFile(join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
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
