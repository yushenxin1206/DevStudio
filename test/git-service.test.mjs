import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply, FileKV, putBinding } from '../lib/index.js'

const TOKEN = 'secret-token'
// MockCodingClient exposes user 1 with GlobalKey `coding-1`; a token-only
// credential must fall back to that identity for git basic auth.
const FALLBACK_USERNAME = 'coding-1'
const BASIC = `Basic ${Buffer.from(`${FALLBACK_USERNAME}:${TOKEN}`).toString('base64')}`

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

async function startBasicAuthServer(reposRoot) {
  const server = createServer((req, res) => {
    if (req.headers.authorization !== BASIC) {
      res.writeHead(401, { 'www-authenticate': 'Basic realm="git"' })
      res.end('auth required')
      return
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const child = spawn('git', ['http-backend'], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: reposRoot,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: url.pathname,
        QUERY_STRING: url.searchParams.toString(),
        REQUEST_METHOD: req.method ?? 'GET',
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        REMOTE_USER: FALLBACK_USERNAME,
        REMOTE_ADDR: '127.0.0.1',
      },
    })
    req.pipe(child.stdin)
    const chunks = []
    child.stdout.on('data', (chunk) => chunks.push(chunk))
    child.on('close', () => {
      const output = Buffer.concat(chunks)
      const split = output.indexOf('\r\n\r\n')
      const headerText = output.subarray(0, split < 0 ? 0 : split).toString('utf8')
      const body = split < 0 ? output : output.subarray(split + 4)
      const headers = {}
      let status = 200
      for (const line of headerText.split('\r\n')) {
        const index = line.indexOf(':')
        if (index < 0) continue
        const name = line.slice(0, index).trim().toLowerCase()
        const value = line.slice(index + 1).trim()
        if (name === 'status') status = Number(value.split(' ')[0])
        else headers[name] = value
      }
      res.writeHead(status, headers)
      res.end(body)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port }
}

async function setupRepos() {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-git-service-'))
  const work = join(root, 'work')
  const repos = join(root, 'repos')
  git(root, 'init', '-q', work)
  git(work, 'config', 'user.email', 'test@example.com')
  git(work, 'config', 'user.name', 'Test')
  await writeFile(join(work, 'README.md'), 'one\n')
  git(work, 'add', '.')
  git(work, 'commit', '-q', '-m', 'first')
  git(root, 'init', '--bare', '-q', join(repos, 'repo.git'))
  git(work, 'push', '-q', join(repos, 'repo.git'), 'HEAD:master')
  git(join(repos, 'repo.git'), 'symbolic-ref', 'HEAD', 'refs/heads/master')
  return { root, repos }
}

function makeHarness({ storedCredential, host, gitRoot, workspaceRoot = '.', projectMap, workingDirectoryCwd, logs }) {
  const tools = new Map()
  const credentials = {
    resolve: async () =>
      storedCredential === undefined
        ? undefined
        : { value: storedCredential, source: 'file' },
    describe: async () => ({
      configured: storedCredential !== undefined,
      writable: true,
      source: 'file',
    }),
    set: async (_ref, value) => {
      storedCredential = value
    },
    unset: async () => {
      storedCredential = undefined
    },
  }
  const record = (...args) => logs?.push(args.join(' '))
  const logger = { info: record, warn: record, error: record }
  const ctx = {
    get: (name) => {
      if (name === 'logger') return logger
      if (name === 'credentials') return credentials
      // Host service that owns the session's current directory.
      if (name === 'workingDirectory' && workingDirectoryCwd) {
        return { get: () => workingDirectoryCwd }
      }
      return undefined
    },
    effect: (fn) => {
      const dispose = fn()
      void dispose
    },
    on: () => () => {},
    emit: () => {},
    parallel: async () => [],
    tools: { register: (definition) => tools.set(definition.name, definition) },
    webServer: { register: () => () => {} },
    skills: {
      registerProvider: () => () => {},
      snapshot: async () => ({ skills: [], complete: true }),
    },
  }
  apply(ctx, {
    workspace: { root: workspaceRoot, ...(projectMap ? { projectMap } : {}) },
    coding: {
      mode: 'mock',
      tokenRef: 'CODING_ACCESS_TOKEN',
      gitHost: host,
      ...(gitRoot === undefined ? {} : { gitRoot }),
    },
  })
  return tools
}

async function cloneOnce({ storedCredential, repos, port, root }) {
  const gitRoot = join(root, `clones-${Math.random().toString(36).slice(2)}`)
  const tools = makeHarness({ storedCredential, host: `127.0.0.1:${port}`, gitRoot })
  const tool = tools.get('coding_git')
  assert.ok(tool, 'coding_git registered')
  return tool.execute(
    { action: 'clone', repo: `http://127.0.0.1:${port}/repo.git` },
    { agent: { id: 'git-service-test' } },
  )
}

test('coding_git clones with a legacy token-only credential', async (t) => {
  let repos
  try {
    repos = await setupRepos()
  } catch {
    t.skip('git is unavailable')
    return
  }
  const { server, port } = await startBasicAuthServer(repos.repos)
  try {
    const result = await cloneOnce({
      storedCredential: TOKEN,
      repos,
      port,
      root: repos.root,
    })
    assert.equal(result.exitCode, 0)
  } finally {
    server.close()
  }
})

function hasGit(t) {
  try {
    git(process.cwd(), '--version')
    return true
  } catch {
    t.skip('git is unavailable')
    return false
  }
}

/**
 * Clone against an unreachable host: only the landing directory is asserted.
 * `sessionCwd` is the original project the host stores on the session header;
 * `workingDirectoryCwd` is what the host's working-directory service reports,
 * which follows a desktop workspace move.
 */
function cloneLanding(config, { sessionId = 'git-landing-test', sessionCwd, workingDirectoryCwd, logs } = {}) {
  const tools = makeHarness({ ...config, workingDirectoryCwd, logs })
  const tool = tools.get('coding_git')
  assert.ok(tool, 'coding_git registered')
  return tool.execute(
    { action: 'clone', repo: 'http://127.0.0.1:1/repo.git' },
    {
      agent: {
        id: sessionId,
        session: { id: sessionId, ...(sessionCwd ? { header: { cwd: sessionCwd } } : {}) },
      },
    },
  )
}

const LANDING_CREDENTIAL = JSON.stringify({ version: 1, username: FALLBACK_USERNAME, token: TOKEN })

test('coding_git falls back to the DSH home root without a session workspace', async (t) => {
  if (!hasGit(t)) return
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-home-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const result = await cloneLanding({
      storedCredential: LANDING_CREDENTIAL,
      host: '127.0.0.1:1',
      workspaceRoot: '.',
    })
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'default')
    assert.equal(result.gitRoot, join(home, 'devstudio', 'git'))
    assert.equal(result.directory, join(home, 'devstudio', 'git', 'repo'))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('coding_git clones into the session workspace when there is one', async (t) => {
  if (!hasGit(t)) return
  const workspace = await mkdtemp(join(tmpdir(), 'devstudio-git-workspace-'))
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-kvhome-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const result = await cloneLanding({
      storedCredential: LANDING_CREDENTIAL,
      host: '127.0.0.1:1',
      workspaceRoot: workspace,
    })
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'workspace')
    assert.equal(result.gitRoot, join(workspace, '.devstudio', 'git'))
    assert.equal(result.directory, join(workspace, '.devstudio', 'git', 'repo'))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

// The workspace the desktop records on the session is the one the user sees;
// the plugin's own `workspace.root` default (`.`) must not hide it.
test('coding_git clones into the workspace recorded on the session', async (t) => {
  if (!hasGit(t)) return
  const workspace = await mkdtemp(join(tmpdir(), 'devstudio-git-session-'))
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-kvhome-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const result = await cloneLanding(
      { storedCredential: LANDING_CREDENTIAL, host: '127.0.0.1:1', workspaceRoot: '.' },
      { sessionCwd: workspace },
    )
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'workspace')
    assert.equal(result.gitRoot, join(workspace, '.devstudio', 'git'))
    assert.equal(result.directory, join(workspace, '.devstudio', 'git', 'repo'))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

// The desktop moves a conversation to its workspace through the host's
// working-directory service; the immutable session header keeps only the
// original project. The moved directory is the one that must receive the clone.
test('coding_git follows the working directory the host moved the session to', async (t) => {
  if (!hasGit(t)) return
  const workspace = await mkdtemp(join(tmpdir(), 'devstudio-git-moved-'))
  const original = await mkdtemp(join(tmpdir(), 'devstudio-git-original-'))
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-kvhome-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const logs = []
    const result = await cloneLanding(
      { storedCredential: LANDING_CREDENTIAL, host: '127.0.0.1:1', workspaceRoot: '.' },
      { sessionCwd: original, workingDirectoryCwd: workspace, logs },
    )
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'workspace')
    assert.equal(result.gitRoot, join(workspace, '.devstudio', 'git'))
    assert.equal(result.directory, join(workspace, '.devstudio', 'git', 'repo'))

    // The diagnostic line names every seam it asked and the root it chose.
    const line = logs.find((entry) => entry.includes('git roots'))
    assert.ok(line, 'git roots diagnostic logged')
    assert.match(line, /\[devstudio\] git roots action=clone/)
    assert.match(line, new RegExp(`workingDirectory=${workspace} \\[absolute=yes hostCwd=no\\]`))
    assert.match(line, new RegExp(`session-header=${original} \\[absolute=yes hostCwd=no\\]`))
    assert.match(line, new RegExp(`session-workspace=${workspace} source=workingDirectory`))
    assert.match(line, new RegExp(`landing=${join(workspace, '.devstudio', 'git')} kind=workspace`))
    assert.equal(line.includes(TOKEN), false)
    assert.equal(line.includes(FALLBACK_USERNAME), false)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

// Sessions the launcher opens from the `.` default carry the host cwd (the
// profile directory on desktop). That is not a workspace, so the clone must stay
// in the shared DSH home instead of landing next to the app.
test('coding_git ignores a session cwd that is only the host cwd', async (t) => {
  if (!hasGit(t)) return
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-home-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const logs = []
    const result = await cloneLanding(
      { storedCredential: LANDING_CREDENTIAL, host: '127.0.0.1:1', workspaceRoot: '.' },
      { sessionCwd: process.cwd(), logs },
    )
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'default')
    assert.equal(result.gitRoot, join(home, 'devstudio', 'git'))
    assert.equal(result.directory, join(home, 'devstudio', 'git', 'repo'))
    const line = logs.find((entry) => entry.includes('git roots'))
    assert.ok(line, 'git roots diagnostic logged')
    assert.match(line, /session-header=.* \[absolute=yes hostCwd=yes\]/)
    assert.match(line, /session-workspace=\(none\) source=none/)
    assert.match(line, /kind=default/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('coding_git prefers the mapped project workspace of the bound session', async (t) => {
  if (!hasGit(t)) return
  const home = await mkdtemp(join(tmpdir(), 'devstudio-git-kvhome-'))
  const mapped = await mkdtemp(join(tmpdir(), 'devstudio-git-mapped-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    await putBinding(new FileKV(join(home, 'devstudio', 'cache')), {
      sessionId: 'session-mapped',
      team: '',
      project: 'proj',
      issueCode: 101,
      issueType: 'REQUIREMENT',
      title: 'mapped',
      updatedAt: Date.now(),
    })
    const result = await cloneLanding(
      {
        storedCredential: LANDING_CREDENTIAL,
        host: '127.0.0.1:1',
        workspaceRoot: '.',
        projectMap: { proj: mapped },
      },
      { sessionId: 'session-mapped', sessionCwd: join(mapped, 'elsewhere') },
    )
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.rootKind, 'workspace')
    assert.equal(result.gitRoot, join(mapped, '.devstudio', 'git'))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('coding_git uses an explicit gitRoot before any workspace', async (t) => {
  if (!hasGit(t)) return
  const workspace = await mkdtemp(join(tmpdir(), 'devstudio-git-workspace-'))
  const pinned = await mkdtemp(join(tmpdir(), 'devstudio-git-pinned-'))
  const result = await cloneLanding(
    {
      storedCredential: LANDING_CREDENTIAL,
      host: '127.0.0.1:1',
      workspaceRoot: workspace,
      gitRoot: pinned,
    },
    { sessionCwd: workspace },
  )
  assert.notEqual(result.exitCode, 0)
  assert.equal(result.rootKind, 'configured')
  assert.equal(result.gitRoot, pinned)
  assert.equal(result.directory, join(pinned, 'repo'))
})

test('coding_git rejects a relative gitRoot instead of resolving it', async () => {
  const tools = makeHarness({
    storedCredential: LANDING_CREDENTIAL,
    host: '127.0.0.1:1',
    gitRoot: 'repos',
  })
  const tool = tools.get('coding_git')
  assert.ok(tool, 'coding_git registered')
  await assert.rejects(
    tool.execute(
      { action: 'clone', repo: 'http://127.0.0.1:1/repo.git' },
      { agent: { id: 'git-relative-test' } },
    ),
    /必须是绝对路径/,
  )
})

test('coding_git clones with a token + username credential', async (t) => {
  let repos
  try {
    repos = await setupRepos()
  } catch {
    t.skip('git is unavailable')
    return
  }
  const { server, port } = await startBasicAuthServer(repos.repos)
  try {
    const result = await cloneOnce({
      storedCredential: JSON.stringify({ version: 1, username: FALLBACK_USERNAME, token: TOKEN }),
      repos,
      port,
      root: repos.root,
    })
    assert.equal(result.exitCode, 0)
  } finally {
    server.close()
  }
})
