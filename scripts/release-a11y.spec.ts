/** The local DSH A11y release orchestrator recovers a cache from trusted GitHub metadata. */

import { spawn } from 'node:child_process'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const VERSION = '9.9.9'
const OLD_VERSION = '9.9.8'
const RELEASE_SCRIPT = fileURLToPath(new URL('./release-a11y.ps1', import.meta.url))
const FEED_SCRIPT = fileURLToPath(new URL('../apps/desktop/scripts/a11y-feed.ts', import.meta.url))
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

interface Fixture {
  root: string
  repo: string
  head: string
  artifactDir: string
  artifactHash: string
  artifactSize: number
  installerName: string
  stateDir: string
  localAppData: string
  scenarioPath: string
  notesPath: string
  privateKey: string
  env: NodeJS.ProcessEnv
}

interface Scenario {
  runs: { databaseId: number; headSha: string; status: string; conclusion: string; url: string }[]
  release: {
    tagName: string
    targetCommitish: string
    isDraft: boolean
    isPrerelease: boolean
    url: string
    assets: { name: string; size: number; digest: string }[]
  } | null
  artifactDir: string
  releaseAssetDir: string
  feed: { version: string; sequence: number; sha256: string }
  releaseCreateFailuresRemaining?: number
  feedFailuresRemaining?: number
}

interface Call {
  kind: 'gh' | 'node'
  args: string[]
}

function runProcess(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const result = spawnSync(command, args, { cwd: options.cwd, env: options.env, encoding: 'utf8', timeout: 60_000 })
  if (result.error !== undefined) throw result.error
  return result
}

const FAKE_GH = String.raw`
const fs = require('node:fs')
const crypto = require('node:crypto')
const path = require('node:path')
const scenarioPath = process.env.DSH_A11Y_TEST_SCENARIO
const args = process.argv.slice(2)
fs.appendFileSync(scenarioPath + '.calls.jsonl', JSON.stringify({ kind: 'gh', args }) + '\n')
const read = () => JSON.parse(fs.readFileSync(scenarioPath, 'utf8'))
const save = value => fs.writeFileSync(scenarioPath, JSON.stringify(value, null, 2))
const fail = message => { console.error(message); process.exit(1) }
const out = value => { console.log(JSON.stringify(value)); process.exit(0) }
const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1] }
const consume = key => {
  const value = read()
  if ((value[key] ?? 0) < 1) return false
  value[key] -= 1
  save(value)
  return true
}
const [group, action] = args
if (group === 'auth' && action === 'status') process.exit(0)
if (group === 'workflow' && action === 'run') fail('unexpected workflow dispatch')
if (group === 'run' && action === 'list') out(read().runs ?? [])
if (group === 'run' && action === 'view') {
  const run = (read().runs ?? []).find(candidate => String(candidate.databaseId) === String(args[2]))
  if (run === undefined) fail('run not found')
  out(run)
}
if (group === 'run' && action === 'download') {
  const value = read()
  if (!(value.runs ?? []).some(candidate => String(candidate.databaseId) === String(args[2]))) fail('run not found')
  if (consume('runDownloadFailuresRemaining')) fail('simulated workflow artifact download failure')
  const directory = option('--dir')
  fs.mkdirSync(directory, { recursive: true })
  for (const name of fs.readdirSync(value.artifactDir)) {
    fs.copyFileSync(path.join(value.artifactDir, name), path.join(directory, name))
  }
  process.exit(0)
}
if (group === 'release' && action === 'list') {
  const release = read().release
  out(release === null ? [] : [{ tagName: release.tagName }])
}
if (group === 'release' && action === 'view') {
  const release = read().release
  if (release === null) fail('release not found')
  out(release)
}
if (group === 'release' && action === 'create') {
  const value = read()
  if (value.release !== null) fail('release already exists')
  if (consume('releaseCreateFailuresRemaining')) fail('simulated release creation failure')
  const installer = args[3]
  const bytes = fs.readFileSync(installer)
  const digest = crypto.createHash('sha256').update(bytes).digest('hex')
  value.release = {
    tagName: args[2],
    targetCommitish: option('--target'),
    isDraft: false,
    isPrerelease: false,
    url: 'https://example.invalid/releases/' + args[2],
    assets: [{ name: path.basename(installer), size: bytes.length, digest: 'sha256:' + digest }],
  }
  save(value)
  console.log(value.release.url)
  process.exit(0)
}
if (group === 'release' && action === 'download') {
  const value = read()
  if (consume('releaseDownloadFailuresRemaining')) fail('simulated release asset download failure')
  const directory = option('--dir')
  const pattern = option('--pattern')
  fs.mkdirSync(directory, { recursive: true })
  const source = value.releaseAssetDir ?? value.artifactDir
  for (const name of fs.readdirSync(source)) {
    if (pattern === undefined || name === pattern) fs.copyFileSync(path.join(source, name), path.join(directory, name))
  }
  process.exit(0)
}
fail('unhandled fake gh call: ' + JSON.stringify(args))
`

const FAKE_NODE = String.raw`
const fs = require('node:fs')
const crypto = require('node:crypto')
const scenarioPath = process.env.DSH_A11Y_TEST_SCENARIO
const args = process.argv.slice(2)
fs.appendFileSync(scenarioPath + '.calls.jsonl', JSON.stringify({ kind: 'node', args }) + '\n')
const read = () => JSON.parse(fs.readFileSync(scenarioPath, 'utf8'))
const save = value => fs.writeFileSync(scenarioPath, JSON.stringify(value, null, 2))
const fail = message => { console.error(message); process.exit(1) }
const index = args.findIndex(value => value.endsWith('verify-public.mts') || value.endsWith('a11y-feed.ts'))
if (index < 0) fail('unexpected fake node call: ' + JSON.stringify(args))
const script = args[index]
if (script.endsWith('verify-public.mts')) {
  const mode = args[index + 1]
  const version = args[index + 4]
  const hash = args[index + 5]
  const feed = read().feed
  if (mode === 'status') {
    if (feed.version !== version) {
      console.log(JSON.stringify({ state: 'not-published', version: feed.version, sequence: feed.sequence }))
      process.exit(0)
    }
    if (feed.sha256 !== hash) {
      console.error('simulated published feed hash mismatch')
      process.exit(3)
    }
    console.log(JSON.stringify({ state: 'published', version, sequence: feed.sequence }))
    process.exit(0)
  }
  if (mode === 'verify') {
    if (feed.version !== version || feed.sha256 !== hash) fail('simulated public verification failure')
    console.log(JSON.stringify({ state: 'verified', version, sequence: feed.sequence, sha256: hash, size: 0 }))
    process.exit(0)
  }
  fail('unexpected verifier mode')
}
if (script.endsWith('a11y-feed.ts')) {
  const option = name => { const at = args.indexOf(name, index); return at < 0 ? undefined : args[at + 1] }
  const value = read()
  if ((value.feedFailuresRemaining ?? 0) > 0) {
    value.feedFailuresRemaining -= 1
    save(value)
    fail('simulated signed-feed publish failure')
  }
  const version = option('--version')
  if (value.feed.version === version) fail('fake feed refuses a duplicate version')
  const hash = crypto.createHash('sha256').update(fs.readFileSync(option('--installer'))).digest('hex')
  value.feed = { version, sequence: value.feed.sequence + 1, sha256: hash }
  save(value)
  console.log('fake feed published')
  process.exit(0)
}
fail('unexpected fake node call')
`

function bashQuoted(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

function writeFakeCommands(bin: string): void {
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gh.cjs'), FAKE_GH)
  writeFileSync(join(bin, 'node-fake.cjs'), FAKE_NODE)
  writeFileSync(join(bin, 'gh.cmd'), `@echo off\r\n${bashQuoted(process.execPath)} ${bashQuoted(join(bin, 'gh.cjs'))} %*\r\n`)
  writeFileSync(join(bin, 'node.cmd'), `@echo off\r\n${bashQuoted(process.execPath)} ${bashQuoted(join(bin, 'node-fake.cjs'))} %*\r\n`)
}

function readScenario(fixture: Fixture): Scenario {
  return JSON.parse(readFileSync(fixture.scenarioPath, 'utf8')) as Scenario
}

function writeScenario(fixture: Fixture, scenario: Scenario): void {
  writeFileSync(fixture.scenarioPath, JSON.stringify(scenario, null, 2))
}

function readCalls(fixture: Fixture): Call[] {
  const path = `${fixture.scenarioPath}.calls.jsonl`
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as Call)
}

function createFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'dsh-a11y-release-spec-'))
  roots.push(root)
  const repo = join(root, 'repo')
  mkdirSync(join(repo, 'scripts'), { recursive: true })
  copyFileSync(RELEASE_SCRIPT, join(repo, 'scripts', 'release-a11y.ps1'))
  writeFileSync(join(repo, 'package.json'), `${JSON.stringify({ name: 'a11y-release-fixture', version: VERSION, private: true }, null, 2)}\n`)

  const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'empty.gitconfig') }
  writeFileSync(join(root, 'empty.gitconfig'), '')
  const git = (args: string[]) => {
    const result = runProcess('git', ['-C', repo, ...args], { env: gitEnv })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
    return result.stdout.trim()
  }
  git(['init', '-b', 'main'])
  git(['config', 'user.name', 'Release Spec'])
  git(['config', 'user.email', 'release-spec@example.invalid'])
  git(['add', '.'])
  git(['commit', '-m', 'fixture'])
  const origin = join(root, 'origin.git')
  const bare = runProcess('git', ['init', '--bare', origin], { env: gitEnv })
  if (bare.status !== 0) throw new Error(bare.stderr)
  git(['remote', 'add', 'origin', origin])
  git(['push', '--quiet', '-u', 'origin', 'main'])
  const head = git(['rev-parse', 'HEAD'])

  const installerName = `dsh-a11y-${VERSION}-win-x64-unsigned.exe`
  const artifactDir = join(root, 'artifact')
  mkdirSync(artifactDir)
  const bytes = Buffer.from(`fixture installer ${VERSION} ${head}\n`)
  writeFileSync(join(artifactDir, installerName), bytes)
  const artifactHash = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(artifactDir, 'SHA256SUMS.txt'), `${artifactHash}  ${installerName}\n`)
  writeFileSync(join(artifactDir, 'dsh-a11y-artifact.json'), JSON.stringify({
    schemaVersion: 1, version: VERSION, commit: head, installer: installerName, sha256: artifactHash,
  }))

  const localAppData = join(root, 'local-app-data')
  mkdirSync(localAppData)
  const notesPath = join(root, 'release-notes.md')
  writeFileSync(notesPath, `# DSH A11y ${VERSION}\n\nTest release notes.\n`)
  const privateKey = join(root, 'signing', 'update-ed25519.pem')
  mkdirSync(dirname(privateKey), { recursive: true })
  writeFileSync(privateKey, 'not-a-real-key\n')
  const bin = join(root, 'bin')
  const scenarioPath = join(root, 'scenario.json')
  writeFakeCommands(bin)

  const fixture: Fixture = {
    root, repo, head, artifactDir, artifactHash, artifactSize: bytes.length, installerName,
    stateDir: join(root, 'state'), localAppData, scenarioPath, notesPath, privateKey,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      LOCALAPPDATA: localAppData,
      DSH_A11Y_TEST_SCENARIO: scenarioPath,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(root, 'empty.gitconfig'),
    },
  }
  writeScenario(fixture, {
    runs: [{ databaseId: 1, headSha: head, status: 'completed', conclusion: 'success', url: 'https://example.invalid/runs/1' }],
    release: null,
    artifactDir,
    releaseAssetDir: artifactDir,
    feed: { version: OLD_VERSION, sequence: 4, sha256: 'a'.repeat(64) },
  })
  return fixture
}

function runOrchestrator(fixture: Fixture, options: { stateDirectory?: string | null; flags?: string[] } = {}) {
  const stateDirectory = options.stateDirectory === undefined ? fixture.stateDir : options.stateDirectory
  return runProcess('pwsh', [
    '-NoProfile', '-File', join(fixture.repo, 'scripts', 'release-a11y.ps1'),
    '-Version', VERSION, '-NotesFile', fixture.notesPath, '-PrivateKey', fixture.privateKey,
    ...(stateDirectory === null ? [] : ['-StateDirectory', stateDirectory]),
    ...(options.flags ?? []),
  ], { cwd: fixture.repo, env: fixture.env })
}

function stateFile(fixture: Fixture, stateDirectory = fixture.stateDir): string {
  return join(stateDirectory, 'state.json')
}

function readState(fixture: Fixture, stateDirectory = fixture.stateDir): Record<string, unknown> {
  return JSON.parse(readFileSync(stateFile(fixture, stateDirectory), 'utf8')) as Record<string, unknown>
}

function hasGhCall(calls: readonly Call[], prefix: readonly string[]): boolean {
  return calls.some(call => call.kind === 'gh' && prefix.every((part, index) => call.args[index] === part))
}

function hasNodeScript(calls: readonly Call[], suffix: string): boolean {
  return calls.some(call => call.kind === 'node' && call.args.some(arg => arg.endsWith(suffix)))
}

describe.skipIf(process.platform !== 'win32')('DSH A11y release orchestrator', () => {
  it('uses the new default state directory, completes, and reruns without rebuilding or republishing', () => {
    const fixture = createFixture()
    const first = runOrchestrator(fixture, { stateDirectory: null })
    expect(first.status, first.stderr).toBe(0)
    const defaultState = join(fixture.localAppData, 'DSH-A11y-release', 'state', `v${VERSION}`)
    expect(readState(fixture, defaultState)).toMatchObject({
      status: 'complete', version: VERSION, commit: fixture.head, feedSequence: 5, installerRetained: true,
    })
    expect(existsSync(join(defaultState, fixture.installerName))).toBe(true)
    expect(readScenario(fixture).release?.assets[0]?.digest).toBe(`sha256:${fixture.artifactHash}`)
    const firstCalls = readCalls(fixture)
    expect(hasGhCall(firstCalls, ['release', 'create'])).toBe(true)
    expect(hasNodeScript(firstCalls, 'a11y-feed.ts')).toBe(true)

    const mark = firstCalls.length
    const second = runOrchestrator(fixture, { stateDirectory: null })
    expect(second.status, second.stderr).toBe(0)
    const rerunCalls = readCalls(fixture).slice(mark)
    expect(hasGhCall(rerunCalls, ['workflow', 'run'])).toBe(false)
    expect(hasGhCall(rerunCalls, ['release', 'create'])).toBe(false)
    expect(hasNodeScript(rerunCalls, 'a11y-feed.ts')).toBe(false)
    expect(hasGhCall(rerunCalls, ['run', 'download'])).toBe(false)
    expect(readScenario(fixture).feed.sequence).toBe(5)
  })

  it('lets dry run check preconditions without creating state or publishing', () => {
    const fixture = createFixture()
    const result = runOrchestrator(fixture, { flags: ['-DryRun'] })
    expect(result.status, result.stderr).toBe(0)
    expect(existsSync(stateFile(fixture))).toBe(false)
    expect(readScenario(fixture)).toMatchObject({ release: null, feed: { version: OLD_VERSION, sequence: 4 } })
    const calls = readCalls(fixture)
    expect(hasGhCall(calls, ['workflow', 'run'])).toBe(false)
    expect(hasGhCall(calls, ['release', 'create'])).toBe(false)
    expect(hasNodeScript(calls, 'a11y-feed.ts')).toBe(false)
  })

  it('re-downloads from the workflow when release creation failed and repairs a tampered cache', () => {
    const fixture = createFixture()
    const scenario = readScenario(fixture)
    scenario.releaseCreateFailuresRemaining = 1
    writeScenario(fixture, scenario)
    const first = runOrchestrator(fixture)
    expect(first.status).not.toBe(0)
    expect(readState(fixture).status).toBe('artifact-verified')
    expect(existsSync(join(fixture.stateDir, fixture.installerName))).toBe(true)

    writeFileSync(join(fixture.stateDir, fixture.installerName), 'tampered cache')
    const mark = readCalls(fixture).length
    const second = runOrchestrator(fixture)
    expect(second.status, second.stderr).toBe(0)
    expect(createHash('sha256').update(readFileSync(join(fixture.stateDir, fixture.installerName))).digest('hex'))
      .toBe(fixture.artifactHash)
    const calls = readCalls(fixture).slice(mark)
    expect(hasGhCall(calls, ['run', 'download'])).toBe(true)
    expect(hasGhCall(calls, ['workflow', 'run'])).toBe(false)
    expect(readState(fixture).status).toBe('complete')
  })

  it('reconstructs missing state from the GitHub Release without rebuilding or recreating it', () => {
    const fixture = createFixture()
    expect(runOrchestrator(fixture).status).toBe(0)
    rmSync(fixture.stateDir, { recursive: true, force: true })
    const scenario = readScenario(fixture)
    scenario.feed = { version: OLD_VERSION, sequence: 4, sha256: 'a'.repeat(64) }
    writeScenario(fixture, scenario)
    const mark = readCalls(fixture).length
    const recovered = runOrchestrator(fixture)
    expect(recovered.status, recovered.stderr).toBe(0)
    const calls = readCalls(fixture).slice(mark)
    expect(hasGhCall(calls, ['release', 'download'])).toBe(true)
    expect(hasGhCall(calls, ['run', 'download'])).toBe(false)
    expect(hasGhCall(calls, ['release', 'create'])).toBe(false)
    expect(hasNodeScript(calls, 'a11y-feed.ts')).toBe(true)
    expect(readState(fixture)).toMatchObject({ status: 'complete', installerRetained: true, feedSequence: 5 })
  })

  it('quarantines corrupt state and ignores a leftover interrupted state temporary', () => {
    const fixture = createFixture()
    expect(runOrchestrator(fixture).status).toBe(0)
    writeFileSync(stateFile(fixture), '{"broken":')
    const temporary = join(fixture.stateDir, '.state-interrupted.tmp')
    writeFileSync(temporary, '{"partial":')
    const mark = readCalls(fixture).length
    const recovered = runOrchestrator(fixture)
    expect(recovered.status, recovered.stderr).toBe(0)
    expect(readState(fixture).status).toBe('complete')
    expect(readdirSync(fixture.stateDir).some(name => name.startsWith('state.json.corrupt-'))).toBe(true)
    expect(readdirSync(fixture.stateDir).includes('.state-interrupted.tmp')).toBe(true)
    const calls = readCalls(fixture).slice(mark)
    expect(hasGhCall(calls, ['workflow', 'run'])).toBe(false)
    expect(hasGhCall(calls, ['release', 'create'])).toBe(false)
    expect(hasNodeScript(calls, 'a11y-feed.ts')).toBe(false)
  })

  it('prunes only a verified complete installer and keeps the metadata sufficient for an idempotent rerun', () => {
    const fixture = createFixture()
    expect(runOrchestrator(fixture).status).toBe(0)
    const pruned = runOrchestrator(fixture, { flags: ['-PruneCompletedInstaller'] })
    expect(pruned.status, pruned.stderr).toBe(0)
    expect(existsSync(join(fixture.stateDir, fixture.installerName))).toBe(false)
    expect(readState(fixture)).toMatchObject({ status: 'complete', installerRetained: false, feedSequence: 5 })
    expect(existsSync(join(fixture.stateDir, 'dsh-a11y-artifact.json'))).toBe(true)
    expect(existsSync(join(fixture.stateDir, 'SHA256SUMS.txt'))).toBe(true)

    const mark = readCalls(fixture).length
    const rerun = runOrchestrator(fixture)
    expect(rerun.status, rerun.stderr).toBe(0)
    expect(readCalls(fixture).slice(mark).some(call => call.kind === 'gh' && call.args[0] === 'release' && call.args[1] === 'download'))
      .toBe(false)
    expect(readScenario(fixture).feed.sequence).toBe(5)
  })

  it('keeps the installer when a feed publish fails, even when pruning was requested', () => {
    const fixture = createFixture()
    const scenario = readScenario(fixture)
    scenario.feedFailuresRemaining = 1
    writeScenario(fixture, scenario)
    const result = runOrchestrator(fixture, { flags: ['-PruneCompletedInstaller'] })
    expect(result.status).not.toBe(0)
    expect(existsSync(join(fixture.stateDir, fixture.installerName))).toBe(true)
    expect(readState(fixture).status).toBe('artifact-verified')

    const mark = readCalls(fixture).length
    const retry = runOrchestrator(fixture)
    expect(retry.status, retry.stderr).toBe(0)
    const calls = readCalls(fixture).slice(mark)
    expect(hasGhCall(calls, ['workflow', 'run'])).toBe(false)
    expect(hasGhCall(calls, ['release', 'create'])).toBe(false)
    expect(hasGhCall(calls, ['run', 'download'])).toBe(false)
    expect(hasNodeScript(calls, 'a11y-feed.ts')).toBe(true)
    expect(readState(fixture)).toMatchObject({ status: 'complete', feedSequence: 5 })
  })

  it('refuses a workflow artifact whose provenance names another commit', () => {
    const fixture = createFixture()
    const metadataPath = join(fixture.artifactDir, 'dsh-a11y-artifact.json')
    const metadata = JSON.parse(readFileSync(metadataPath, 'utf8')) as { commit: string }
    metadata.commit = '0'.repeat(40)
    writeFileSync(metadataPath, JSON.stringify(metadata))
    const result = runOrchestrator(fixture)
    expect(result.status).not.toBe(0)
    expect(`${result.stdout}\n${result.stderr}`).toContain('Artifact provenance does not match')
    expect(readScenario(fixture).release).toBeNull()
    expect(hasNodeScript(readCalls(fixture), 'a11y-feed.ts')).toBe(false)
  })

  it('refuses to start while another local release invocation holds the release-wide mutex', async () => {
    const fixture = createFixture()
    const ready = join(fixture.root, 'mutex-ready')
    const stop = join(fixture.root, 'mutex-stop')
    const holder = spawn('pwsh', ['-NoProfile', '-Command', String.raw`
      $mutex = [System.Threading.Mutex]::new($false, 'Local\DSH-A11y-release')
      if (-not $mutex.WaitOne(0)) { exit 2 }
      [IO.File]::WriteAllText($env:A11Y_MUTEX_READY, 'held')
      try { while (-not (Test-Path -LiteralPath $env:A11Y_MUTEX_STOP)) { Start-Sleep -Milliseconds 25 } }
      finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
    `], {
      env: { ...process.env, A11Y_MUTEX_READY: ready, A11Y_MUTEX_STOP: stop },
      stdio: ['ignore', 'ignore', 'ignore'],
    })
    try {
      const deadline = Date.now() + 10_000
      while (!existsSync(ready) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25))
      expect(existsSync(ready)).toBe(true)
      const result = runOrchestrator(fixture)
      expect(result.status).not.toBe(0)
      expect(`${result.stdout}\n${result.stderr}`).toContain('Another release-a11y.ps1 invocation is already running')
      expect(readCalls(fixture)).toEqual([])
    } finally {
      writeFileSync(stop, 'stop')
      await new Promise<void>(resolve => holder.once('exit', () => resolve()))
    }
  })

  it('uses flock for the server-side feed compare-and-publish transaction', () => {
    const source = readFileSync(FEED_SCRIPT, 'utf8')
    expect(source).toContain("const remotePublishLock = '/home/chojiro/dsh-a11y-publish.lock'")
    expect(source).toContain('flock -w 300 -x ${remotePublishLock} bash -s')
    expect(source).toContain('feed changed during publication')
  })
})
