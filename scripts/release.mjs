#!/usr/bin/env node
/**
 * One-shot release: bump versions, build, pack, checksum, install into a fresh
 * DSH_HOME and assert the installed plugin. No manual steps; any failure stops
 * with the failing stage and its (redacted) raw output, restores version files
 * and removes the partial tarball so the tree is not left half-released.
 *
 * Usage:
 *   npm run release -- 0.1.5
 *   npm run release -- 0.1.5 --out /tmp/release-check
 *
 * Environment:
 *   DSH_BIN  Optional path to the dsh executable. Defaults to `dsh` on PATH,
 *            then `~/dsh-runner/node_modules/.bin/dsh`.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:net'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '..')
const repoParent = resolve(repoRoot, '..')
const TOKEN_USERNAME_ESCAPED = '\\u4EE4\\u724C\\u7528\\u6237\\u540D' // 令牌用户名
const VERSION_FILES = [
  'package.json',
  'package-lock.json',
  'src/config.ts',
  'docs/INSTALL.md',
  'docs/INSTALL-DESKTOP.md',
  'docs/MOCK-REAL.md',
]
const FORBIDDEN_SECRET_PATTERNS = [
  /secret-token/,
  /probe-token-value/,
  /ghp_[A-Za-z0-9]{20,}/,
  /Authorization:\s*Basic\s+[A-Za-z0-9+/=]{8,}/,
  /Bearer\s+[A-Za-z0-9._-]{20,}/,
]
const LOCAL_PATH_PATTERN =
  /\/Users\/[A-Za-z0-9._-]+\/(Desktop|Downloads|Documents|Projects|workspace)\//

const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const outArg = outIndex >= 0 ? args[outIndex + 1] : undefined
const version = args.find((arg) => !arg.startsWith('--') && arg !== outArg)

const tempDirs = []
const createdArtifacts = []
let server
let originals

main().catch(async (error) => {
  console.error('')
  console.error(`✗ 发布失败：${error.stage ?? '未知阶段'}`)
  if (error.message) console.error(redact(String(error.message)))
  if (error.output) {
    console.error('--- 原始输出（已脱敏） ---')
    console.error(tail(redact(error.output), 60))
    console.error('--- 输出结束 ---')
  }
  await restoreVersions()
  await removeArtifacts()
  await cleanup()
  process.exitCode = 1
})

async function main() {
  if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    console.error('用法：npm run release -- <版本号> [--out <目录>]')
    console.error('示例：npm run release -- 0.1.5')
    process.exitCode = 1
    return
  }
  if (outIndex >= 0 && !outArg) {
    console.error('✗ --out 需要一个输出目录')
    process.exitCode = 1
    return
  }

  const releaseDir = outArg ? resolve(outArg) : join(repoParent, 'release')
  const tgzPath = join(releaseDir, `devstudio-dsh-coding-${version}.tgz`)
  const shaPath = `${tgzPath}.sha256`
  if (existsSync(tgzPath) || existsSync(shaPath)) {
    console.error(`✗ 发布失败：包或校验文件已存在，拒绝覆盖：${existsSync(tgzPath) ? tgzPath : shaPath}`)
    process.exitCode = 1
    return
  }

  const dsh = await stage('定位 dsh', () => locateDsh())
  const previousVersion = await readVersion()
  console.log(`发布 @devstudio/dsh-coding ${version}（当前 ${previousVersion}）`)

  const staged = await stage('同步版本号', () => syncVersions(version, previousVersion))

  await stage('构建产物', async () => {
    await run('npm', ['run', 'build'], { cwd: repoRoot })
  })
  // Read the expected default from the built artifact instead of restating it,
  // so the release assertion follows the single source in src/defaults.ts.
  const { DEFAULT_GATEWAY: EXPECTED_GATEWAY } = await import(
    pathToFileURL(join(repoRoot, 'lib/index.js')).href
  )

  await stage('准备暂存目录', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'devstudio-release-stage-'))
    tempDirs.push(dir)
    await mkdir(join(dir, 'lib'), { recursive: true })
    await copyFile(join(repoRoot, 'lib/index.js'), join(dir, 'lib/index.js'))
    await copyFile(join(repoRoot, 'lib/client.js'), join(dir, 'lib/client.js'))
    for (const entry of ['docs', 'locale', 'prompts']) {
      await copyTree(join(repoRoot, entry), join(dir, entry))
    }
    for (const file of ['cordis.patch.yml', 'README.md']) {
      await copyFile(join(repoRoot, file), join(dir, file))
    }
    await writeFile(join(dir, 'package.json'), await stagingManifest(version), 'utf8')
    await writeFile(join(dir, 'tools-check.mjs'), toolsCheckSource(), 'utf8')
    staged.dir = dir
  })

  await stage('检查包内容', async () => {
    const problems = await inspectStaging(staged.dir)
    if (problems.length > 0) throw new Error(problems.join('\n'))
  })

  await stage('打包 tarball', async () => {
    await mkdir(releaseDir, { recursive: true })
    const result = await run('npm', ['pack', '--pack-destination', releaseDir], {
      cwd: staged.dir,
    })
    if (!existsSync(tgzPath)) {
      throw Object.assign(new Error(`npm pack 未生成预期文件：${tgzPath}`), {
        output: result.stdout,
      })
    }
  })
  createdArtifacts.push(tgzPath)

  await stage('生成 SHA-256', async () => {
    staged.sha = await hashFile(tgzPath)
    const display = relative(repoParent, tgzPath) || tgzPath
    await writeFile(shaPath, `${staged.sha}  ${display}\n`, 'utf8')
    createdArtifacts.push(shaPath)
  })

  await stage('校验 tarball 文件清单', async () => {
    const listing = await run('tar', ['-tzf', tgzPath], { cwd: repoRoot })
    const problems = inspectTarball(listing.stdout)
    if (problems.length > 0) throw new Error(problems.join('\n'))
    staged.files = listing.stdout.trim().split('\n').filter(Boolean).length
  })

  const checks = []
  await stage('全新 DSH_HOME 安装', async () => {
    const home = await mkdtemp(join(tmpdir(), 'devstudio-release-home-'))
    tempDirs.push(home)
    staged.home = home
    staged.profile = `release-${version.replace(/[^0-9A-Za-z-]/g, '-')}`
    const env = dshEnv(dsh, home)
    await run(
      dsh.bin,
      ['--profile', staged.profile, '--from-default-profile', 'web', '--dump-config'],
      { cwd: home, env },
    )
    await run(dsh.bin, ['plugin', '--profile', staged.profile, 'add', tgzPath], {
      cwd: home,
      env,
    })
  })

  try {
    await stage('启动 DSH 并执行断言', async () => {
      const port = await freePort()
      const logPath = join(staged.home, 'dsh-web.log')
      const env = dshEnv(dsh, staged.home)
      server = spawn(dsh.bin, ['--profile', staged.profile, '--no-open', '--port', String(port)], {
        cwd: staged.home,
        env,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let log = ''
      server.stdout.on('data', (chunk) => {
        log += String(chunk)
      })
      server.stderr.on('data', (chunk) => {
        log += String(chunk)
      })
      server.on('error', (error) => {
        log += `\nspawn error: ${error.message}\n`
      })

      const token = await waitForToken(() => log, logPath)
      const cookie = await exchangeCookie(port, token)
      const base = `http://127.0.0.1:${port}`
      const installed = join(
        staged.home,
        'profiles',
        staged.profile,
        'node_modules',
        '@devstudio',
        'dsh-coding',
      )
      const indexText = await readFile(join(installed, 'lib/index.js'), 'utf8')
      const clientText = await readFile(join(installed, 'lib/client.js'), 'utf8')

      checks.push(await check('插件加载日志版本', async () => {
        assert(log.includes(`plugin loaded v${version}`), `启动日志中没有 plugin loaded v${version}`)
      }))

      checks.push(await check('health 正常且版本一致', async () => {
        const body = await getJson(`${base}/devstudio/api/health`, cookie)
        assert(body?.data?.ok === true, 'health.data.ok 不为 true')
        assert(body?.data?.version === version, `health 版本为 ${body?.data?.version}`)
      }))

      checks.push(await check('配置页默认网关与令牌用户名字段', async () => {
        assert(clientText.includes(EXPECTED_GATEWAY), '安装后的 client 产物缺少默认网关值')
        assert(
          clientText.includes(TOKEN_USERNAME_ESCAPED),
          '安装后的 client 产物缺少「令牌用户名」字段',
        )
      }))

      checks.push(await check('coding_open_api 与 coding_git 已注册', async () => {
        const result = await run(process.execPath, [join(staged.dir, 'tools-check.mjs')], {
          cwd: staged.dir,
          env: { ...process.env, DEVSTUDIO_PLUGIN_DIR: installed },
        })
        const line = result.stdout.trim().split('\n').filter(Boolean).pop() ?? ''
        const parsed = JSON.parse(line)
        assert(parsed.tools.includes('coding_open_api'), '未注册 coding_open_api')
        assert(parsed.tools.includes('coding_git'), '未注册 coding_git')
        assert(parsed.version === version, `默认版本为 ${parsed.version}`)
        assert(parsed.gateway === EXPECTED_GATEWAY, `默认网关为 ${parsed.gateway}`)
      }))

      checks.push(await check('/api/skills 注册诊断结构', async () => {
        const body = await getJson(`${base}/devstudio/api/skills`, cookie)
        const registration = body?.data?.registration
        assert(registration && typeof registration === 'object', '缺少 registration')
        assert(typeof registration.provider === 'boolean', 'registration.provider 不是布尔值')
        assert(
          registration.runtime === null || typeof registration.runtime === 'object',
          'registration.runtime 结构异常',
        )
        assert(Array.isArray(body?.data?.skills), 'skills 不是数组')
      }))

      checks.push(await check('yaml 已打进服务端产物', async () => {
        assert(indexText.includes('YAMLParseError'), '服务端产物未包含 yaml 解析器')
        assert(!indexText.includes('require("yaml")'), '服务端产物仍在外部 require("yaml")')
      }))

      const failed = checks.filter((item) => !item.ok)
      if (failed.length > 0) {
        throw new Error(
          checks
            .map((item) => `${item.ok ? 'PASS' : 'FAIL'} ${item.name}${item.detail ? `：${item.detail}` : ''}`)
            .join('\n'),
        )
      }
    })
  } finally {
    await stopServer()
  }

  const size = (await stat(tgzPath)).size
  console.log('')
  console.log('断言结果：')
  for (const item of checks) {
    console.log(`  ${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
  }
  console.log('')
  console.log(`包路径：${tgzPath}`)
  console.log(`包大小：${size} 字节（${(size / 1000).toFixed(1)} kB，${staged.files} 个文件）`)
  console.log(`SHA-256：${staged.sha}`)
  console.log(`校验文件：${shaPath}`)

  await cleanup()
}

/** Run one stage; attach its name for the failure report. */
async function stage(name, fn) {
  process.stdout.write(`→ ${name} … `)
  try {
    const value = await fn()
    process.stdout.write('ok\n')
    return value
  } catch (error) {
    process.stdout.write('failed\n')
    if (!error.stage) error.stage = name
    throw error
  }
}

async function check(name, fn) {
  try {
    await fn()
    return { name, ok: true }
  } catch (error) {
    const detail = [String(error?.message ?? error), error?.output ? tail(redact(error.output), 8) : '']
      .filter(Boolean)
      .join('；')
    return { name, ok: false, detail }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function syncVersions(nextVersion, previousVersion) {
  originals = new Map()
  const staged = { dir: undefined }
  if (nextVersion === previousVersion) return staged
  for (const file of VERSION_FILES) {
    const path = join(repoRoot, file)
    const text = await readFile(path, 'utf8')
    originals.set(path, text)
    await writeFile(path, text.split(previousVersion).join(nextVersion), 'utf8')
  }
  const manifest = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8'))
  if (manifest.version !== nextVersion) {
    throw new Error(`package.json 版本同步失败：${manifest.version}`)
  }
  return staged
}

async function restoreVersions() {
  if (!originals) return
  for (const [path, text] of originals) {
    await writeFile(path, text, 'utf8').catch(() => undefined)
  }
  originals = undefined
  console.error('已恢复版本号相关文件。')
}

async function removeArtifacts() {
  for (const path of createdArtifacts.splice(0)) {
    await rm(path, { force: true }).catch(() => undefined)
  }
}

async function readVersion() {
  const manifest = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8'))
  return String(manifest.version)
}

async function stagingManifest(nextVersion) {
  const manifest = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8'))
  delete manifest.private
  delete manifest.scripts
  delete manifest.devDependencies
  delete manifest.dependencies
  manifest.version = nextVersion
  return `${JSON.stringify(manifest, null, 2)}\n`
}

function toolsCheckSource() {
  return `import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const plugin = process.env.DEVSTUDIO_PLUGIN_DIR
const { apply, normalizeConfig } = await import(pathToFileURL(join(plugin, 'lib/index.js')).href)
const tools = new Map()
const ctx = {
  get: (name) => (name === 'logger' ? { info() {}, warn() {}, error() {} } : undefined),
  effect: () => {},
  on: () => {},
  emit: () => {},
  parallel: async () => [],
  tools: { register: (definition) => tools.set(definition.name, definition) },
  webServer: { register: () => () => {} },
  skills: {
    registerProvider: () => () => {},
    snapshot: async () => ({ skills: [], complete: true }),
  },
}
apply(ctx, { workspace: { root: await mkdtemp(join(tmpdir(), 'devstudio-tools-')) } })
const config = normalizeConfig({})
console.log(JSON.stringify({ tools: [...tools.keys()], version: config.version, gateway: config.coding.gateway }))
`
}

async function inspectStaging(dir) {
  const problems = []
  const files = await listFiles(dir)
  for (const file of files) {
    const rel = relative(dir, file)
    if (rel.split(sep).includes('node_modules')) problems.push(`包含 node_modules：${rel}`)
    if (rel.startsWith('skills/')) problems.push(`包含示例 skill：${rel}`)
    if (rel.endsWith('.map')) problems.push(`包含 .map：${rel}`)
  }
  const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  if (manifest.dependencies && Object.keys(manifest.dependencies).length > 0) {
    problems.push('package.json 仍声明 dependencies')
  }
  if ((manifest.files ?? []).includes('skills')) problems.push('manifest files 仍包含 skills')
  for (const file of files) {
    if (file.endsWith('.tgz') || file.endsWith('tools-check.mjs')) continue
    const text = await readFile(file, 'utf8').catch(() => undefined)
    if (text === undefined) continue
    if (LOCAL_PATH_PATTERN.test(text)) {
      problems.push(`包含本机绝对路径：${relative(dir, file)}`)
    }
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      if (pattern.test(text)) {
        problems.push(`可能包含凭据内容：${relative(dir, file)}（${pattern}）`)
      }
    }
  }
  return problems
}

function inspectTarball(listing) {
  const problems = []
  for (const raw of listing.trim().split('\n').filter(Boolean)) {
    if (!raw.startsWith('package/')) problems.push(`异常条目：${raw}`)
    if (/\/skills\//.test(raw) || raw === 'package/skills') problems.push(`包含 skills：${raw}`)
    if (raw.endsWith('.map')) problems.push(`包含 .map：${raw}`)
    if (raw.includes('node_modules')) problems.push(`包含 node_modules：${raw}`)
  }
  return problems
}

async function listFiles(dir) {
  const result = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) result.push(...(await listFiles(path)))
    else result.push(path)
  }
  return result
}

async function copyTree(from, to) {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) await copyTree(source, target)
    else await copyFile(source, target)
  }
}

async function locateDsh() {
  const candidates = [
    process.env.DSH_BIN,
    'dsh',
    join(homedir(), 'dsh-runner/node_modules/.bin/dsh'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const result = await run(candidate, ['--version'], { cwd: repoRoot })
      return { bin: candidate, version: result.stdout.trim(), dir: dirname(candidate) }
    } catch {
      // try next candidate
    }
  }
  throw new Error('找不到 dsh 可执行文件；请设置 DSH_BIN 或把 dsh 加入 PATH')
}

function dshEnv(dsh, home) {
  const pathParts = [
    dsh.dir,
    join(homedir(), 'dsh-runner/node_modules/.bin'),
    process.env.PATH ?? '',
  ].filter(Boolean)
  return { ...process.env, DSH_HOME: home, PATH: pathParts.join(':') }
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolvePort(port))
    })
  })
}

async function waitForToken(readLog, logPath) {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const log = readLog()
    const match = log.match(/dsh web: http:\/\/127\.0\.0\.1:\d+\/\?token=([A-Za-z0-9_-]+)/)
    if (match) return match[1]
    await writeFile(logPath, redact(log), 'utf8').catch(() => undefined)
    await sleep(200)
  }
  throw new Error('等待 dsh web 启动超时（90s）')
}

async function exchangeCookie(port, token) {
  const response = await fetch(`http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`, {
    redirect: 'manual',
  })
  const cookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean)
  const cookie = cookies.map((value) => String(value).split(';')[0]).join('; ')
  assert(response.status >= 300 && response.status < 400, `令牌交换返回 ${response.status}`)
  assert(cookie.length > 0, '令牌交换未返回会话 Cookie')
  return cookie
}

async function getJson(url, cookie) {
  const response = await fetch(url, { headers: { cookie, accept: 'application/json' } })
  assert(response.ok, `${url} 返回 ${response.status}`)
  return response.json()
}

async function hashFile(path) {
  const data = await readFile(path)
  return createHash('sha256').update(data).digest('hex')
}

function run(command, args, options = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', (error) => {
      rejectRun(
        Object.assign(new Error(`${command} 启动失败：${error.message}`), {
          output: `${stdout}${stderr}`,
        }),
      )
    })
    child.on('close', (code) => {
      const output = `${stdout}${stderr}`
      if (code === 0) resolveRun({ stdout, stderr })
      else {
        rejectRun(
          Object.assign(new Error(`${command} ${args.join(' ')} 退出码 ${code}`), { output }),
        )
      }
    })
  })
}

async function stopServer() {
  if (!server) return
  const child = server
  server = undefined
  try {
    if (child.pid) process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  await Promise.race([
    new Promise((resolveExit) => child.once('exit', resolveExit)),
    sleep(3000),
  ])
  try {
    if (child.pid) process.kill(-child.pid, 'SIGKILL')
  } catch {
    // already gone
  }
}

async function cleanup() {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function redact(text) {
  return String(text)
    .replace(/token=[A-Za-z0-9_-]+/g, 'token=***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer ***')
    .replace(/Authorization:\s*Basic\s+[A-Za-z0-9+/=]+/gi, 'Authorization: Basic ***')
}

function tail(text, lines) {
  return text.split('\n').slice(-lines).join('\n')
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}
