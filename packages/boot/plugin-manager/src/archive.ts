/** Download and verify catalog-pinned plugin archives, then retain them for pnpm to install from disk. */

import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { readProfileManifest } from '@deepseek-ai/dsh-app-boot'
import type { ProfileManifest } from '@deepseek-ai/dsh-app-boot'
import type { ArchivePin } from '@deepseek-ai/dsh-plugin-market-index'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const RETAINED_ARCHIVE = /^[a-f0-9]{64}-[0-9a-f-]{36}\.tgz$/u

/** A downloaded archive verified against its catalog pin and retained for pnpm. */
export interface VerifiedArchive {
  /** Stable file kept under the profile's archive directory. */
  readonly path: string
  /** Absolute `file:` spec accepted by pnpm. */
  readonly spec: string
}

/** Fetch one archive, following only HTTPS redirects, and return the successful response. */
async function fetchArchive(url: string, signal: AbortSignal): Promise<Response> {
  let current = new URL(url)
  for (let redirects = 0; ; redirects += 1) {
    let response: Response
    try {
      response = await fetch(current, {
        method: 'GET', redirect: 'manual', signal,
        headers: { accept: 'application/octet-stream', 'accept-encoding': 'identity' },
      })
    } catch (error) {
      throw new Error(`Could not download the plugin archive: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
    if (!REDIRECTS.has(response.status)) {
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error(`Could not download the plugin archive: HTTP ${String(response.status)}`)
      }
      return response
    }
    await response.body?.cancel().catch(() => undefined)
    if (redirects >= MAX_REDIRECTS) throw new Error('Could not download the plugin archive: too many redirects')
    const location = response.headers.get('location')
    if (location === null) throw new Error('Could not download the plugin archive: redirect has no location')
    let next: URL
    try {
      next = new URL(location, current)
    } catch {
      throw new Error('Could not download the plugin archive: invalid redirect location')
    }
    if (next.protocol !== 'https:' || next.username !== '' || next.password !== '') {
      throw new Error('Could not download the plugin archive: redirect left HTTPS')
    }
    current = next
  }
}

/**
 * Download an archive once, enforcing its catalog byte count and SHA-256 before pnpm can read it. The file remains
 * under the profile's archive directory for future local reinstalls and is removed by {@link cleanupArchives} only when
 * no profile dependency names it.
 * @param archive - validated catalog pin for the exact archive.
 * @param profileDir - profile directory that owns the retained archive.
 * @param signal - cancellation signal for the HTTP request.
 * @returns the verified local file and the `file:` spec pnpm installs it from.
 */
export async function downloadVerifiedArchive(
  archive: ArchivePin, profileDir: string, signal: AbortSignal,
): Promise<VerifiedArchive> {
  const root = join(profileDir, '.plugin-manager', 'archives')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const directory = await mkdtemp(join(root, 'download-'))
  const temporary = join(directory, 'plugin.tgz')
  try {
    const response = await fetchArchive(archive.url, signal)
    if (response.body === null) throw new Error('Could not download the plugin archive: response has no body')
    const sha256 = createHash('sha256')
    let size = 0
    const verifier = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.byteLength
        if (size > archive.sizeBytes) {
          callback(new Error(`Could not verify the plugin archive: download exceeds the declared ${String(archive.sizeBytes)} bytes`))
          return
        }
        sha256.update(chunk)
        callback(null, chunk)
      },
      flush(callback) {
        if (size !== archive.sizeBytes) {
          callback(new Error(`Could not verify the plugin archive: download is ${String(size)} bytes, not ${String(archive.sizeBytes)}`))
          return
        }
        const actual = sha256.digest('hex')
        if (actual !== archive.sha256) {
          callback(new Error('Could not verify the plugin archive: SHA-256 does not match the catalog'))
          return
        }
        callback()
      },
    })
    await pipeline(Readable.from(response.body), verifier, createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal })
    const path = join(root, `${archive.sha256}-${randomUUID()}.tgz`)
    await rename(temporary, path)
    return { path, spec: `file:${path.replaceAll('\\', '/')}` }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

/**
 * Remove retained archives that no current profile dependency names. Missing or unreadable manifest data keeps every
 * file: an orphaned download costs disk space, while deleting one still used by a dependency breaks reinstall.
 * @param profileDir - profile directory containing the manifest and archive directory.
 */
export async function cleanupArchives(profileDir: string): Promise<void> {
  let names: string[]
  try {
    names = await readdir(join(profileDir, '.plugin-manager', 'archives'))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return
    throw error
  }
  let manifest: ProfileManifest
  try {
    manifest = readProfileManifest('dsh', profileDir)
  } catch {
    return
  }
  const referenced = new Set(Object.values(manifest.dependencies ?? {}).map((spec) => {
    const normalized = spec.replaceAll('\\', '/')
    return normalized.slice(normalized.lastIndexOf('/') + 1)
  }))
  for (const name of names) {
    if (!RETAINED_ARCHIVE.test(name) || referenced.has(name)) continue
    await rm(join(profileDir, '.plugin-manager', 'archives', name), { force: true })
  }
}
