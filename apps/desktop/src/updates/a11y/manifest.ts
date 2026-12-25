/** Signed static-feed schema and cryptographic verification for DSH A11y updates. */
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { gt, lt, valid } from 'semver'
import { z } from 'zod'

/** Current envelope format. */
export const DSH_A11Y_FEED_SCHEMA_VERSION = 1
/** Maximum signed pointer size accepted from the network. */
export const DSH_A11Y_FEED_MAX_BYTES = 64 * 1024

const sha256 = z.string().regex(/^[a-f0-9]{64}$/u)
const semverString = z.string().refine(value => valid(value) !== null, 'invalid version')

const updateArtifactSchema = z.strictObject({
  platform: z.string().min(1),
  architecture: z.string().min(1),
  installer: z.literal('inno-setup'),
  url: z.string(),
  size: z.number().int().positive(),
  sha256,
})

const updatePayloadSchema = z.strictObject({
  sequence: z.number().int().nonnegative(),
  action: z.literal('update'),
  version: semverString,
  publishedAt: z.string(),
  releaseNotesUrl: z.string(),
  artifacts: z.array(updateArtifactSchema).min(1),
})

const rollbackPayloadSchema = z.strictObject({
  sequence: z.number().int().nonnegative(),
  action: z.literal('rollback'),
  version: semverString,
  fromVersions: z.array(semverString).min(1),
  publishedAt: z.string(),
  releaseNotesUrl: z.string(),
  artifacts: z.array(updateArtifactSchema).min(1),
})

const feedEnvelopeSchema = z.strictObject({
  schemaVersion: z.literal(DSH_A11Y_FEED_SCHEMA_VERSION),
  payload: z.string().regex(/^[A-Za-z0-9_-]+$/u),
  signature: z.string().regex(/^[A-Za-z0-9_-]+$/u),
})

/** One installer option described by an authenticated feed. */
export type DshA11yUpdateArtifact = z.infer<typeof updateArtifactSchema>
/** Authenticated instructions for a newer version or an explicit rollback. */
export type DshA11yUpdatePayload = z.infer<typeof updatePayloadSchema> | z.infer<typeof rollbackPayloadSchema>
/** An authenticated feed document and the digest used to reject pointer replay. */
export interface VerifiedA11yFeed {
  readonly payload: DshA11yUpdatePayload
  readonly digest: string
}

/** A feed, signature, schema, or address failed validation. */
export class A11yUpdateManifestError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateReleaseUrl(value: string, origin: string): string {
  let parsed: URL
  try { parsed = new URL(value) } catch { throw new A11yUpdateManifestError('update feed: invalid artifact URL') }
  const allowed = new URL(origin)
  if (parsed.protocol !== 'https:' || parsed.origin !== allowed.origin || !parsed.pathname.startsWith(allowed.pathname)
    || parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new A11yUpdateManifestError('update feed: artifact URL is outside the configured release origin')
  }
  return value
}

function validateReleaseNotesUrl(value: string): string {
  let parsed: URL
  try { parsed = new URL(value) } catch { throw new A11yUpdateManifestError('update feed: invalid release notes URL') }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
    throw new A11yUpdateManifestError('update feed: release notes URL must use HTTPS')
  }
  return value
}

/**
 * Parse and validate a feed payload without verifying its publisher.
 * @param value - Untrusted payload object.
 * @param origin - HTTPS release site and path prefix owned by the application.
 * @returns A validated payload whose artifact targets are unambiguous.
 */
export function parseA11yUpdatePayload(value: unknown, origin: string): DshA11yUpdatePayload {
  if (!isRecord(value)) throw new A11yUpdateManifestError('update feed: payload is not an object')
  if (typeof value.publishedAt !== 'string' || Number.isNaN(Date.parse(value.publishedAt))) {
    throw new A11yUpdateManifestError('update feed: invalid publication time')
  }
  const parsed = value.action === 'rollback' ? rollbackPayloadSchema.safeParse(value) : updatePayloadSchema.safeParse(value)
  if (!parsed.success) throw new A11yUpdateManifestError('update feed: payload failed schema validation')
  const seen = new Set<string>()
  for (const artifact of parsed.data.artifacts) {
    const target = `${artifact.platform}/${artifact.architecture}`
    if (seen.has(target)) throw new A11yUpdateManifestError('update feed: duplicate target artifact')
    seen.add(target)
    validateReleaseUrl(artifact.url, origin)
  }
  validateReleaseNotesUrl(parsed.data.releaseNotesUrl)
  return parsed.data
}

/**
 * Verify the exact signed bytes and then parse the contained update payload.
 * @param raw - Envelope bytes from the HTTPS feed.
 * @param publicKey - Base64 DER SubjectPublicKeyInfo pinned in the application.
 * @param origin - Allowed HTTPS release site and path prefix.
 * @returns Verified payload and raw-document digest.
 */
export function verifyA11yUpdateFeed(raw: Uint8Array, publicKey: string, origin: string): VerifiedA11yFeed {
  if (raw.byteLength > DSH_A11Y_FEED_MAX_BYTES) throw new A11yUpdateManifestError('update feed: document is too large')
  let unsigned: unknown
  try { unsigned = JSON.parse(new TextDecoder().decode(raw)) } catch { throw new A11yUpdateManifestError('update feed: invalid JSON') }
  const envelope = feedEnvelopeSchema.safeParse(unsigned)
  if (!envelope.success) throw new A11yUpdateManifestError('update feed: unsupported envelope')
  const payloadBytes = Buffer.from(envelope.data.payload, 'base64url')
  const signature = Buffer.from(envelope.data.signature, 'base64url')
  if (signature.byteLength !== 64 || payloadBytes.byteLength === 0 || payloadBytes.toString('base64url') !== envelope.data.payload) {
    throw new A11yUpdateManifestError('update feed: invalid signature encoding')
  }
  let key
  try { key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }) }
  catch { throw new A11yUpdateManifestError('update feed: invalid configured public key') }
  if (!verify(null, payloadBytes, key, signature)) throw new A11yUpdateManifestError('update feed: signature does not match this publisher')
  let parsed: unknown
  try { parsed = JSON.parse(payloadBytes.toString('utf8')) } catch { throw new A11yUpdateManifestError('update feed: payload is not JSON') }
  return { payload: parseA11yUpdatePayload(parsed, origin), digest: createHash('sha256').update(raw).digest('hex') }
}

/**
 * Create signed feed bytes using the release-only private key.
 * @param payload - Validated payload to publish.
 * @param privateKeyPem - PKCS#8 Ed25519 private key held outside the repository.
 * @returns Newline-terminated envelope bytes.
 */
export function createA11yUpdateFeed(payload: DshA11yUpdatePayload, privateKeyPem: string): Buffer {
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8')
  const signature = sign(null, payloadBytes, createPrivateKey(privateKeyPem))
  return Buffer.from(`${JSON.stringify({
    schemaVersion: DSH_A11Y_FEED_SCHEMA_VERSION,
    payload: payloadBytes.toString('base64url'),
    signature: signature.toString('base64url'),
  })}\n`, 'utf8')
}

/** Decision derived from the signed feed and the installed version. */
export type A11yUpdateOffer =
  | { readonly kind: 'none' }
  | { readonly kind: 'update' | 'rollback'; readonly version: string; readonly artifact: DshA11yUpdateArtifact }

/**
 * Select one artifact and decide whether it is an eligible newer version or a permitted rollback.
 * @param payload - Verified feed instructions.
 * @param currentVersion - Exact version reported by the installed application.
 * @param platform - Current Node platform name.
 * @param architecture - Current Node architecture name.
 * @returns The offered action and artifact, or no offer.
 */
export function selectA11yUpdate(
  payload: DshA11yUpdatePayload,
  currentVersion: string,
  platform: string,
  architecture: string,
): A11yUpdateOffer {
  const version = payload.version
  const eligible = payload.action === 'update'
    ? valid(currentVersion) !== null && gt(version, currentVersion)
    : valid(currentVersion) !== null && lt(version, currentVersion) && payload.fromVersions.includes(currentVersion)
  if (!eligible) return { kind: 'none' }
  const artifact = payload.artifacts.find(item => item.platform === platform && item.architecture === architecture)
  if (artifact === undefined) return { kind: 'none' }
  return { kind: payload.action, version, artifact }
}
