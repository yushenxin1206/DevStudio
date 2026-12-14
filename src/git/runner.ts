import { spawn } from 'node:child_process'
import { mkdir, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { CodingError } from '../coding/errors.js'

/** Remote-to-local sync operations only. Local repository commands stay in the agent's own shell. */
export type GitAction = 'clone' | 'fetch' | 'pull' | 'ls-remote'

const ACTIONS = new Set<string>(['clone', 'fetch', 'pull', 'ls-remote'])

const NETWORK_ACTIONS = new Set<GitAction>(['clone', 'fetch', 'pull', 'ls-remote'])
const BRANCH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export interface GitCredential {
  username?: string
  token?: string
  /** Credential reference that was read, for diagnostics only. */
  ref?: string
  /** Where the credential came from (`file`, `env`, ...). */
  source?: string
  /** Read failure; when set the other fields are empty. */
  error?: string
}

export interface GitRunInput {
  action: GitAction | string
  repo: string
  branch?: string
  depth?: number
  /** Agent session issuing the call; selects that session's workspace root. */
  sessionId?: string
  /** Workspace the host recorded on that session (`session.header.cwd`). */
  sessionCwd?: string
}

/** Why a root was chosen, so the tool result can say where the clone lives. */
export type GitRootKind = 'configured' | 'workspace' | 'default'

export interface GitRootChoice {
  kind: GitRootKind
  path: string
}

export interface GitRunResult {
  action: GitAction
  /** Local repository name; fetch/pull take exactly this value. */
  repo: string
  /** Original remote address, set for clone and ls-remote. */
  url?: string
  /** Absolute local directory, set for clone and local operations. */
  directory?: string
  /** Root that received (or holds) the repository. */
  gitRoot: string
  /** `configured`: explicit gitRoot; `workspace`: session workspace; `default`: DSH home. */
  rootKind: GitRootKind
  exitCode: number
  stdout: string
  stderr: string
}

export interface GitRunnerOptions {
  /**
   * Candidate roots in priority order: clone lands in the first, fetch/pull
   * scan every entry by repository name. Resolved per call so live config edits
   * apply without a remount.
   */
  roots: GitRootChoice[] | ((input: GitRunInput) => Promise<GitRootChoice[]> | GitRootChoice[])
  /** Only this http(s) host may receive credentials; getter allowed. */
  host: string | (() => string)
  credential: () => Promise<GitCredential>
  timeoutMs?: number
  maxOutputChars?: number
}

/**
 * Runs git without a shell. Credentials travel in the child environment as an
 * http Authorization config pair, never in argv, the remote URL, or git config
 * files. Operations on the same repository are serialized to avoid index locks.
 */
export class GitRunner {
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(private readonly options: GitRunnerOptions) {}

  private async candidates(input: GitRunInput): Promise<GitRootChoice[]> {
    const list = typeof this.options.roots === 'function'
      ? await this.options.roots(input)
      : this.options.roots
    const choices: GitRootChoice[] = []
    const seen = new Set<string>()
    for (const choice of list) {
      const path = resolve(choice.path)
      // Windows paths are case-insensitive, so dedupe on the folded form.
      const key = process.platform === 'win32' ? path.toLowerCase() : path
      if (seen.has(key)) continue
      seen.add(key)
      choices.push({ kind: choice.kind, path })
    }
    if (choices.length === 0) throw new CodingError('INVALID_ARGUMENT', '没有可用的 Git 根目录')
    return choices
  }

  private get host(): string {
    return typeof this.options.host === 'function' ? this.options.host() : this.options.host
  }

  async run(input: GitRunInput): Promise<GitRunResult> {
    const action = String(input.action ?? '') as GitAction
    if (!ACTIONS.has(action)) {
      throw new CodingError('INVALID_ARGUMENT', `不支持的 git 操作 ${action || '(缺失)'}`)
    }
    const target = await this.resolveTarget(action, String(input.repo ?? ''), input)
    const key = target.directory ?? target.url ?? target.repo
    return this.serialize(key, () => this.execute(action, target, input))
  }

  private serialize<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(task)
    this.queues.set(key, next)
    void next.finally(() => {
      if (this.queues.get(key) === next) this.queues.delete(key)
    }).catch(() => undefined)
    return next
  }

  private async resolveTarget(
    action: GitAction,
    repo: string,
    input: GitRunInput,
  ): Promise<{ repo: string; url?: string; directory?: string; root: GitRootChoice }> {
    if (!repo.trim()) throw new CodingError('INVALID_ARGUMENT', 'repo 必填')
    const candidates = await this.candidates(input)
    if (action === 'clone' || action === 'ls-remote') {
      const url = parseRemote(repo.trim(), this.host)
      const name = repoName(url)
      const root = candidates[0]!
      if (action === 'ls-remote') return { repo: name, url, root }
      const directory = this.joinInside(root.path, name)
      const exists = await stat(directory).then(() => true).catch(() => false)
      if (exists) {
        throw new CodingError('INVALID_ARGUMENT', `目录 ${directory} 已存在；请使用 fetch 或 pull（repo: ${name}）`)
      }
      return { repo: name, url, directory, root }
    }
    const name = repo.trim()
    if (!NAME_PATTERN.test(name) || name === '.' || name === '..') {
      throw new CodingError('INVALID_ARGUMENT', 'repo 必须是 Git 根目录下的单级仓库名')
    }
    const searched: string[] = []
    for (const root of candidates) {
      const directory = this.joinInside(root.path, name)
      searched.push(directory)
      const exists = await stat(directory).then((info) => info.isDirectory()).catch(() => false)
      if (exists) return { repo: name, directory, root }
    }
    throw new CodingError(
      'INVALID_ARGUMENT',
      `仓库 ${name} 尚未 clone；已查找 ${searched.join('、')}`,
    )
  }

  /**
   * Join a single-segment repository name under one root. `relative` treats
   * Windows paths case-insensitively, so a differently-cased drive letter or
   * directory name cannot be mistaken for an escape.
   */
  private joinInside(root: string, name: string): string {
    if (isAbsolute(name) || name.includes('/') || name.includes('\\')) {
      throw new CodingError('INVALID_ARGUMENT', '仓库名不能包含路径分隔符')
    }
    const directory = resolve(join(root, name))
    const inside = relative(root, directory)
    if (!inside || inside.startsWith('..') || isAbsolute(inside) || inside.includes(sep)) {
      throw new CodingError('INVALID_ARGUMENT', '仓库路径越界')
    }
    return directory
  }

  private async execute(
    action: GitAction,
    target: { repo: string; url?: string; directory?: string; root: GitRootChoice },
    input: GitRunInput,
  ): Promise<GitRunResult> {
    const branch = input.branch === undefined ? undefined : validateBranch(input.branch)
    const depth = input.depth === undefined ? undefined : clampInt(input.depth, 1, 100, 'depth')

    const args = buildArgs(action, target.url, branch, depth)
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    const secrets: string[] = []
    if (NETWORK_ACTIONS.has(action)) {
      const credential = await this.options.credential()
      if (!credential.username || !credential.token) {
        throw new CodingError(
          'AUTH_REQUIRED',
          `Git 需要「令牌用户名」和「访问令牌」；${describeCredential(credential)}`,
        )
      }
      const basic = Buffer.from(`${credential.username}:${credential.token}`).toString('base64')
      // Git reads these as config without writing any file or exposing argv.
      env.GIT_CONFIG_COUNT = '2'
      env.GIT_CONFIG_KEY_0 = 'credential.helper'
      env.GIT_CONFIG_VALUE_0 = ''
      env.GIT_CONFIG_KEY_1 = 'http.extraHeader'
      env.GIT_CONFIG_VALUE_1 = `Authorization: Basic ${basic}`
      secrets.push(credential.token, basic, `${credential.username}:${credential.token}`)
    }

    const cwd = action === 'clone' || action === 'ls-remote' ? target.root.path : target.directory!
    // git resolves the cwd before running; create the root so a fresh clone
    // root (and a read-only ls-remote there) does not fail with ENOENT.
    if (action === 'clone' || action === 'ls-remote') await mkdir(cwd, { recursive: true })
    const result = await runProcess('git', args, {
      cwd,
      env,
      timeoutMs: this.options.timeoutMs ?? 120_000,
      maxOutputChars: this.options.maxOutputChars ?? 100_000,
    })
    return {
      action,
      repo: target.repo,
      ...(target.url ? { url: target.url } : {}),
      ...(target.directory ? { directory: target.directory } : {}),
      gitRoot: target.root.path,
      rootKind: target.root.kind,
      exitCode: result.exitCode,
      stdout: redact(result.stdout, secrets),
      stderr: redact(result.stderr, secrets),
    }
  }
}

/**
 * Diagnostic suffix for AUTH_REQUIRED. It names the reference, the field names
 * that were read, and which one is missing, so "token saved but no username"
 * is distinguishable from "nothing saved". It never contains the token value.
 */
function describeCredential(credential: GitCredential): string {
  const ref = credential.ref ? `凭据引用 ${credential.ref}` : '凭据引用'
  if (credential.error) return `${ref} 读取失败：${credential.error}`
  const source = credential.source ? `来源 ${credential.source}` : '来源未知'
  const fields = [
    credential.token ? 'token' : undefined,
    credential.username ? 'username' : undefined,
  ].filter(Boolean)
  if (fields.length === 0) {
    return `${ref} 未配置（${source}）：未配置令牌用户名（缺少字段 username）、未配置访问令牌（缺少字段 token）`
  }
  const read = `已读取字段 ${fields.join('、')}（${source}）`
  if (!credential.token) return `${ref} ${read}，未配置访问令牌（缺少字段 token）`
  return `${ref} ${read}，未配置令牌用户名（缺少字段 username）`
}

function parseRemote(repo: string, host: string): string {
  let url: URL
  try {
    url = new URL(repo)
  } catch {
    throw new CodingError('INVALID_ARGUMENT', 'repo 必须是完整的 http(s) 仓库地址')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CodingError('INVALID_ARGUMENT', '仅支持 http/https 仓库地址')
  }
  if (url.username || url.password) {
    throw new CodingError('INVALID_ARGUMENT', '仓库地址不能包含用户名或令牌')
  }
  if (url.host.toLowerCase() !== host.trim().toLowerCase()) {
    throw new CodingError('INVALID_ARGUMENT', `仓库主机必须是配置的 Git 主机 ${host}`)
  }
  return url.toString()
}

function repoName(url: string): string {
  const path = new URL(url).pathname.replace(/\/+$/, '')
  const last = path.split('/').pop() ?? ''
  const name = last.replace(/\.git$/i, '')
  if (!NAME_PATTERN.test(name)) {
    throw new CodingError('INVALID_ARGUMENT', '无法从仓库地址推断合法目录名')
  }
  return name
}

function validateBranch(value: string): string {
  const branch = value.trim()
  if (!BRANCH_PATTERN.test(branch) || branch.includes('..') || branch.startsWith('-')) {
    throw new CodingError('INVALID_ARGUMENT', `分支名无效：${value}`)
  }
  return branch
}

function clampInt(value: number, min: number, max: number, field: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CodingError('INVALID_ARGUMENT', `${field} 必须是 ${min}-${max} 的整数`)
  }
  return value
}

function buildArgs(
  action: GitAction,
  url: string | undefined,
  branch: string | undefined,
  depth: number | undefined,
): string[] {
  switch (action) {
    case 'clone':
      return ['clone', '--quiet', ...(depth ? ['--depth', String(depth)] : []), url!, repoNameOrEmpty(url!)]
    case 'ls-remote':
      return ['ls-remote', url!, ...(branch ? [branch] : [])]
    case 'fetch':
      return ['fetch', '--prune', 'origin', ...(branch ? [branch] : [])]
    case 'pull':
      return ['pull', '--ff-only', ...(branch ? ['origin', branch] : [])]
  }
}

function repoNameOrEmpty(url: string): string {
  return repoName(url)
}

/** Token, base64 header, and URL userinfo are removed from every result. */
export function redactGitOutput(text: string, secrets: string[] = []): string {
  let output = text
  for (const secret of secrets) {
    if (secret.length >= 4) output = output.split(secret).join('***')
  }
  return output.replace(/(https?:\/\/)[^\s/@]+@/gi, '$1***@')
}

function redact(text: string, secrets: string[]): string {
  return redactGitOutput(text, secrets)
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; maxOutputChars: number },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, shell: false })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      resolvePromise({
        exitCode: 124,
        stdout: truncate(stdout, options.maxOutputChars),
        stderr: `${stderr}\n[已超时] git ${args[0]} 超过 ${options.timeoutMs}ms`.trim(),
      })
    }, options.timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdout = appendCapped(stdout, chunk, options.maxOutputChars)
    })
    child.stderr.on('data', (chunk) => {
      stderr = appendCapped(stderr, chunk, options.maxOutputChars)
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new CodingError('UPSTREAM_ERROR', `无法执行 git：${error.message}`))
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({
        exitCode: code ?? 1,
        stdout: truncate(stdout, options.maxOutputChars),
        stderr: truncate(stderr, options.maxOutputChars),
      })
    })
  })
}

function appendCapped(current: string, chunk: Buffer, max: number): string {
  if (current.length >= max) return current
  return current + chunk.toString('utf8').slice(0, max - current.length)
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n[已截断]` : text
}
