/** Build, sign, and optionally publish a DSH A11y update release to the Pi. */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  createA11yUpdateFeed,
  verifyA11yUpdateFeed,
  type DshA11yUpdatePayload,
} from '../src/updates/a11y/manifest.ts'
import {
  DSH_A11Y_UPDATE_ORIGIN,
  DSH_A11Y_UPDATE_PATH,
  DSH_A11Y_UPDATE_PUBLIC_KEY,
  DSH_A11Y_PUBLIC_GITHUB_URL,
  dshA11yReleaseNotesUrl,
} from '../src/updates/a11y/config.ts'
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
const remotePublishLock = '/home/chojiro/dsh-a11y-publish.lock'
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

function fail(message: string): never {
  throw new Error(message)
}

function run(command: string, args: string[], input?: string): ReturnType<typeof spawnSync> {
  const result = spawnSync(command, args, { encoding: 'utf8', input })
  if (result.status !== 0) fail(`${command} failed: ${String(result.stderr || result.stdout).trim()}`)
  return result
}

function validateVersion(value: string): string {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/u.test(value)) fail('version must be a semver value without build metadata')
  return value
}

function currentRemoteFeed(): { raw: Buffer; sequence: number } | undefined {
  const result = run('ssh', ['pi', `if test -s ${remoteRoot}/stable.json; then cat ${remoteRoot}/stable.json; fi`])
  const output = Buffer.from(String(result.stdout), 'utf8')
  if (output.length === 0) return undefined
  const verified = verifyA11yUpdateFeed(output, DSH_A11Y_UPDATE_PUBLIC_KEY, releaseRoot)
  return { raw: output, sequence: verified.payload.sequence }
}

const args = parseArgs({
  options: {
    installer: { type: 'string' },
    version: { type: 'string' },
    'private-key': { type: 'string' },
    'rollback-from': { type: 'string' },
    'reset-sequence': { type: 'boolean', default: false },
    deploy: { type: 'boolean', default: false },
  },
  strict: true,
})
const installer = args.values.installer
const versionInput = args.values.version
const privateKeyPath = args.values['private-key']
if (installer === undefined || versionInput === undefined || privateKeyPath === undefined) {
  fail('usage: a11y-feed.ts --installer PATH --version VERSION --private-key PATH [--rollback-from VERSIONS] [--reset-sequence] [--deploy]')
}
const version = validateVersion(versionInput)
const installerPath = resolve(installer)
const privateKey = resolve(privateKeyPath)
if (!isAbsolute(privateKey) || !relative(repositoryRoot, privateKey).startsWith('..')) fail('the update-signing private key must stay outside the checkout')
const installerInfo = await stat(installerPath).catch(() => fail(`installer not found: ${installerPath}`))
if (!installerInfo.isFile()) fail(`installer is not a regular file: ${installerPath}`)
const installerName = basename(installerPath)
if (!/^[A-Za-z0-9][A-Za-z0-9._-]+\.exe$/u.test(installerName)) fail('installer basename contains unsupported characters')
const installerHashState = createHash('sha256')
for await (const chunk of createReadStream(installerPath)) installerHashState.update(chunk)
const installerHash = installerHashState.digest('hex')
const prior = args.values.deploy ? currentRemoteFeed() : undefined
const sequence = args.values['reset-sequence'] ? 1 : (prior?.sequence ?? 0) + 1
const fromVersions = args.values['rollback-from']?.split(',').map(value => validateVersion(value))
if (fromVersions !== undefined && fromVersions.length === 0) fail('--rollback-from requires at least one version')
const payload: DshA11yUpdatePayload = fromVersions === undefined
  ? {
    sequence, action: 'update', version,
    publishedAt: new Date().toISOString(),
    releaseNotesUrl: dshA11yReleaseNotesUrl(version),
    artifacts: [{
      platform: 'win32', architecture: 'x64', installer: 'inno-setup',
      url: `${releaseRoot}releases/${version}/${installerName}`,
      size: installerInfo.size, sha256: installerHash,
    }],
  }
  : {
    sequence, action: 'rollback', version, fromVersions,
    publishedAt: new Date().toISOString(),
    releaseNotesUrl: dshA11yReleaseNotesUrl(version),
    artifacts: [{
      platform: 'win32', architecture: 'x64', installer: 'inno-setup',
      url: `${releaseRoot}releases/${version}/${installerName}`,
      size: installerInfo.size, sha256: installerHash,
    }],
  }
const signed = createA11yUpdateFeed(payload, await readFile(privateKey, 'utf8'))
verifyA11yUpdateFeed(signed, DSH_A11Y_UPDATE_PUBLIC_KEY, releaseRoot)

const staging = await mkdtemp(join(tmpdir(), 'dsh-a11y-publish-'))
try {
  await mkdir(join(staging, 'releases', version), { recursive: true })
  await copyFile(installerPath, join(staging, 'releases', version, installerName))
  await writeFile(join(staging, 'stable.json'), signed)
  const releaseNotesHtml = releaseNotesFragment(await fetchA11yReleaseNotesHtml(version))
  const rendered = renderA11yHome(payload, DSH_A11Y_PUBLIC_GITHUB_URL)
  await writeFile(join(staging, 'index.html'), rendered)
  await writeFile(join(staging, 'site.css'), A11Y_SITE_CSS)
  await mkdir(join(staging, 'downloads'), { recursive: true })
  await writeFile(join(staging, 'downloads', 'index.html'), renderA11yDownloads(payload, DSH_A11Y_PUBLIC_GITHUB_URL))
  await mkdir(join(staging, 'guides', 'replies-after-collapse'), { recursive: true })
  await mkdir(join(staging, 'guides', 'screen-reader-basics'), { recursive: true })
  await mkdir(join(staging, 'guides', 'work-details'), { recursive: true })
  await writeFile(join(staging, 'guides', 'index.html'), renderA11yGuides(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'screen-reader-basics', 'index.html'), renderScreenReaderGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'work-details', 'index.html'), renderWorkDetailsGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'guides', 'replies-after-collapse', 'index.html'), renderRepliesAfterCollapseGuide(DSH_A11Y_PUBLIC_GITHUB_URL))
  await mkdir(join(staging, 'plugins', 'workspace-history'), { recursive: true })
  await mkdir(join(staging, 'plugins', 'signet-memory'), { recursive: true })
  await mkdir(join(staging, 'release-notes'), { recursive: true })
  await writeFile(join(staging, 'release-notes', 'index.html'), renderA11yReleaseNotes(payload, releaseNotesHtml, DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'index.html'), renderA11yPlugins(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'workspace-history', 'index.html'), renderWorkspaceHistory(DSH_A11Y_PUBLIC_GITHUB_URL))
  await writeFile(join(staging, 'plugins', 'signet-memory', 'index.html'), renderSignetMemory(DSH_A11Y_PUBLIC_GITHUB_URL))
  if (!args.values.deploy) {
    console.log(`Prepared ${staging}`)
    console.log(`version=${version} sequence=${sequence} sha256=${installerHash}`)
  } else {
    const remoteStage = `/home/chojiro/dsh-a11y-publish-${process.pid}-${Date.now()}`
    run('ssh', ['pi', `mkdir -m 700 -p ${remoteStage}`])
    run('scp', ['-r', `${staging}/.`, `pi:${remoteStage}/`])
    const expected = prior === undefined ? 'absent' : createHash('sha256').update(prior.raw).digest('hex')
    // The initial feed read only chooses a candidate sequence. This exclusive server-side lock
    // covers the authoritative previous-feed hash check and the final stable.json replacement.
    // A competing publisher fails that compare instead of publishing a conflicting sequence.
    const script = `set -eu
root='${remoteRoot}'
stage='${remoteStage}'
version='${version}'
file='${installerName}'
expected='${expected}'
manifest_hash='${installerHash}'
if [ "$expected" = absent ]; then
  if sudo test -e "$root/stable.json"; then echo 'feed changed during publication' >&2; exit 42; fi
else
  actual=$(sudo sha256sum "$root/stable.json" | awk '{print $1}')
  if [ "$actual" != "$expected" ]; then echo 'feed changed during publication' >&2; exit 42; fi
fi
sudo install -d -o www-data -g www-data -m 0755 "$root" "$root/releases" "$root/releases/$version"
existing="$root/releases/$version/$file"
if sudo test -e "$existing"; then
  actual=$(sudo sha256sum "$existing" | awk '{print $1}')
  if [ "$actual" != "$manifest_hash" ]; then echo 'published version already has different bytes' >&2; exit 43; fi
else
  sudo install -o www-data -g www-data -m 0644 "$stage/releases/$version/$file" "$existing"
fi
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
cat > "$stage/dsh-a11y.conf" <<'EOF'
<Directory "/var/www/nicolingus.dk/dsh-a11y">
    Options -Indexes +FollowSymLinks
    AllowOverride None
    Require all granted
    <Files "stable.json">
        Header set Cache-Control "no-store, max-age=0"
    </Files>
</Directory>
EOF
sudo install -o root -g root -m 0644 "$stage/dsh-a11y.conf" /etc/apache2/conf-available/dsh-a11y.conf
sudo a2enconf dsh-a11y >/dev/null
sudo apache2ctl configtest
sudo systemctl reload apache2
sudo install -o www-data -g www-data -m 0644 "$stage/stable.json" "$root/.stable.json.new"
sudo mv "$root/.stable.json.new" "$root/stable.json"
rm -rf "$stage"
`
    run('ssh', ['pi', `flock -w 300 -x ${remotePublishLock} bash -s`], script)
    const published = run('curl', ['-fsSL', `${releaseRoot}stable.json`])
    verifyA11yUpdateFeed(Buffer.from(String(published.stdout), 'utf8'), DSH_A11Y_UPDATE_PUBLIC_KEY, releaseRoot)
    console.log(`Published ${releaseRoot} version=${version} sequence=${sequence} sha256=${installerHash}`)
  }
} finally {
  await rm(staging, { recursive: true, force: true })
}
