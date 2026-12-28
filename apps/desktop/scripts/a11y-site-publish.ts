/** Refresh the DSH A11y website from the currently signed feed without publishing a release. */
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import {
  DSH_A11Y_PUBLIC_GITHUB_URL,
  DSH_A11Y_UPDATE_ORIGIN,
  DSH_A11Y_UPDATE_PATH,
  DSH_A11Y_UPDATE_PUBLIC_KEY,
} from '../src/updates/a11y/config.ts'
import { verifyA11yUpdateFeed } from '../src/updates/a11y/manifest.ts'
import { a11ySiteInstallCommands, writeA11ySite } from './a11y-site.ts'
import { fetchA11yReleaseNotesHtml, releaseNotesFragment } from './a11y-release-notes.ts'

const releaseRoot = `${DSH_A11Y_UPDATE_ORIGIN}${DSH_A11Y_UPDATE_PATH}`
const remoteRoot = '/var/www/nicolingus.dk/dsh-a11y'
const args = parseArgs({ options: { deploy: { type: 'boolean', default: false } }, strict: true })

function readFeed(): ReturnType<typeof verifyA11yUpdateFeed> {
  const result = spawnSync('curl', ['-fsSL', `${releaseRoot}stable.json`], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`curl failed: ${String(result.stderr || result.stdout).trim()}`)
  return verifyA11yUpdateFeed(Buffer.from(String(result.stdout), 'utf8'), DSH_A11Y_UPDATE_PUBLIC_KEY, releaseRoot)
}

const feed = readFeed()
const releaseNotesHtml = releaseNotesFragment(await fetchA11yReleaseNotesHtml(feed.payload.version))
const staging = await mkdtemp(join(tmpdir(), 'dsh-a11y-site-'))
try {
  const siteFiles = await writeA11ySite(staging, feed.payload, releaseNotesHtml, DSH_A11Y_PUBLIC_GITHUB_URL)
  if (!args.values.deploy) {
    console.log(`Prepared ${staging} for DSH A11y ${feed.payload.version}`)
  } else {
    if (readFeed().digest !== feed.digest) throw new Error('feed changed while preparing the site; run again')
    const remoteStage = `/home/chojiro/dsh-a11y-site-${process.pid}-${Date.now()}`
    const prepared = spawnSync('ssh', ['pi', `mkdir -m 700 -p ${remoteStage}`], { encoding: 'utf8' })
    if (prepared.status !== 0) throw new Error(`ssh failed: ${String(prepared.stderr || prepared.stdout).trim()}`)
    const copied = spawnSync('scp', ['-r', `${staging}/.`, `pi:${remoteStage}/`], { encoding: 'utf8' })
    if (copied.status !== 0) throw new Error(`scp failed: ${String(copied.stderr || copied.stdout).trim()}`)
    const script = `set -eu
root='${remoteRoot}'
stage='${remoteStage}'
${a11ySiteInstallCommands(siteFiles)}
rm -rf "$stage"
`
    const deployed = spawnSync('ssh', ['pi', 'bash', '-s'], { encoding: 'utf8', input: script })
    if (deployed.status !== 0) throw new Error(`site update failed: ${String(deployed.stderr || deployed.stdout).trim()}`)
    console.log(`Updated the site for DSH A11y ${feed.payload.version}; feed unchanged`)
  }
} finally {
  await rm(staging, { recursive: true, force: true })
}
