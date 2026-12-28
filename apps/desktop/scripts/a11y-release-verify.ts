/** Check or verify the published DSH A11y feed, pages, and installer through the public trust anchor. */
import { createHash } from 'node:crypto'
import {
  DSH_A11Y_UPDATE_ORIGIN,
  DSH_A11Y_UPDATE_PATH,
  DSH_A11Y_UPDATE_PUBLIC_KEY,
} from '../src/updates/a11y/config.ts'
import { verifyA11yUpdateFeed } from '../src/updates/a11y/manifest.ts'

const root = `${DSH_A11Y_UPDATE_ORIGIN}${DSH_A11Y_UPDATE_PATH}`

async function fetchOk(url: string | URL): Promise<Response> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Fetch failed (${response.status}): ${url}`)
  return response
}

async function main(): Promise<void> {
  const [mode, expectedVersion, expectedHash] = process.argv.slice(2)
  if ((mode !== 'status' && mode !== 'verify') || expectedVersion === undefined || expectedHash === undefined) {
    throw new Error('usage: a11y-release-verify.ts <status|verify> VERSION SHA256')
  }
  const feed = verifyA11yUpdateFeed(
    Buffer.from(await (await fetchOk(new URL('stable.json', root))).text(), 'utf8'),
    DSH_A11Y_UPDATE_PUBLIC_KEY,
    root,
  )
  const payload = feed.payload
  const matching = payload.action === 'update' && payload.version === expectedVersion
    && payload.artifacts.some(entry => entry.platform === 'win32' && entry.architecture === 'x64' && entry.sha256 === expectedHash)
  if (mode === 'status') {
    if (payload.version === expectedVersion) {
      if (!matching) {
        console.error(`Published feed is ${expectedVersion} but with a different installer.`)
        process.exitCode = 3
        return
      }
      console.log(JSON.stringify({ state: 'published', version: payload.version, sequence: payload.sequence }))
    } else {
      console.log(JSON.stringify({ state: 'not-published', version: payload.version, sequence: payload.sequence }))
    }
    return
  }
  if (!matching) throw new Error(`Published feed does not offer ${expectedVersion} with the verified installer`)
  const homeHtml = await (await fetchOk(root)).text()
  if (!homeHtml.includes(expectedVersion)) throw new Error('The public home page does not name this version')
  await fetchOk(new URL('release-notes/', root))
  await fetchOk(new URL('downloads/', root))
  const artifact = payload.artifacts.find(entry => entry.sha256 === expectedHash)
  if (artifact === undefined) throw new Error('Published feed artifact is missing')
  const installer = await fetchOk(artifact.url)
  if (installer.body === null) throw new Error('Published installer response has no body')
  const hash = createHash('sha256')
  let length = 0
  for await (const chunk of installer.body) {
    hash.update(chunk)
    length += chunk.length
  }
  const digest = hash.digest('hex')
  if (digest !== expectedHash || length !== artifact.size) {
    throw new Error(`Public installer mismatch: ${digest} (${length} bytes)`)
  }
  console.log(JSON.stringify({ state: 'verified', version: payload.version, sequence: payload.sequence, sha256: digest, size: length }))
}

await main()
