import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createA11yUpdateFeed,
  selectA11yUpdate,
  verifyA11yUpdateFeed,
  type DshA11yUpdatePayload,
} from '../src/updates/a11y/manifest.ts'
import { A11yFeedState } from '../src/updates/a11y/feed-state.ts'

const origin = 'https://updates.example/dsh-a11y/'
const keys = generateKeyPairSync('ed25519')
const privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

function payload(overrides: Partial<DshA11yUpdatePayload> = {}): DshA11yUpdatePayload {
  return {
    sequence: 1,
    action: 'update',
    version: '1.2.0',
    publishedAt: '2026-12-25T12:00:00.000Z',
    releaseNotesUrl: `${origin}releases/1.2.0/`,
    artifacts: [{
      platform: 'win32', architecture: 'x64', installer: 'inno-setup',
      url: `${origin}releases/1.2.0/dsh-a11y-1.2.0-win-x64-unsigned.exe`,
      size: 123, sha256: 'a'.repeat(64),
    }],
    ...overrides,
  } as DshA11yUpdatePayload
}

describe('signed DSH A11y update feed', () => {
  it('round-trips a signed update and identifies its exact digest', () => {
    const raw = createA11yUpdateFeed(payload(), privateKey)
    const verified = verifyA11yUpdateFeed(raw, publicKey, origin)
    expect(verified.payload.version).toBe('1.2.0')
    expect(verified.digest).toMatch(/^[a-f0-9]{64}$/u)
    expect(A11yFeedState.accepts({ sequence: 1, digest: verified.digest }, verified)).toBe(true)
    expect(A11yFeedState.accepts({ sequence: 2, digest: verified.digest }, verified)).toBe(false)
  })

  it('rejects changed bytes and artifacts outside the release origin', () => {
    const raw = createA11yUpdateFeed(payload(), privateKey)
    const changed = Buffer.from(raw)
    changed[changed.length - 5] = changed[changed.length - 5] === 65 ? 66 : 65
    expect(() => verifyA11yUpdateFeed(changed, publicKey, origin)).toThrow(/signature|unsupported|invalid/iu)
    const original = payload()
    const changedArtifact = { ...original.artifacts[0]!, url: 'https://other.example/installer.exe' }
    expect(() => verifyA11yUpdateFeed(createA11yUpdateFeed({ ...original, artifacts: [changedArtifact] }, privateKey), publicKey, origin))
      .toThrow(/release origin/u)
  })

  it('orders versions by semver and requires signed rollback authorization', () => {
    const newer: DshA11yUpdatePayload = payload({ version: '1.0.0-rc.10' })
    expect(selectA11yUpdate(newer, '1.0.0-rc.9', 'win32', 'x64').kind).toBe('update')
    expect(selectA11yUpdate(newer, '1.0.0-rc.10', 'win32', 'x64').kind).toBe('none')
    const rollback: DshA11yUpdatePayload = {
      ...payload({ version: '1.0.0' }), action: 'rollback', fromVersions: ['1.2.0'],
    }
    expect(selectA11yUpdate(rollback, '1.2.0', 'win32', 'x64').kind).toBe('rollback')
    expect(selectA11yUpdate(rollback, '1.1.0', 'win32', 'x64').kind).toBe('none')
    expect(selectA11yUpdate({ ...rollback, fromVersions: ['1.2.1'] }, '1.2.0', 'win32', 'x64').kind).toBe('none')
  })
})
