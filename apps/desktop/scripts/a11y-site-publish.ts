/** Refresh the DSH A11y website from the currently signed feed without publishing a release. */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
import {
  A11Y_SITE_CSS,
  renderA11yDownloads,
  renderA11yGuides,
  renderA11yHome,
  renderA11yPlugins,
  renderA11yReleaseNotes,
  renderRepliesAfterCollapseGuide,
  renderScreenReaderGuide,
  renderSignetMemory,
  renderWorkDetailsGuide,
  renderWorkspaceHistory,
} from './a11y-site.ts'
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
  await mkdir(join(staging, 'plugins', 'workspace-history'), { recursive: true })
  await mkdir(join(staging, 'plugins', 'signet-memory'), { recursive: true })
  await mkdir(join(staging, 'release-notes'), { recursive: true })
  await mkdir(join(staging, 'downloads'), { recursive: true })
  await mkdir(join(staging, 'guides', 'replies-after-collapse'), { recursive: true })
  await mkdir(join(staging, 'guides', 'screen-reader-basics'), { recursive: true })
  await mkdir(join(staging, 'guides', 'work-details'), { recursive: true })
  const rendered = renderA11yHome(feed.payload, DSH_A11Y_PUBLIC_GITHUB_URL)
  await writeFile(join(staging, 'index.html'), rendered)
  await writeFile(join(staging, 'site.css'), A11Y_SITE_CSS)
  await writeFile(join(staging, 'downloads', 'index.html'), renderA11yDownloads(feed.payload, DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'index.html'), renderA11yGuides(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'screen-reader-basics', 'index.html'), renderScreenReaderGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'work-details', 'index.html'), renderWorkDetailsGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'replies-after-collapse', 'index.html'), renderRepliesAfterCollapseGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'release-notes', 'index.html'), renderA11yReleaseNotes(feed.payload, releaseNotesHtml, DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'index.html'), renderA11yPlugins(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'workspace-history', 'index.html'), renderWorkspaceHistory(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'signet-memory', 'index.html'), renderSignetMemory(DSH_A11Y_PUBLIC_GITHUB_URL))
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
sudo install -o www-data -g www-data -m 0644 "$stage/index.html" "$root/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/site.css" "$root/site.css"
sudo install -d -o www-data -g www-data -m 0755 "$root/downloads"
sudo install -o www-data -g www-data -m 0644 "$stage/downloads/index.html" "$root/downloads/index.html"
sudo install -d -o www-data -g www-data -m 0755 "$root/guides" "$root/guides/screen-reader-basics" "$root/guides/work-details" "$root/guides/replies-after-collapse"
sudo install -o www-data -g www-data -m 0644 "$stage/guides/index.html" "$root/guides/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/guides/screen-reader-basics/index.html" "$root/guides/screen-reader-basics/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/guides/work-details/index.html" "$root/guides/work-details/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/guides/replies-after-collapse/index.html" "$root/guides/replies-after-collapse/index.html"
sudo install -d -o www-data -g www-data -m 0755 "$root/release-notes"
sudo install -o www-data -g www-data -m 0644 "$stage/release-notes/index.html" "$root/release-notes/index.html"
sudo install -d -o www-data -g www-data -m 0755 "$root/plugins" "$root/plugins/workspace-history" "$root/plugins/signet-memory"
sudo install -o www-data -g www-data -m 0644 "$stage/plugins/index.html" "$root/plugins/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/plugins/workspace-history/index.html" "$root/plugins/workspace-history/index.html"
sudo install -o www-data -g www-data -m 0644 "$stage/plugins/signet-memory/index.html" "$root/plugins/signet-memory/index.html"
rm -rf "$stage"
`
    const deployed = spawnSync('ssh', ['pi', 'bash', '-s'], { encoding: 'utf8', input: script })
    if (deployed.status !== 0) throw new Error(`site update failed: ${String(deployed.stderr || deployed.stdout).trim()}`)
    console.log(`Updated the site for DSH A11y ${feed.payload.version}; feed unchanged`)
  }
} finally {
  await rm(staging, { recursive: true, force: true })
}
