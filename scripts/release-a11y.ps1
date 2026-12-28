#requires -Version 7.0
<#
.SYNOPSIS
Builds, releases, signs and publishes the current DSH A11y version.

.DESCRIPTION
Run this from a clean `main` checkout after the version bump has been pushed. The per-version state
directory is a cache, not an authority: every reuse is checked against the matching GitHub Release
or a fresh download from the successful workflow run for this exact commit and version. Existing
Releases and the signed public feed make reruns idempotent without rebuilding.

The state directory defaults to $env:LOCALAPPDATA\DSH-A11y-release\state\v<version>. It keeps the
verified installer, verified state and a previous state backup while a release is incomplete. A
verified complete release can be pruned explicitly with -PruneCompletedInstaller, retaining the
small metadata for idempotent verification. The update-signing key stays in its separate
%LOCALAPPDATA%\DSH-A11y\signing directory.

.PARAMETER Version
The released version. It must match package.json on the pushed main commit.

.PARAMETER NotesFile
The untracked release-notes draft. Defaults to the sibling LOCAL-NOTES draft for this version.

.PARAMETER PrivateKey
The local update-signing key. Defaults to the standard per-user DSH-A11y signing location.

.PARAMETER StateDirectory
The per-version cache and state directory. It must not be shared by two versions.

.PARAMETER DryRun
Check local and GitHub preconditions, then stop without dispatching or publishing.

.PARAMETER PruneCompletedInstaller
After this run has verified the release and public feed as complete, delete the cached installer
binary while keeping the state that lets the same command verify idempotently on a later run.

.EXAMPLE
.\scripts\release-a11y.ps1 -Version 1.0.4

.EXAMPLE
.\scripts\release-a11y.ps1 -Version 1.0.4 -DryRun

.EXAMPLE
.\scripts\release-a11y.ps1 -Version 1.0.4 -PruneCompletedInstaller
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$')]
    [string]$Version,

    [string]$NotesFile,

    [string]$PrivateKey,

    [string]$StateDirectory,

    [switch]$DryRun,

    [switch]$PruneCompletedInstaller,

    [ValidateRange(1, 180)]
    [int]$WaitMinutes = 180,

    [ValidateRange(5, 120)]
    [int]$PollSeconds = 20
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

if (-not $IsWindows) {
    throw 'release-a11y.ps1 is for the Windows local release workstation.'
}

$Repository = 'chojiro/deepseek-harness'
$Workflow = 'dsh-a11y-installer.yml'
$RepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$Tag = "dsh-v$Version"
$ArtifactName = "dsh-a11y-$Version-win-x64-unsigned"
$InstallerName = "$ArtifactName.exe"
$ArtifactMetadataName = 'dsh-a11y-artifact.json'
$ReleaseMutexName = 'Local\DSH-A11y-release'

if (-not $NotesFile) {
    $NotesFile = Join-Path (Join-Path (Split-Path -Parent $RepoRoot) 'LOCAL-NOTES') "draft-dsh-a11y-$Version.md"
}
if (-not $PrivateKey) {
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is unavailable; pass -PrivateKey explicitly.' }
    $PrivateKey = Join-Path $env:LOCALAPPDATA 'DSH-A11y\signing\update-ed25519.pem'
}
if (-not $StateDirectory) {
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is unavailable; pass -StateDirectory explicitly.' }
    $StateDirectory = Join-Path $env:LOCALAPPDATA "DSH-A11y-release\state\v$Version"
}
$NotesFile = [IO.Path]::GetFullPath($NotesFile)
$PrivateKey = [IO.Path]::GetFullPath($PrivateKey)
$StateDirectory = [IO.Path]::GetFullPath($StateDirectory)
$StateFile = Join-Path $StateDirectory 'state.json'
$VerifiedInstaller = Join-Path $StateDirectory $InstallerName

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-GhJson {
    param([string[]]$Arguments)
    $text = (& gh @Arguments) -join "`n"
    if ($LASTEXITCODE -ne 0) {
        throw "gh $($Arguments[0]) failed (exit $LASTEXITCODE)."
    }
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    return $text | ConvertFrom-Json
}

function Get-A11yRuns {
    $text = (& gh run list --repo $Repository --workflow $Workflow --branch main --limit 50 `
        --json databaseId,headSha,status,conclusion,url) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Could not list DSH A11y installer workflow runs.' }
    if ([string]::IsNullOrWhiteSpace($text)) { return @() }
    return @($text | ConvertFrom-Json)
}

function Get-ExistingRelease {
    $text = (& gh release list --repo $Repository --limit 100 --json tagName) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Could not list GitHub Releases.' }
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    $listed = @($text | ConvertFrom-Json | Where-Object { $_.tagName -eq $Tag })
    if ($listed.Count -eq 0) { return $null }
    return Get-GhJson -Arguments @('release', 'view', $Tag, '--repo', $Repository,
        '--json', 'url,tagName,targetCommitish,isDraft,isPrerelease,assets')
}

function Get-ReleaseAsset($Release, [string]$Head) {
    if ($Release.tagName -ne $Tag -or $Release.targetCommitish -ne $Head -or
        $Release.isDraft -or $Release.isPrerelease) {
        throw "GitHub Release $Tag does not match $Version at ${Head}."
    }
    $asset = @($Release.assets | Where-Object { $_.name -eq $InstallerName })
    if ($asset.Count -ne 1 -or [long]$asset[0].size -le 0) {
        throw "GitHub Release $Tag does not contain exactly one $InstallerName asset."
    }
    if ([string]$asset[0].digest -notmatch '^sha256:[0-9a-f]{64}$') {
        throw "GitHub Release $Tag has no valid SHA-256 asset digest."
    }
    return $asset[0]
}

function Rename-CorruptState([string]$Path) {
    $quarantine = "$Path.corrupt-$(Get-Date -Format 'yyyyMMddHHmmssfff')-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    Move-Item -LiteralPath $Path -Destination $quarantine -Force
    Write-Warning "Ignored unreadable release state: moved $Path to $quarantine."
}

function Test-ReleaseStateShape($State) {
    try {
        if ($null -eq $State -or $State.schemaVersion -ne 2) { return $false }
        if ($State.status -notin @('artifact-verified', 'complete')) { return $false }
        if ($State.version -isnot [string] -or $State.commit -isnot [string]) { return $false }
        if ($State.installerName -ne $InstallerName) { return $false }
        if ([string]$State.installerSha256 -notmatch '^[0-9a-f]{64}$') { return $false }
        if ([long]$State.installerSize -le 0) { return $false }
        if ($State.installerRetained -isnot [bool]) { return $false }
        if ($State.releaseUrl -isnot [string] -or $State.completedAt -isnot [string]) { return $false }
        if ($State.runId -isnot [string] -or $State.runUrl -isnot [string]) { return $false }
        return $true
    }
    catch {
        return $false
    }
}

function Read-ReleaseState([switch]$InspectOnly) {
    if (-not (Test-Path -LiteralPath $StateFile -PathType Leaf)) { return $null }
    $parsed = $null
    try {
        $parsed = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
    }
    catch {
        if ($InspectOnly) { Write-Warning "Ignoring unreadable release state during dry run: $StateFile" }
        else { Rename-CorruptState $StateFile }
        return $null
    }
    if (-not (Test-ReleaseStateShape $parsed)) {
        if ($InspectOnly) { Write-Warning "Ignoring malformed release state during dry run: $StateFile" }
        else { Rename-CorruptState $StateFile }
        return $null
    }
    if ($parsed.version -ne $Version -or $parsed.commit -ne $head) {
        throw "Saved release state at $StateFile does not match $Version at ${head}. Refusing to reuse it."
    }
    return $parsed
}

function Write-State($State) {
    New-Item -ItemType Directory -Force -Path $StateDirectory | Out-Null
    $temporary = Join-Path $StateDirectory (".state-{0}.tmp" -f [guid]::NewGuid().ToString('N'))
    $json = ($State | ConvertTo-Json -Depth 5) + [Environment]::NewLine
    [IO.File]::WriteAllText($temporary, $json, [Text.UTF8Encoding]::new($false))
    try {
        [IO.File]::Move($temporary, $StateFile, $true)
    }
    finally {
        if (Test-Path -LiteralPath $temporary) {
            Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue
        }
    }
}

function Test-CachedInstaller([string]$Hash, [long]$Size) {
    if (-not (Test-Path -LiteralPath $VerifiedInstaller -PathType Leaf)) { return $false }
    $actualHash = (Get-FileHash -LiteralPath $VerifiedInstaller -Algorithm SHA256).Hash.ToLowerInvariant()
    $actualSize = (Get-Item -LiteralPath $VerifiedInstaller).Length
    return $actualHash -eq $Hash -and $actualSize -eq $Size
}

function Assert-Command([string]$Name) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Required command not found on PATH: $Name"
    }
}

Assert-Command gh
Assert-Command node
Assert-Command git

if (-not (Test-Path -LiteralPath $NotesFile -PathType Leaf)) {
    throw "Release notes file not found: $NotesFile. Create the untracked draft before releasing."
}
$notes = Get-Content -LiteralPath $NotesFile -Raw
if ([string]::IsNullOrWhiteSpace($notes)) { throw "Release notes file is empty: $NotesFile" }
if ($notes -notmatch "(?m)^#\s+DSH A11y\s+$([regex]::Escape($Version))\s*$") {
    throw "Release notes must start with a '# DSH A11y $Version' heading: $NotesFile"
}
if (-not (Test-Path -LiteralPath $PrivateKey -PathType Leaf)) {
    throw "Update-signing key not found: $PrivateKey"
}

$releaseMutex = [System.Threading.Mutex]::new($false, $ReleaseMutexName)
$releaseLockHeld = $false
Push-Location -LiteralPath $RepoRoot
try {
    try {
        $releaseLockHeld = $releaseMutex.WaitOne(0)
    }
    catch [System.Threading.AbandonedMutexException] {
        $releaseLockHeld = $true
        Write-Warning 'Recovered an abandoned local DSH A11y release lock.'
    }
    if (-not $releaseLockHeld) {
        throw 'Another release-a11y.ps1 invocation is already running on this machine.'
    }

    $branch = ((& git branch --show-current) -join "`n").Trim()
    if ($LASTEXITCODE -ne 0 -or $branch -ne 'main') {
        throw "Run this script from a main checkout (current branch: '$branch')."
    }
    $dirty = @(& git status --porcelain --untracked-files=no)
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the Git worktree.' }
    if ($dirty.Count -gt 0) {
        throw "Tracked worktree changes are present. Commit or remove them before releasing:`n$($dirty -join "`n")"
    }
    $head = ((& git rev-parse HEAD) -join "`n").Trim()
    & git fetch --quiet origin main
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch origin/main.' }
    $remoteHead = ((& git rev-parse origin/main) -join "`n").Trim()
    if ($remoteHead -ne $head) {
        throw "main does not match origin/main ($head != $remoteHead). Push or pull before releasing."
    }
    $package = Get-Content -LiteralPath (Join-Path $RepoRoot 'package.json') -Raw | ConvertFrom-Json
    if ($package.version -ne $Version) {
        throw "package.json is $($package.version), not $Version. Bump and push the version first."
    }
    & gh auth status --hostname github.com *> $null
    if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI is not authenticated. Run gh auth login first.' }

    $state = Read-ReleaseState -InspectOnly:$DryRun
    $existingRelease = Get-ExistingRelease

    Write-Host "DSH A11y $Version at $head"
    Write-Host "  Release notes: $NotesFile"
    Write-Host "  Signing key:   $PrivateKey"
    Write-Host "  State:         $StateDirectory"
    Write-Host "  GitHub Release: $(if ($null -ne $existingRelease) { 'exists' } else { 'absent' })"
    Write-Host "  Cached state:   $(if ($null -ne $state) { $state.status } else { 'absent' })"
    if ($DryRun) {
        Write-Host 'Dry run: preflight passed. No workflow was dispatched and nothing was published.'
        return
    }

    $release = $existingRelease
    $expectedHash = $null
    $installerSize = [long]0

    if ($null -eq $release) {
        $remoteTag = (& git ls-remote --tags origin "refs/tags/$Tag") -join "`n"
        if ($LASTEXITCODE -ne 0) { throw "Could not check remote tag $Tag." }
        if (-not [string]::IsNullOrWhiteSpace($remoteTag)) {
            throw "Tag $Tag already exists on origin without a GitHub Release. Refusing to duplicate it."
        }

        $runs = @(Get-A11yRuns)
        $eligible = @($runs | Where-Object {
            $_.headSha -eq $head -and ($_.status -ne 'completed' -or $_.conclusion -eq 'success')
        })
        $run = $null
        if ($null -ne $state -and -not [string]::IsNullOrWhiteSpace([string]$state.runId)) {
            $run = @($eligible | Where-Object { [string]$_.databaseId -eq [string]$state.runId } | Select-Object -First 1)
            if ($run.Count -eq 0) { $run = $null } else { $run = $run[0] }
        }
        if ($null -eq $run -and $eligible.Count -gt 0) { $run = $eligible[0] }
        if ($null -eq $run) {
            $knownRuns = @{}
            foreach ($existing in $runs) { $knownRuns[[string]$existing.databaseId] = $true }
            Write-Step "Trigger $Workflow on main"
            & gh workflow run $Workflow --repo $Repository --ref main
            if ($LASTEXITCODE -ne 0) { throw 'Could not dispatch the DSH A11y installer workflow.' }
            $discoveryDeadline = [DateTime]::UtcNow.AddMinutes(2)
            while ($null -eq $run -and [DateTime]::UtcNow -lt $discoveryDeadline) {
                foreach ($candidate in @(Get-A11yRuns)) {
                    if ($candidate.headSha -eq $head -and -not $knownRuns.ContainsKey([string]$candidate.databaseId)) {
                        $run = $candidate
                        break
                    }
                }
                if ($null -eq $run) { Start-Sleep -Seconds 3 }
            }
            if ($null -eq $run) { throw 'Dispatched workflow did not produce a new run on this commit.' }
        } else {
            Write-Step "Reuse the existing workflow run $($run.databaseId) for $head"
        }
        Write-Host "  GitHub Actions: $($run.url)"

        $deadline = [DateTime]::UtcNow.AddMinutes($WaitMinutes)
        $lastStatus = ''
        $view = $null
        while ($true) {
            $view = Get-GhJson -Arguments @('run', 'view', [string]$run.databaseId, '--repo', $Repository,
                '--json', 'status,conclusion,url,headSha')
            if ($view.headSha -ne $head) {
                throw "Workflow run $($run.url) belongs to $($view.headSha), not ${head}."
            }
            if ($view.status -ne $lastStatus) {
                Write-Host "  GitHub Actions status: $($view.status)"
                $lastStatus = $view.status
            }
            if ($view.status -eq 'completed') { break }
            if ([DateTime]::UtcNow -ge $deadline) {
                throw "Timed out after $WaitMinutes minutes waiting for $($view.url)"
            }
            Start-Sleep -Seconds $PollSeconds
        }
        if ($view.conclusion -ne 'success') {
            throw "GitHub Actions run failed ($($view.conclusion)): $($view.url)"
        }

        Write-Step "Download a fresh artifact for workflow run $($run.databaseId)"
        New-Item -ItemType Directory -Force -Path $StateDirectory | Out-Null
        $incoming = Join-Path $StateDirectory (".incoming-{0}" -f [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $incoming | Out-Null
        try {
            & gh run download ([string]$run.databaseId) --repo $Repository --name $ArtifactName --dir $incoming
            if ($LASTEXITCODE -ne 0) { throw 'Could not download the installer artifact.' }
            $incomingInstaller = Join-Path $incoming $InstallerName
            if (-not (Test-Path -LiteralPath $incomingInstaller -PathType Leaf)) {
                throw "Artifact did not contain $InstallerName."
            }
            $sumsPath = Join-Path $incoming 'SHA256SUMS.txt'
            if (-not (Test-Path -LiteralPath $sumsPath -PathType Leaf)) { throw 'Artifact did not contain SHA256SUMS.txt.' }
            $sumLine = @(Get-Content -LiteralPath $sumsPath | Where-Object {
                $_ -match "\s$([regex]::Escape($InstallerName))$"
            }) | Select-Object -First 1
            if (-not $sumLine) { throw "SHA256SUMS.txt has no entry for $InstallerName." }
            $actualHash = (Get-FileHash -LiteralPath $incomingInstaller -Algorithm SHA256).Hash.ToLowerInvariant()
            $sumHash = (($sumLine -split '\s+')[0]).ToLowerInvariant()
            if ($sumHash -ne $actualHash) { throw "Installer SHA-256 mismatch: $actualHash != $sumHash" }
            $installerSize = (Get-Item -LiteralPath $incomingInstaller).Length
            $metadataPath = Join-Path $incoming $ArtifactMetadataName
            if (-not (Test-Path -LiteralPath $metadataPath -PathType Leaf)) {
                throw "Artifact did not contain $ArtifactMetadataName; it is not bound to a commit and version."
            }
            $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
            if ($metadata.schemaVersion -ne 1 -or $metadata.version -ne $Version -or $metadata.commit -ne $head -or
                $metadata.installer -ne $InstallerName -or ([string]$metadata.sha256).ToLowerInvariant() -ne $actualHash) {
                throw "Artifact provenance does not match requested $Version at ${head}."
            }
            foreach ($item in @(Get-ChildItem -LiteralPath $incoming -File)) {
                Move-Item -LiteralPath $item.FullName -Destination (Join-Path $StateDirectory $item.Name) -Force
            }
            $expectedHash = $actualHash
            $state = [pscustomobject][ordered]@{
                schemaVersion = 2
                version = $Version
                commit = $head
                runId = [string]$run.databaseId
                runUrl = [string]$view.url
                installerName = $InstallerName
                installerSha256 = $actualHash
                installerSize = $installerSize
                releaseUrl = ''
                feedSequence = 0
                status = 'artifact-verified'
                completedAt = ''
                installerRetained = $true
            }
            Write-State $state
            Write-Host "  Installer SHA-256: $actualHash ($installerSize bytes)"
        }
        finally {
            if (Test-Path -LiteralPath $incoming) {
                Remove-Item -LiteralPath $incoming -Recurse -Force -ErrorAction SilentlyContinue
            }
        }

        $release = Get-ExistingRelease
        if ($null -eq $release) {
            Write-Step "Create GitHub Release $Tag"
            & gh release create $Tag $VerifiedInstaller --repo $Repository --target $head --title "DSH A11y $Version" `
                --notes-file $NotesFile --latest
            if ($LASTEXITCODE -ne 0) { throw 'Could not create the GitHub Release.' }
            $release = Get-ExistingRelease
            if ($null -eq $release) { throw "GitHub Release $Tag was not found after creation." }
        } else {
            Write-Host "GitHub Release $Tag appeared while the workflow ran; validator will check it."
        }
        $releaseAsset = Get-ReleaseAsset $release $head
        if (([string]$releaseAsset.digest).Substring(7).ToLowerInvariant() -ne $expectedHash -or
            [long]$releaseAsset.size -ne $installerSize) {
            throw "GitHub Release $Tag does not match the verified workflow artifact for $head."
        }
    } else {
        $releaseAsset = Get-ReleaseAsset $release $head
        $expectedHash = ([string]$releaseAsset.digest).Substring(7).ToLowerInvariant()
        $installerSize = [long]$releaseAsset.size
    }

    if ($null -ne $state -and
        (([string]$state.installerSha256).ToLowerInvariant() -ne $expectedHash -or [long]$state.installerSize -ne $installerSize)) {
        Write-Warning "Cached installer metadata does not match GitHub Release $Tag; discarding the cached record."
        $state = $null
    }
    if ($null -eq $state) {
        $state = [pscustomobject][ordered]@{
            schemaVersion = 2
            version = $Version
            commit = $head
            runId = ''
            runUrl = ''
            installerName = $InstallerName
            installerSha256 = $expectedHash
            installerSize = $installerSize
            releaseUrl = [string]$release.url
            feedSequence = 0
            status = 'artifact-verified'
            completedAt = ''
            installerRetained = $false
        }
    }
    $state.installerSha256 = $expectedHash
    $state.installerSize = $installerSize
    $state.releaseUrl = [string]$release.url

    New-Item -ItemType Directory -Force -Path $StateDirectory | Out-Null
    $verifyScript = Join-Path $StateDirectory 'verify-public.mts'
    $verifySource = @'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const [mode, manifestPath, configPath, expectedVersion, expectedHash] = process.argv.slice(2)
const manifest = await import(pathToFileURL(manifestPath).href)
const config = await import(pathToFileURL(configPath).href)
const root = `${config.DSH_A11Y_UPDATE_ORIGIN}${config.DSH_A11Y_UPDATE_PATH}`
const fetchOk = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Fetch failed (${response.status}): ${url}`)
  return response
}
const payload = manifest.verifyA11yUpdateFeed(
  Buffer.from(await (await fetchOk(new URL('stable.json', root))).text(), 'utf8'),
  config.DSH_A11Y_UPDATE_PUBLIC_KEY, root,
).payload
const matching = payload.action === 'update' && payload.version === expectedVersion &&
  payload.artifacts.some(entry => entry.platform === 'win32' && entry.architecture === 'x64' && entry.sha256 === expectedHash)
if (mode === 'status') {
  if (payload.version === expectedVersion) {
    if (!matching) {
      console.error(`Published feed is ${expectedVersion} but with a different installer.`)
      process.exit(3)
    }
    console.log(JSON.stringify({ state: 'published', version: payload.version, sequence: payload.sequence }))
  } else {
    console.log(JSON.stringify({ state: 'not-published', version: payload.version, sequence: payload.sequence }))
  }
  process.exit(0)
}
if (mode !== 'verify') throw new Error(`Unknown verification mode: ${mode}`)
if (!matching) throw new Error(`Published feed does not offer ${expectedVersion} with the verified installer`)
const homeHtml = await (await fetchOk(root)).text()
if (!homeHtml.includes(expectedVersion)) throw new Error('The public home page does not name this version')
await fetchOk(new URL('release-notes/', root))
await fetchOk(new URL('downloads/', root))
const artifact = payload.artifacts.find(entry => entry.sha256 === expectedHash)
const installer = await fetchOk(artifact.url)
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
'@
    Set-Content -LiteralPath $verifyScript -Value $verifySource -Encoding utf8
    $tsx = Join-Path $RepoRoot 'node_modules\tsx\dist\cli.mjs'
    $manifest = Join-Path $RepoRoot 'apps\desktop\src\updates\a11y\manifest.ts'
    $config = Join-Path $RepoRoot 'apps\desktop\src\updates\a11y\config.ts'
    $feed = Join-Path $RepoRoot 'apps\desktop\scripts\a11y-feed.ts'

    Write-Step 'Check the currently published update feed'
    $statusText = (& node $tsx $verifyScript 'status' $manifest $config $Version $expectedHash) -join "`n"
    $statusExit = $LASTEXITCODE
    if ($statusExit -ne 0) {
        throw "Could not verify the current public feed (exit $statusExit). Refusing to increment the sequence."
    }
    $feedStatus = $statusText | ConvertFrom-Json
    if ($feedStatus.state -eq 'published') {
        Write-Host "  Feed already offers $Version with this installer; skipping deployment."
    } elseif ($feedStatus.state -eq 'not-published') {
        $publishedVersion = [System.Management.Automation.SemanticVersion]::Parse([string]$feedStatus.version)
        $requestedVersion = [System.Management.Automation.SemanticVersion]::Parse($Version)
        if ($publishedVersion -ge $requestedVersion) {
            throw "Published feed is $($feedStatus.version), not older than requested $Version. Refusing to publish."
        }
        if (-not (Test-CachedInstaller $expectedHash $installerSize)) {
            if (Test-Path -LiteralPath $VerifiedInstaller) {
                Write-Warning "Cached installer does not match GitHub Release $Tag; replacing it from the Release."
                Remove-Item -LiteralPath $VerifiedInstaller -Force
            }
            Write-Step "Download verified installer from GitHub Release $Tag"
            $incoming = Join-Path $StateDirectory (".release-incoming-{0}" -f [guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $incoming | Out-Null
            try {
                & gh release download $Tag --repo $Repository --pattern $InstallerName --dir $incoming
                if ($LASTEXITCODE -ne 0) { throw "Could not download $InstallerName from GitHub Release $Tag." }
                $downloaded = Join-Path $incoming $InstallerName
                if (-not (Test-Path -LiteralPath $downloaded -PathType Leaf)) {
                    throw "GitHub Release download did not contain $InstallerName."
                }
                $downloadedHash = (Get-FileHash -LiteralPath $downloaded -Algorithm SHA256).Hash.ToLowerInvariant()
                $downloadedSize = (Get-Item -LiteralPath $downloaded).Length
                if ($downloadedHash -ne $expectedHash -or $downloadedSize -ne $installerSize) {
                    throw "GitHub Release installer does not match its asset digest."
                }
                foreach ($name in @($ArtifactMetadataName, 'SHA256SUMS.txt')) {
                    $stale = Join-Path $StateDirectory $name
                    if (Test-Path -LiteralPath $stale -PathType Leaf) { Remove-Item -LiteralPath $stale -Force }
                }
                Move-Item -LiteralPath $downloaded -Destination $VerifiedInstaller -Force
            }
            finally {
                if (Test-Path -LiteralPath $incoming) {
                    Remove-Item -LiteralPath $incoming -Recurse -Force -ErrorAction SilentlyContinue
                }
            }
        }
        Write-Host "  Feed is $($feedStatus.version) at sequence $($feedStatus.sequence)."
        Write-Step 'Sign and publish the update feed and site'
        & node $tsx $feed --installer $VerifiedInstaller --version $Version --private-key $PrivateKey --deploy
        if ($LASTEXITCODE -ne 0) { throw 'The signed feed publish failed.' }
    } else {
        throw "Unexpected public feed state: $($feedStatus.state)"
    }

    Write-Step 'Verify the public feed, signature, pages, and installer digest'
    $verifyText = (& node $tsx $verifyScript 'verify' $manifest $config $Version $expectedHash) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Public feed verification failed.' }
    $verified = $verifyText | ConvertFrom-Json

    $state.status = 'complete'
    $state.completedAt = [DateTime]::UtcNow.ToString('o')
    $state.feedSequence = [int]$verified.sequence
    $state.installerRetained = Test-CachedInstaller $expectedHash $installerSize
    Write-State $state
    if ($PruneCompletedInstaller) {
        if ($state.status -ne 'complete') { throw 'Refusing to prune an incomplete release.' }
        if (Test-Path -LiteralPath $VerifiedInstaller -PathType Leaf) {
            Remove-Item -LiteralPath $VerifiedInstaller -Force
        }
        $state.installerRetained = $false
        Write-State $state
    }

    Write-Host ''
    Write-Host "Released DSH A11y $Version." -ForegroundColor Green
    Write-Host "  Release:  $($release.url)"
    Write-Host "  Workflow: $(if ($state.runUrl) { $state.runUrl } else { 'recovered from GitHub Release' })"
    Write-Host "  Feed sequence: $($verified.sequence)"
    Write-Host '  Verified the signed feed, public downloads, and installer digest.'
}
finally {
    if ($releaseLockHeld) { $releaseMutex.ReleaseMutex() }
    $releaseMutex.Dispose()
    Pop-Location
}
