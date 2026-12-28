#requires -Version 7.0
<#
.SYNOPSIS
Builds, releases, signs and publishes the current DSH A11y version.

.DESCRIPTION
Run this from a clean `main` checkout after the version bump has been pushed. It reuses a verified
artifact in the per-version state directory, dispatches or reuses the Windows installer workflow,
verifies the workflow and artifact against the exact commit and version, creates the GitHub Release
when absent, signs and publishes the feed when needed, and verifies the public result.

The state directory defaults to $env:LOCALAPPDATA\DSH-A11y\release-state\v<version>. Keep it between
attempts: it lets the same command resume after a later failure without rebuilding a verified
artifact, duplicating a release, or incrementing the signed feed sequence again. The update-signing
key and Pi credentials stay on this machine.

.PARAMETER Version
The released version. It must match package.json on the pushed main commit.

.PARAMETER NotesFile
The untracked release-notes draft. Defaults to the sibling LOCAL-NOTES draft for this version.

.PARAMETER PrivateKey
The local update-signing key. Defaults to the standard per-user DSH-A11y signing location.

.PARAMETER StateDirectory
Where the verified installer, its provenance manifest, and resume state are retained.

.PARAMETER DryRun
Check local and GitHub release preconditions, then stop without dispatching or publishing.

.EXAMPLE
.\scripts\release-a11y.ps1 -Version 1.0.4

.EXAMPLE
.\scripts\release-a11y.ps1 -Version 1.0.4 -DryRun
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

if (-not $NotesFile) {
    $NotesFile = Join-Path (Join-Path (Split-Path -Parent $RepoRoot) 'LOCAL-NOTES') "draft-dsh-a11y-$Version.md"
}
if (-not $PrivateKey) {
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is unavailable; pass -PrivateKey explicitly.' }
    $PrivateKey = Join-Path $env:LOCALAPPDATA 'DSH-A11y\signing\update-ed25519.pem'
}
if (-not $StateDirectory) {
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is unavailable; pass -StateDirectory explicitly.' }
    $StateDirectory = Join-Path $env:LOCALAPPDATA "DSH-A11y\release-state\v$Version"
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

function Assert-ReleaseMatches($Release, [string]$Head, [string]$Hash, [long]$Size) {
    if ($Release.tagName -ne $Tag -or $Release.targetCommitish -ne $Head -or
        $Release.isDraft -or $Release.isPrerelease) {
        throw "Existing GitHub Release $Tag does not match $Version at $Head."
    }
    $asset = @($Release.assets | Where-Object { $_.name -eq $InstallerName })
    if ($asset.Count -ne 1 -or [long]$asset[0].size -ne $Size) {
        throw "Existing GitHub Release $Tag does not contain the expected $InstallerName."
    }
    if ([string]$asset[0].digest -ne "sha256:$Hash") {
        throw "Existing GitHub Release $Tag has a different installer digest."
    }
}

function Write-State($State) {
    Set-Content -LiteralPath $StateFile -Value ($State | ConvertTo-Json -Depth 5) -Encoding utf8
}

function Read-ReleaseState {
    if (-not (Test-Path -LiteralPath $StateFile -PathType Leaf)) { return $null }
    $state = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
    if ($state.schemaVersion -ne 1 -or $state.version -ne $Version -or $state.commit -ne $head -or
        $state.artifactName -ne $ArtifactName -or $state.installerName -ne $InstallerName -or
        [string]::IsNullOrWhiteSpace([string]$state.runId) -or
        [string]::IsNullOrWhiteSpace([string]$state.runUrl)) {
        throw "Saved release state does not match $Version at $head. Refusing to reuse it: $StateFile"
    }
    if (-not (Test-Path -LiteralPath $VerifiedInstaller -PathType Leaf)) {
        throw "Saved release state exists but its verified installer is missing: $VerifiedInstaller"
    }
    $actualHash = (Get-FileHash -LiteralPath $VerifiedInstaller -Algorithm SHA256).Hash.ToLowerInvariant()
    $actualSize = (Get-Item -LiteralPath $VerifiedInstaller).Length
    if ($actualHash -ne ([string]$state.installerSha256).ToLowerInvariant() -or
        [long]$state.installerSize -ne $actualSize) {
        throw "Saved installer no longer matches its verified hash or size: $VerifiedInstaller"
    }
    $metadataPath = Join-Path $StateDirectory $ArtifactMetadataName
    if (-not (Test-Path -LiteralPath $metadataPath -PathType Leaf)) {
        throw "Saved release state is missing its provenance manifest: $metadataPath"
    }
    $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
    if ($metadata.schemaVersion -ne 1 -or $metadata.version -ne $Version -or $metadata.commit -ne $head -or
        $metadata.installer -ne $InstallerName -or ([string]$metadata.sha256).ToLowerInvariant() -ne $actualHash) {
        throw "Saved artifact provenance does not match $Version at ${head}: $metadataPath"
    }
    return $state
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

Push-Location -LiteralPath $RepoRoot
try {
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

    $state = Read-ReleaseState
    $existingRelease = Get-ExistingRelease
    if ($null -eq $state -and $null -ne $existingRelease) {
        throw "GitHub Release $Tag already exists, but no verified local state exists at $StateDirectory. Refusing to rebuild or duplicate it."
    }

    Write-Host "DSH A11y $Version at $head"
    Write-Host "  Release notes: $NotesFile"
    Write-Host "  Signing key:   $PrivateKey"
    Write-Host "  State:         $StateDirectory"
    Write-Host "  Verified artifact: $(if ($null -ne $state) { 'yes' } else { 'no' })"
    if ($DryRun) {
        Write-Host 'Dry run: preflight passed. No workflow was dispatched and nothing was published.'
        return
    }

    if ($null -eq $state) {
        $remoteTag = (& git ls-remote --tags origin "refs/tags/$Tag") -join "`n"
        if ($LASTEXITCODE -ne 0) { throw "Could not check remote tag $Tag." }
        if (-not [string]::IsNullOrWhiteSpace($remoteTag)) {
            throw "Tag $Tag already exists on origin, but no verified local state exists. Refusing to duplicate it."
        }

        $runs = @(Get-A11yRuns)
        $run = @($runs | Where-Object {
            $_.headSha -eq $head -and ($_.status -ne 'completed' -or $_.conclusion -eq 'success')
        } | Select-Object -First 1)
        if ($run.Count -gt 0) {
            $run = $run[0]
            Write-Step "Reuse the existing workflow run $($run.databaseId) for $head"
        } else {
            $knownRuns = @{}
            foreach ($existing in $runs) { $knownRuns[[string]$existing.databaseId] = $true }
            Write-Step "Trigger $Workflow on main"
            & gh workflow run $Workflow --repo $Repository --ref main
            if ($LASTEXITCODE -ne 0) { throw 'Could not dispatch the DSH A11y installer workflow.' }
            $run = $null
            $discoveryDeadline = [DateTime]::UtcNow.AddMinutes(2)
            while (-not $run -and [DateTime]::UtcNow -lt $discoveryDeadline) {
                foreach ($candidate in @(Get-A11yRuns)) {
                    if ($candidate.headSha -eq $head -and -not $knownRuns.ContainsKey([string]$candidate.databaseId)) {
                        $run = $candidate
                        break
                    }
                }
                if (-not $run) { Start-Sleep -Seconds 3 }
            }
            if (-not $run) { throw 'Dispatched workflow did not produce a new run on this commit.' }
        }
        Write-Host "  GitHub Actions: $($run.url)"

        $deadline = [DateTime]::UtcNow.AddMinutes($WaitMinutes)
        $lastStatus = ''
        while ($true) {
            $view = Get-GhJson -Arguments @('run', 'view', [string]$run.databaseId, '--repo', $Repository,
                '--json', 'status,conclusion,url,headSha')
            if ($view.headSha -ne $head) {
                throw "Workflow run $($run.url) belongs to $($view.headSha), not $head."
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

        Write-Step "Download artifact $ArtifactName"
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
            $expectedHash = (($sumLine -split '\s+')[0]).ToLowerInvariant()
            $actualHash = (Get-FileHash -LiteralPath $incomingInstaller -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($expectedHash -ne $actualHash) {
                throw "Installer SHA-256 mismatch: $actualHash != $expectedHash"
            }
            $installerSize = (Get-Item -LiteralPath $incomingInstaller).Length
            $metadataPath = Join-Path $incoming $ArtifactMetadataName
            if (-not (Test-Path -LiteralPath $metadataPath -PathType Leaf)) {
                throw "Artifact did not contain $ArtifactMetadataName; it is not bound to a commit and version."
            }
            $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
            if ($metadata.schemaVersion -ne 1 -or $metadata.version -ne $Version -or $metadata.commit -ne $head -or
                $metadata.installer -ne $InstallerName -or ([string]$metadata.sha256).ToLowerInvariant() -ne $actualHash) {
                throw "Artifact provenance does not match requested $Version at $head."
            }
            foreach ($item in @(Get-ChildItem -LiteralPath $incoming -File)) {
                Move-Item -LiteralPath $item.FullName -Destination (Join-Path $StateDirectory $item.Name) -Force
            }
            $state = [ordered]@{
                schemaVersion = 1
                version = $Version
                commit = $head
                runId = [string]$run.databaseId
                runUrl = [string]$view.url
                artifactName = $ArtifactName
                installerName = $InstallerName
                installerSha256 = $actualHash
                installerSize = $installerSize
                releaseUrl = ''
                feedSequence = 0
            }
            Write-State $state
            $state = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
            Write-Host "  Installer SHA-256: $actualHash ($installerSize bytes)"
        }
        finally {
            if (Test-Path -LiteralPath $incoming) {
                Remove-Item -LiteralPath $incoming -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }

    $actualHash = ([string]$state.installerSha256).ToLowerInvariant()
    $installerSize = [long]$state.installerSize
    $release = Get-ExistingRelease
    if ($null -eq $release) {
        $remoteTag = (& git ls-remote --tags origin "refs/tags/$Tag") -join "`n"
        if ($LASTEXITCODE -ne 0) { throw "Could not check remote tag $Tag." }
        if (-not [string]::IsNullOrWhiteSpace($remoteTag)) {
            throw "Tag $Tag exists on origin without a matching GitHub Release. Refusing to overwrite it."
        }
        Write-Step "Create GitHub Release $Tag"
        & gh release create $Tag $VerifiedInstaller --repo $Repository --target $head --title "DSH A11y $Version" `
            --notes-file $NotesFile --latest
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the GitHub Release.' }
        $release = Get-ExistingRelease
        if ($null -eq $release) { throw "GitHub Release $Tag was not found after creation." }
    } else {
        Write-Host "GitHub Release $Tag already exists; checking it against the verified artifact."
    }
    Assert-ReleaseMatches $release $head $actualHash $installerSize
    if ([string]::IsNullOrWhiteSpace([string]$state.releaseUrl)) {
        $state.releaseUrl = [string]$release.url
        Write-State $state
    }
    Write-Host "  $($release.url)"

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
    $statusText = (& node $tsx $verifyScript 'status' $manifest $config $Version $actualHash) -join "`n"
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
        Write-Host "  Feed is $($feedStatus.version) at sequence $($feedStatus.sequence)."
        Write-Step 'Sign and publish the update feed and site'
        & node $tsx $feed --installer $VerifiedInstaller --version $Version --private-key $PrivateKey --deploy
        if ($LASTEXITCODE -ne 0) { throw 'The signed feed publish failed.' }
    } else {
        throw "Unexpected public feed state: $($feedStatus.state)"
    }

    Write-Step 'Verify the public feed, signature, pages, and installer digest'
    $verifyText = (& node $tsx $verifyScript 'verify' $manifest $config $Version $actualHash) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Public feed verification failed.' }
    $verified = $verifyText | ConvertFrom-Json
    $state.feedSequence = [int]$verified.sequence
    Write-State $state

    Write-Host ''
    Write-Host "Released DSH A11y $Version." -ForegroundColor Green
    Write-Host "  Release:  $($release.url)"
    Write-Host "  Workflow: $($state.runUrl)"
    Write-Host "  Feed sequence: $($verified.sequence)"
    Write-Host '  Verified the signed feed, public downloads, and installer digest.'
}
finally {
    Pop-Location
}
