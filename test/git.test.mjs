import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GitRunner, normalizeConfig, redactGitOutput, resolveGitRoots } from '../lib/index.js'

const USERNAME = 'alice'
const TOKEN = 'secret-token'
const BASIC = `Basic ${Buffer.from(`${USERNAME}:${TOKEN}`).toString('base64')}`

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
        REMOTE_USER: USERNAME,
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
  const port = server.address().port
  return { server, port }
}

async function setupRepos() {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-git-test-'))
  const work = join(root, 'work')
  const repos = join(root, 'repos')
  const clones = join(root, 'clones')
  git(root, 'init', '-q', work)
  git(work, 'config', 'user.email', 'test@example.com')
  git(work, 'config', 'user.name', 'Test')
  await writeFile(join(work, 'README.md'), 'one\n')
  git(work, 'add', '.')
  git(work, 'commit', '-q', '-m', 'first')
  git(root, 'init', '--bare', '-q', join(repos, 'repo.git'))
  git(work, 'push', '-q', join(repos, 'repo.git'), 'HEAD:master')
  git(join(repos, 'repo.git'), 'symbolic-ref', 'HEAD', 'refs/heads/master')
  return { root, work, repos, clones, bare: join(repos, 'repo.git') }
}

test('AUTH_REQUIRED reports the credential reference and the fields that were read', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devstudio-git-diag-'))
  const run = (credential) =>
    new GitRunner({
      roots: [{ kind: 'default', path: root }],
      host: 'git.example.test',
      credential: async () => credential,
    }).run({ action: 'ls-remote', repo: 'http://git.example.test/repo.git' })

  await assert.rejects(
    () => run({ ref: 'CODING_ACCESS_TOKEN', source: 'file', token: 'super-secret-value-123' }),
    (error) => {
      assert.match(error.message, /凭据引用 CODING_ACCESS_TOKEN/)
      assert.match(error.message, /已读取字段 token（来源 file）/)
      assert.match(error.message, /未配置令牌用户名（缺少字段 username）/)
      assert.doesNotMatch(error.message, /super-secret-value-123/)
      return true
    },
  )
  await assert.rejects(
    () => run({ ref: 'CODING_ACCESS_TOKEN', source: 'env', username: 'alice' }),
    /凭据引用 CODING_ACCESS_TOKEN 已读取字段 username（来源 env），未配置访问令牌（缺少字段 token）/,
  )
  await assert.rejects(
    () => run({ ref: 'CODING_ACCESS_TOKEN', source: 'file' }),
    /凭据引用 CODING_ACCESS_TOKEN 未配置（来源 file）：未配置令牌用户名（缺少字段 username）、未配置访问令牌（缺少字段 token）/,
  )
  await assert.rejects(() => run({ ref: 'CODING_ACCESS_TOKEN', error: 'boom' }), /读取失败：boom/)
})

test('coding_git clones and pulls without writing credentials', async (t) => {
  let repos
  try {
    repos = await setupRepos()
  } catch {
    t.skip('git is unavailable')
    return
  }
  const { server, port } = await startBasicAuthServer(repos.repos)
  const runner = new GitRunner({
    roots: [{ kind: 'default', path: repos.clones }],
    host: `127.0.0.1:${port}`,
    credential: async () => ({ username: USERNAME, token: TOKEN }),
  })
  try {
    const url = `http://127.0.0.1:${port}/repo.git`
    const listed = await runner.run({ action: 'ls-remote', repo: url })
    assert.equal(listed.exitCode, 0)
    assert.equal(listed.repo, 'repo')
    assert.equal(listed.url, url)
    assert.equal(listed.gitRoot, repos.clones)
    assert.equal(listed.rootKind, 'default')
    assert.equal('directory' in listed, false)
    assert.match(listed.stdout, /master/)
    assert.equal(listed.stdout.includes(TOKEN), false)

    const cloned = await runner.run({ action: 'clone', repo: url })
    assert.equal(cloned.exitCode, 0)
    assert.equal(cloned.repo, 'repo')
    assert.equal(cloned.url, url)
    assert.equal(cloned.directory, join(repos.clones, 'repo'))
    assert.equal(cloned.gitRoot, repos.clones)
    assert.equal(cloned.rootKind, 'default')
    assert.equal(cloned.stdout.includes(TOKEN), false)
    assert.equal(cloned.stderr.includes(TOKEN), false)

    const directory = join(repos.clones, 'repo')
    assert.equal(git(directory, 'remote', 'get-url', 'origin').trim(), url)
    const config = await readFile(join(directory, '.git', 'config'), 'utf8')
    assert.equal(config.includes(TOKEN), false)
    assert.equal(config.includes('Authorization'), false)

    await writeFile(join(repos.work, 'README.md'), 'one\ntwo\n')
    git(repos.work, 'commit', '-qam', 'second')
    git(repos.work, 'push', '-q', repos.bare, 'HEAD:master')

    const fetched = await runner.run({ action: 'fetch', repo: 'repo' })
    assert.equal(fetched.exitCode, 0)
    const pulled = await runner.run({ action: 'pull', repo: 'repo' })
    assert.equal(pulled.exitCode, 0)
    assert.match(await readFile(join(directory, 'README.md'), 'utf8'), /two/)

    // fetch/pull locate the clone by name even when it is not in the first root.
    const locator = new GitRunner({
      roots: [
        { kind: 'workspace', path: join(repos.root, 'empty-workspace', '.devstudio', 'git') },
        { kind: 'default', path: repos.clones },
      ],
      host: `127.0.0.1:${port}`,
      credential: async () => ({ username: USERNAME, token: TOKEN }),
    })
    const located = await locator.run({ action: 'fetch', repo: 'repo' })
    assert.equal(located.exitCode, 0)
    assert.equal(located.directory, directory)
    assert.equal(located.gitRoot, repos.clones)
    assert.equal(located.rootKind, 'default')
    await assert.rejects(
      locator.run({ action: 'fetch', repo: 'missing' }),
      /尚未 clone；已查找/,
    )

    await assert.rejects(
      runner.run({ action: 'fetch', repo: '../escaped' }),
      /单级仓库名|越界/,
    )
    await assert.rejects(
      runner.run({ action: 'clone', repo: 'http://127.0.0.1:1/repo.git' }),
      /Git 主机/,
    )
    await assert.rejects(
      runner.run({
        action: 'clone',
        repo: `http://${USERNAME}:${TOKEN}@127.0.0.1:${port}/repo.git`,
      }),
      /不能包含用户名或令牌/,
    )
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('git output redaction removes tokens and URL userinfo', () => {
  const text = `https://${USERNAME}:${TOKEN}@example.test/x ${TOKEN} ${BASIC}`
  const redacted = redactGitOutput(text, [TOKEN, BASIC, `${USERNAME}:${TOKEN}`])
  assert.equal(redacted.includes(TOKEN), false)
  assert.equal(redacted.includes(BASIC), false)
  assert.match(redacted, /https:\/\/\*\*\*@example\.test/)
})

test('clone roots prefer the session workspace, then the user directory, unless gitRoot is set', () => {
  const home = join(tmpdir(), 'devstudio-dsh-home')
  const workspace = join(tmpdir(), 'devstudio-workspace')
  const absolute = join(tmpdir(), 'abs-clones')
  const other = join(tmpdir(), 'other-project')

  assert.deepEqual(resolveGitRoots(normalizeConfig({}), { home }), [
    { kind: 'default', path: join(home, 'devstudio', 'git') },
  ])
  assert.deepEqual(resolveGitRoots(normalizeConfig({}), { home, workspaceRoot: workspace }), [
    { kind: 'workspace', path: join(workspace, '.devstudio', 'git') },
    { kind: 'default', path: join(home, 'devstudio', 'git') },
  ])
  // An explicit absolute gitRoot beats every workspace.
  assert.deepEqual(
    resolveGitRoots(normalizeConfig({ coding: { gitRoot: absolute } }), { home, workspaceRoot: workspace }),
    [{ kind: 'configured', path: absolute }],
  )
  // Relative values are rejected instead of being resolved against a base.
  assert.throws(
    () => resolveGitRoots(normalizeConfig({ coding: { gitRoot: 'repos' } }), { home, workspaceRoot: workspace }),
    /必须是绝对路径/,
  )
  // Other project workspaces are appended for lookup only.
  assert.deepEqual(
    resolveGitRoots(normalizeConfig({}), { home, workspaceRoot: workspace, otherWorkspaces: [other] })[2],
    { kind: 'workspace', path: join(other, '.devstudio', 'git') },
  )
})
