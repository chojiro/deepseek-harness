/** Stream one authenticated installer to private storage and verify its exact bytes. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import type { DshA11yUpdateArtifact } from './manifest.ts'

/** A downloaded artifact did not match the signed package metadata. */
export class A11yUpdateDownloadError extends Error {}

/** Options for one authenticated installer download. */
export interface A11yUpdateDownloadOptions {
  readonly artifact: DshA11yUpdateArtifact
  readonly directory: string
  readonly fetch: typeof fetch
  readonly signal: AbortSignal
  readonly progress: (received: number, total: number) => void
}

async function discard(path: string): Promise<void> {
  await rm(path, { force: true }).catch((error: unknown) => { void error })
}

/**
 * Download to a unique partial file, verify size and digest, then return the final private path.
 * @param options - Verified artifact description, private destination, transport, cancellation, and progress.
 * @returns The verified file path. The caller owns removal after installation or replacement.
 */
export async function downloadA11yUpdate(options: A11yUpdateDownloadOptions): Promise<string> {
  const { artifact, directory, signal } = options
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, `${randomUUID()}.exe.part`)
  const response = await options.fetch(artifact.url, { redirect: 'error', signal })
  if (response.status !== 200 || response.body === null) {
    await response.body?.cancel()
    throw new A11yUpdateDownloadError(`update download: expected HTTP 200, received ${response.status}`)
  }
  const file = await open(path, 'wx', 0o600)
  let received = 0
  const hash = createHash('sha256')
  try {
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (received + value.byteLength > artifact.size) {
        await reader.cancel()
        throw new A11yUpdateDownloadError('update download: response exceeds the signed byte length')
      }
      hash.update(value)
      await file.write(value, 0, value.byteLength, received)
      received += value.byteLength
      options.progress(received, artifact.size)
    }
    await file.sync()
    if (received !== artifact.size) throw new A11yUpdateDownloadError('update download: response byte length does not match the signed manifest')
    if (hash.digest('hex') !== artifact.sha256) throw new A11yUpdateDownloadError('update download: SHA-256 does not match the signed manifest')
  } catch (error) {
    await file.close().catch((error: unknown) => { void error })
    await discard(path)
    throw error
  }
  await file.close()
  const final = path.slice(0, -'.part'.length)
  try {
    await rename(path, final)
  } catch (error) {
    await discard(path)
    throw error
  }
  return final
}

/**
 * Recheck a staged installer before handing it to the operating system.
 * @param path - Private file path owned by the updater.
 * @param artifact - Authenticated size and digest.
 */
export async function verifyA11yUpdateFile(path: string, artifact: DshA11yUpdateArtifact): Promise<void> {
  const info = await stat(path)
  if (!info.isFile() || info.size !== artifact.size) throw new A11yUpdateDownloadError('update download: staged installer has an unexpected size')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) hash.update(chunk)
  if (hash.digest('hex') !== artifact.sha256) throw new A11yUpdateDownloadError('update download: staged installer changed after verification')
}
