import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from 'yaml'
import { archivePinProblem, downloadVerifiedArchive, persistArchiveSource } from '../src/archive.ts'

const ARCHIVE_URL = 'https://cdn.example/dsh-archive-1.0.0.tgz'
const BYTES = Buffer.from('archive bytes fixture')
const SHA256 = createHash('sha256').update(BYTES).digest('hex')
const SHA512 = `sha512-${createHash('sha512').update(BYTES).digest('base64')}`

afterEach(() => { vi.unstubAllGlobals() })

async function profile(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-archive-'))
  onTestFinished(async () => { await rm(directory, { recursive: true, force: true }) })
  return directory
}

function serve(...responses: Response[]): ReturnType<typeof vi.fn> {
  const fetch = vi.fn(async () => {
    const response = responses.shift()
    if (response === undefined) throw new Error('unexpected fetch')
    return response
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('archivePinProblem', () => {
  it('accepts a canonical HTTPS archive with exact safe metadata', () => {
    expect(archivePinProblem({ url: ARCHIVE_URL, sizeBytes: 12345, sha256: SHA256 })).toBeUndefined()
  })

  it('refuses mutable, insecure, credential-bearing, and malformed pins', () => {
    expect(archivePinProblem({ url: 'http://cdn.example/a-1.0.0.tgz', sizeBytes: 12345, sha256: SHA256 })).toContain('HTTPS')
    expect(archivePinProblem({ url: 'https://user:pw@cdn.example/a-1.0.0.tgz', sizeBytes: 12345, sha256: SHA256 })).toContain('credentials')
    expect(archivePinProblem({ url: `${ARCHIVE_URL}?token=x`, sizeBytes: 12345, sha256: SHA256 })).toContain('query or fragment')
    expect(archivePinProblem({ url: `${ARCHIVE_URL}#v1`, sizeBytes: 12345, sha256: SHA256 })).toContain('query or fragment')
    expect(archivePinProblem({ url: 'https://CDN.example/dsh-archive-1.0.0.tgz', sizeBytes: 12345, sha256: SHA256 })).toContain('canonical')
    expect(archivePinProblem({ url: 'https://cdn.example/dsh-archive-1.0.0.zip', sizeBytes: 12345, sha256: SHA256 })).toContain('.tgz')
    for (const url of ['https://cdn.example/latest/dsh-archive.tgz', 'https://cdn.example/dsh-archive-latest.tgz', 'https://cdn.example/dsh-archive-%6catest.tgz']) {
      expect(archivePinProblem({ url, sizeBytes: 12345, sha256: SHA256 })).toContain('version-pinned')
    }
    for (const sizeBytes of [0, -1, 1.5, 256 * 1024 * 1024 + 1]) {
      expect(archivePinProblem({ url: ARCHIVE_URL, sizeBytes, sha256: SHA256 })).toContain('archive size')
    }
    expect(archivePinProblem({ url: ARCHIVE_URL, sizeBytes: 12345, sha256: SHA256.toUpperCase() })).toContain('SHA-256')
  })
})

describe('downloadVerifiedArchive', () => {
  it('writes only exact verified bytes and returns pnpm-usable local coordinates', async () => {
    const directory = await profile()
    const fetch = serve(new Response(BYTES))
    const archive = await downloadVerifiedArchive(
      { url: ARCHIVE_URL, sizeBytes: BYTES.length, sha256: SHA256 }, directory, new AbortController().signal,
    )
    expect(await readFile(archive.path)).toEqual(BYTES)
    expect(archive.spec).toBe(`file:${archive.path.replaceAll('\\', '/')}`)
    expect(archive.integrity).toBe(SHA512)
    expect(fetch).toHaveBeenCalledWith(new globalThis.URL(ARCHIVE_URL), expect.objectContaining({
      method: 'GET', redirect: 'manual', headers: expect.objectContaining({ 'accept-encoding': 'identity' }),
    }))
    await rm(archive.directory, { recursive: true, force: true })
  })

  it('follows only HTTPS redirects', async () => {
    const directory = await profile()
    serve(
      new Response(null, { status: 302, headers: { location: 'https://cdn2.example/archive-1.0.0.tgz' } }),
      new Response(BYTES),
    )
    const archive = await downloadVerifiedArchive(
      { url: ARCHIVE_URL, sizeBytes: BYTES.length, sha256: SHA256 }, directory, new AbortController().signal,
    )
    expect(await readFile(archive.path)).toEqual(BYTES)
    await rm(archive.directory, { recursive: true, force: true })

    const rejected = serve(new Response(null, { status: 302, headers: { location: 'http://cdn2.example/archive-1.0.0.tgz' } }))
    await expect(downloadVerifiedArchive(
      { url: ARCHIVE_URL, sizeBytes: BYTES.length, sha256: SHA256 }, directory, new AbortController().signal,
    )).rejects.toThrow('redirect left HTTPS')
    expect(rejected).toHaveBeenCalledOnce()
  })

  it.each([
    ['short', BYTES.subarray(0, -1), 'download is 20 bytes, not 21'],
    ['oversized', Buffer.concat([BYTES, Buffer.from('!')]), 'download exceeds the declared 21 bytes'],
    ['hash mismatch', Buffer.from('x'.repeat(BYTES.length)), 'SHA-256 does not match the catalog'],
  ])('rejects %s bytes and removes the temporary download', async (_name, bytes, message) => {
    const directory = await profile()
    serve(new Response(bytes))
    await expect(downloadVerifiedArchive(
      { url: ARCHIVE_URL, sizeBytes: BYTES.length, sha256: SHA256 }, directory, new AbortController().signal,
    )).rejects.toThrow(message)
    expect(await readdir(join(directory, '.plugin-manager', 'archives'))).toEqual([])
  })
})

describe('persistArchiveSource', () => {
  const name = 'dsh-archive'
  const saved = 'file:C:/profile/.plugin-manager/archives/download-abc/plugin.tgz'
  const localVersion = 'file:.plugin-manager/archives/download-abc/plugin.tgz'
  const integrity = 'sha512-verified'
  const oldKey = `${name}@${localVersion}(peer@1.0.0)`

  async function fixture(): Promise<string> {
    const directory = await profile()
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      name: 'profile', dependencies: { [name]: saved },
    }))
    await writeFile(join(directory, 'pnpm-lock.yaml'), [
      "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', `      ${name}:`,
      `        specifier: ${saved}`, `        version: ${localVersion}`, 'packages:', `  ${oldKey}:`,
      `    resolution: {integrity: ${integrity}, tarball: ${localVersion}}`, '    version: 1.0.0', 'snapshots:',
      `  ${oldKey}: {}`, '',
    ].join('\n'))
    return directory
  }

  it('keeps the HTTPS archive URL and pnpm integrity in both profile files', async () => {
    const directory = await fixture()
    await persistArchiveSource(directory, name, ARCHIVE_URL, integrity)
    expect(JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))).toEqual({
      name: 'profile', dependencies: { [name]: ARCHIVE_URL },
    })
    const lockfile = parse(await readFile(join(directory, 'pnpm-lock.yaml'), 'utf8')) as {
      importers: Record<string, { dependencies: Record<string, { specifier: string; version: string }> }>
      packages: Record<string, { resolution: { integrity: string; tarball: string } }>
      snapshots: Record<string, unknown>
    }
    expect(lockfile.importers['.']?.dependencies[name]).toEqual({ specifier: ARCHIVE_URL, version: ARCHIVE_URL })
    expect(lockfile.packages[`${name}@${ARCHIVE_URL}(peer@1.0.0)`]?.resolution).toEqual({ integrity, tarball: ARCHIVE_URL })
    expect(lockfile.packages[oldKey]).toBeUndefined()
    expect(lockfile.snapshots[`${name}@${ARCHIVE_URL}(peer@1.0.0)`]).toEqual({})
    expect(lockfile.snapshots[oldKey]).toBeUndefined()
  })

  it('refuses to persist when pnpm recorded different bytes', async () => {
    const directory = await fixture()
    await expect(persistArchiveSource(directory, name, ARCHIVE_URL, 'sha512-other')).rejects.toThrow('integrity does not match')
    expect(JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))).toMatchObject({ dependencies: { [name]: saved } })
  })
})
