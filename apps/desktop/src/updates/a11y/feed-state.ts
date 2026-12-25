/** Durable anti-replay position for the mutable signed DSH A11y feed. */
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { z } from 'zod'
import type { VerifiedA11yFeed } from './manifest.ts'

const acceptedFeedSchema = z.strictObject({
  sequence: z.number().int().nonnegative(),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
})

/** Highest authenticated feed sequence observed by this installation. */
export interface AcceptedA11yFeed {
  readonly sequence: number
  readonly digest: string
}

/** The persisted anti-replay record is unusable; updates stop until it is repaired. */
export class A11yFeedStateError extends Error {}

/** Stores the last authenticated feed identity in Electron's user-data directory. */
export class A11yFeedState {
  /** @param path - Absolute path of the private sequence record. */
  constructor(private readonly path: string) {}

  /**
   * Read the previous accepted sequence. A missing file means this installation has no history.
   * @returns Stored sequence and digest, or undefined before the first authenticated feed.
   */
  async read(): Promise<AcceptedA11yFeed | undefined> {
    let raw: string
    try { raw = await readFile(this.path, 'utf8') } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
      throw error
    }
    let parsed: unknown
    try { parsed = JSON.parse(raw) } catch { throw new A11yFeedStateError('update feed: sequence record is not valid JSON') }
    const result = acceptedFeedSchema.safeParse(parsed)
    if (!result.success) throw new A11yFeedStateError('update feed: sequence record failed validation')
    return result.data
  }

  /**
   * Decide whether a verified document may replace the stored pointer.
   * @param accepted - Last accepted document, if any.
   * @param feed - Candidate document after signature and schema verification.
   * @returns True for a newer document, or an identical retry of the stored document.
   */
  static accepts(accepted: AcceptedA11yFeed | undefined, feed: VerifiedA11yFeed): boolean {
    if (accepted === undefined) return true
    if (feed.payload.sequence > accepted.sequence) return true
    return feed.payload.sequence === accepted.sequence && feed.digest === accepted.digest
  }

  /**
   * Persist an accepted signed document before it influences an installed version.
   * @param feed - Authenticated feed that has passed {@link A11yFeedState.accepts}.
   */
  async accept(feed: VerifiedA11yFeed): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    await writeFileAtomic(this.path, `${JSON.stringify({
      sequence: feed.payload.sequence,
      digest: feed.digest,
    }, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
  }
}
