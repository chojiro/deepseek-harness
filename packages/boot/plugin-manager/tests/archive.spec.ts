import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { cleanupArchives, downloadVerifiedArchive } from '../src/archive.ts'

const ARCHIVE_URL = 'https://cdn.example/dsh-archive-1.0.0.tgz'
const BYTES = Buffer.from('archive bytes fixture')
const SHA256 = createHash('sha256').update(BYTES).digest('hex')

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

function retainedName(token: string, sha256 = SHA256): string {
  return `${sha256}-${token}.tgz`
}

describe('downloadVerifiedArchive', () => {
  it('writes only exact verified bytes and returns pnpm-usable local coordinates', async () => {
    const directory = await profile()
    const fetch = serve(new Response(BYTES))
    const archive = await downloadVerifiedArchive(
      { url: ARCHIVE_URL, sizeBytes: BYTES.length, sha256: SHA256 }, directory, new AbortController().signal,
    )
    expect(await readFile(archive.path)).toEqual(BYTES)
    expect(archive.path.startsWith(join(directory, '.plugin-manager', 'archives'))).toBe(true)
    expect(archive.spec).toBe(`file:${archive.path.replaceAll('\\', '/')}`)
    expect(fetch).toHaveBeenCalledWith(new globalThis.URL(ARCHIVE_URL), expect.objectContaining({
      method: 'GET', redirect: 'manual',
    }))
    expect(await readdir(join(directory, '.plugin-manager', 'archives'))).toEqual([basename(archive.path)])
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

describe('cleanupArchives', () => {
  it('keeps files named by current profile dependencies and removes other retained downloads', async () => {
    const directory = await profile()
    const archives = join(directory, '.plugin-manager', 'archives')
    await mkdir(archives, { recursive: true })
    const kept = retainedName('00000000-0000-4000-8000-000000000000')
    const orphan = retainedName('11111111-1111-4111-8111-111111111111')
    await writeFile(join(archives, kept), BYTES)
    await writeFile(join(archives, orphan), BYTES)
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      name: 'profile',
      dependencies: { kept: `file:.plugin-manager/archives/${kept}` },
    }))

    await cleanupArchives(directory)

    expect(await readdir(archives)).toEqual([kept])
  })

  it('retains downloads when the profile dependency information is unreadable', async () => {
    const directory = await profile()
    const archives = join(directory, '.plugin-manager', 'archives')
    await mkdir(archives, { recursive: true })
    const retained = retainedName('22222222-2222-4222-8222-222222222222')
    await writeFile(join(archives, retained), BYTES)
    await writeFile(join(directory, 'package.json'), '{"dependencies":')

    await cleanupArchives(directory)

    expect(await readdir(archives)).toEqual([retained])
  })

  it('ignores files that do not use the retained-archive name', async () => {
    const directory = await profile()
    const archives = join(directory, '.plugin-manager', 'archives')
    await mkdir(archives, { recursive: true })
    await writeFile(join(archives, 'notes.txt'), 'leave this alone')
    await writeFile(join(directory, 'package.json'), '{}')

    await cleanupArchives(directory)

    expect(await readdir(archives)).toEqual(['notes.txt'])
  })
})
