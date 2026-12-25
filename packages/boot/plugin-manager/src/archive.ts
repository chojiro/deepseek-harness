/** Download and verify catalog-pinned plugin archives, then retain their HTTPS source and pnpm lockfile integrity. */

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { readProfileManifest } from '@deepseek-ai/dsh-app-boot'
import { parseDocument } from 'yaml'
import { saveManifest } from './operations.ts'
import type { InstallBundleArchive } from './types.ts'

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const SHA256 = /^[a-f0-9]{64}$/u
const ARCHIVE_PATH = /\.(?:tgz|tar\.gz)$/iu
const MUTABLE_PATH = /(?:^|[\/_.-])latest(?:$|[\/_.-])/iu

/** A downloaded archive verified against its catalog pin, ready for pnpm to read from disk. */
export interface VerifiedArchive {
  /** Temporary directory holding the verified file. */
  readonly directory: string
  /** Absolute path of the verified archive. */
  readonly path: string
  /** Absolute `file:` spec accepted by pnpm. */
  readonly spec: string
  /** SHA-512 integrity computed from the same bytes, in pnpm's `sha512-<base64>` form. */
  readonly integrity: string
}

/**
 * Check a catalog archive pin at the Host installation boundary.
 * @param archive - archive URL and byte/hash metadata supplied by the caller.
 * @returns why the pin is refused, or undefined when it names a safe immutable HTTPS archive.
 */
export function archivePinProblem(archive: InstallBundleArchive): string | undefined {
  let url: URL
  try {
    url = new URL(archive.url)
  } catch {
    return 'archive URL is not absolute'
  }
  if (url.protocol !== 'https:') return 'archive URL must use HTTPS'
  if (url.username !== '' || url.password !== '') return 'archive URL must not contain credentials'
  if (url.search !== '' || url.hash !== '') return 'archive URL must not contain a query or fragment'
  if (url.href !== archive.url) return 'archive URL must be canonical'
  if (!ARCHIVE_PATH.test(url.pathname)) return 'archive URL must name a .tgz or .tar.gz file'
  let pathname: string
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return 'archive URL has an invalid path'
  }
  if (MUTABLE_PATH.test(pathname)) return 'archive URL must be version-pinned, not latest'
  if (!Number.isSafeInteger(archive.sizeBytes) || archive.sizeBytes < 1 || archive.sizeBytes > MAX_ARCHIVE_BYTES) {
    return `archive size must be an integer from 1 to ${String(MAX_ARCHIVE_BYTES)} bytes`
  }
  if (!SHA256.test(archive.sha256)) return 'archive SHA-256 must be a lowercase 64-hex-digit digest'
  return undefined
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
 * Download an archive once, enforcing its catalog byte count and SHA-256 before pnpm can read it. The temporary file is
 * kept in the profile's private archive directory until the caller removes its directory.
 * @param archive - validated catalog pin for the exact archive.
 * @param profileDir - profile directory that owns the temporary download.
 * @param signal - cancellation signal for the HTTP request.
 * @returns the verified local file, pnpm spec, and integrity computed from the same bytes.
 */
export async function downloadVerifiedArchive(
  archive: InstallBundleArchive, profileDir: string, signal: AbortSignal,
): Promise<VerifiedArchive> {
  const problem = archivePinProblem(archive)
  if (problem !== undefined) throw new Error(`Invalid archive pin: ${problem}`)
  const root = join(profileDir, '.plugin-manager', 'archives')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const directory = await mkdtemp(join(root, 'download-'))
  const path = join(directory, 'plugin.tgz')
  try {
    const response = await fetchArchive(archive.url, signal)
    if (response.body === null) throw new Error('Could not download the plugin archive: response has no body')
    const sha256 = createHash('sha256')
    const sha512 = createHash('sha512')
    let size = 0
    let integrity: string | undefined
    const verifier = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.byteLength
        if (size > archive.sizeBytes) {
          callback(new Error(`Could not verify the plugin archive: download exceeds the declared ${String(archive.sizeBytes)} bytes`))
          return
        }
        sha256.update(chunk)
        sha512.update(chunk)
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
        integrity = `sha512-${sha512.digest('base64')}`
        callback()
      },
    })
    await pipeline(Readable.from(response.body), verifier, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal })
    /* v8 ignore next -- pipeline success runs the verifier flush that assigns integrity */
    if (integrity === undefined) throw new Error('Could not verify the plugin archive')
    return { directory, path, spec: `file:${path.replaceAll('\\', '/')}`, integrity }
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

/** Read a member of a parsed YAML or JSON object as a record, without trusting its runtime fields. */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/**
 * Keep the verified archive's HTTPS URL in the profile manifest and pnpm lockfile in place of the temporary local
 * tarball pnpm installed. The lockfile must already record integrity for the verified bytes.
 * @param profileDir - profile directory containing package.json and pnpm-lock.yaml.
 * @param name - installed bundle package name.
 * @param url - verified HTTPS archive URL.
 * @param integrity - SHA-512 integrity computed from the same verified bytes.
 */
export async function persistArchiveSource(
  profileDir: string, name: string, url: string, integrity: string,
): Promise<void> {
  const manifest = readProfileManifest('dsh', profileDir)
  const saved = manifest.dependencies?.[name]
  if (saved === undefined || !saved.startsWith('file:')) {
    throw new Error(`Could not persist the verified archive source for ${name}: the saved dependency is not a local tarball`)
  }
  const lockfilePath = join(profileDir, 'pnpm-lock.yaml')
  let text: string
  try {
    text = await readFile(lockfilePath, 'utf8')
  } catch (error) {
    throw new Error(`Could not persist the verified archive source for ${name}: pnpm-lock.yaml is unreadable`, { cause: error })
  }
  const lockfile = parseDocument(text)
  if (lockfile.errors.length > 0) throw new Error(`Could not persist the verified archive source for ${name}: pnpm-lock.yaml is invalid`)
  const data = recordOf(lockfile.toJS())
  const importers = recordOf(data?.importers)
  const importer = recordOf(recordOf(recordOf(importers?.['.'])?.dependencies)?.[name])
  if (importer === undefined || importer.specifier !== saved || typeof importer.version !== 'string') {
    throw new Error(`Could not persist the verified archive source for ${name}: the lockfile importer entry is missing`)
  }
  const localVersion = importer.version
  const packages = recordOf(data?.packages)
  if (packages === undefined) throw new Error(`Could not persist the verified archive source for ${name}: the lockfile has no packages`)
  const oldKeys = Object.keys(packages).filter((key) => {
    if (!key.startsWith(`${name}@`)) return false
    const entry = recordOf(packages[key])
    const resolution = recordOf(entry?.resolution)
    return typeof resolution?.tarball === 'string' && resolution.tarball === localVersion
  })
  if (oldKeys.length === 0) {
    throw new Error(`Could not persist the verified archive source for ${name}: the lockfile package entry is missing`)
  }
  const prefix = `${name}@${localVersion}`
  for (const oldKey of oldKeys) {
    const entry = recordOf(packages[oldKey])
    const resolution = recordOf(entry?.resolution)
    if (entry === undefined || resolution === undefined || resolution.integrity !== integrity || !oldKey.startsWith(prefix)) {
      throw new Error(`Could not persist the verified archive source for ${name}: the lockfile integrity does not match the verified bytes`)
    }
    const newKey = `${name}@${url}${oldKey.slice(prefix.length)}`
    const updated = { ...entry, resolution: { ...resolution, tarball: url } }
    lockfile.deleteIn(['packages', oldKey])
    lockfile.setIn(['packages', newKey], updated)
  }
  const snapshots = recordOf(data?.snapshots)
  if (snapshots !== undefined) {
    for (const oldKey of Object.keys(snapshots)) {
      if (!oldKey.startsWith(prefix)) continue
      const newKey = `${name}@${url}${oldKey.slice(prefix.length)}`
      lockfile.deleteIn(['snapshots', oldKey])
      lockfile.setIn(['snapshots', newKey], snapshots[oldKey])
    }
  }
  lockfile.setIn(['importers', '.', 'dependencies', name, 'specifier'], url)
  lockfile.setIn(['importers', '.', 'dependencies', name, 'version'], url)
  await writeFileAtomic(lockfilePath, `${String(lockfile).trimEnd()}\n`, { mode: 0o600 })
  await saveManifest(profileDir, {
    ...manifest,
    dependencies: { ...manifest.dependencies, [name]: url },
  })
}
