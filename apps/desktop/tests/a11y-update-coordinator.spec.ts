import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopUpdateState } from '../src/ipc.ts'
import { A11yUpdateCoordinator } from '../src/updates/a11y/coordinator.ts'
import { createA11yUpdateFeed, type DshA11yUpdatePayload } from '../src/updates/a11y/manifest.ts'

const origin = 'https://updates.example/dsh-a11y/'
const keys = generateKeyPairSync('ed25519')
const privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const directories: string[] = []

function feed(version: string, bytes: Buffer, sequence = 1): Buffer {
  const payload: DshA11yUpdatePayload = {
    sequence,
    action: 'update',
    version,
    publishedAt: '2026-12-25T12:00:00.000Z',
    releaseNotesUrl: `${origin}releases/${version}/`,
    artifacts: [{
      platform: 'win32', architecture: 'x64', installer: 'inno-setup',
      url: `${origin}releases/${version}/installer.exe`, size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }],
  }
  return createA11yUpdateFeed(payload, privateKey)
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function fixture(version: string, bytes: Buffer) {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-a11y-update-'))
  directories.push(directory)
  const states: DesktopUpdateState[] = []
  const launchInstaller = vi.fn(async () => {})
  const quit = vi.fn()
  const beforeRestart = vi.fn(async () => true)
  const rawFeed = feed(version, bytes)
  const fetch = vi.fn(async (input: string | URL) => {
    if (String(input).endsWith('/stable.json')) return new Response(new Uint8Array(rawFeed))
    return new Response(new Uint8Array(bytes))
  })
  const coordinator = new A11yUpdateCoordinator({
    publish: (state) => { states.push(state); return state },
    beforeRestart,
    feedUrl: `${origin}stable.json`,
    publicKey,
    releaseOrigin: origin,
    currentVersion: () => '1.0.0',
    platform: 'win32',
    architecture: 'x64',
    dataDirectory: directory,
    executablePath: 'C:/Apps/DSH A11y/DSH A11y.exe',
    installerLogPath: join(directory, 'installer.log'),
    enabled: () => true,
    fetch: fetch as unknown as typeof globalThis.fetch,
    launchInstaller,
    quit,
  })
  return { coordinator, states, fetch, launchInstaller, quit, beforeRestart, directory, rawFeed, bytes }
}

describe('DSH A11y update coordinator', () => {
  it('checks, downloads, verifies, then installs only after separate calls', async () => {
    const bytes = Buffer.from('verified installer fixture')
    const f = await fixture('1.2.0', bytes)
    expect((await f.coordinator.check()).phase).toBe('available')
    expect(f.fetch).toHaveBeenCalledTimes(1)
    expect(f.launchInstaller).not.toHaveBeenCalled()
    const revision = f.coordinator.revision
    expect((await f.coordinator.download('1.2.0', revision)).phase).toBe('ready')
    expect(f.fetch).toHaveBeenCalledTimes(2)
    expect((await f.coordinator.install('1.2.0', revision)).phase).toBe('installing')
    expect(f.beforeRestart).toHaveBeenCalledOnce()
    expect(f.launchInstaller).toHaveBeenCalledOnce()
    expect(f.quit).toHaveBeenCalledOnce()
  })

  it('rejects a hash mismatch without installing and persists the accepted sequence', async () => {
    const bytes = Buffer.from('verified installer fixture')
    const f = await fixture('1.2.0', bytes)
    f.fetch.mockImplementation(async input => new Response(new Uint8Array(String(input).endsWith('/stable.json')
      ? f.rawFeed : Buffer.from('tampered'))))
    await f.coordinator.check()
    const state = await f.coordinator.download('1.2.0', f.coordinator.revision)
    expect(state.phase).toBe('error')
    expect(f.launchInstaller).not.toHaveBeenCalled()
    expect(JSON.parse(await readFile(join(f.directory, 'a11y-update-sequence.json'), 'utf8'))).toEqual(expect.objectContaining({ sequence: 1 }))
  })

  it('does not hand off when task confirmation is refused', async () => {
    const bytes = Buffer.from('verified installer fixture')
    const f = await fixture('1.2.0', bytes)
    await f.coordinator.check()
    await f.coordinator.download('1.2.0', f.coordinator.revision)
    f.beforeRestart.mockResolvedValue(false)
    expect((await f.coordinator.install('1.2.0', f.coordinator.revision)).phase).toBe('ready')
    expect(f.launchInstaller).not.toHaveBeenCalled()
    expect(f.quit).not.toHaveBeenCalled()
  })

  it('rejects a previously valid feed after a newer sequence was accepted', async () => {
    const bytes = Buffer.from('verified installer fixture')
    const f = await fixture('1.2.0', bytes)
    await f.coordinator.check()
    f.fetch.mockResolvedValue(new Response(new Uint8Array(feed('1.3.0', bytes, 0))))
    expect((await f.coordinator.check()).phase).toBe('error')
  })
})
