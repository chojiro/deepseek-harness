#requires -Version 7.0
<#
.SYNOPSIS
Builds, releases, signs and publishes the current DSH A11y version.

.DESCRIPTION
Run this from a clean `main` checkout after the version bump has been pushed. Each run uses a temporary working directory and treats the GitHub Release and signed public feed as the authorities, so an interrupted release can be continued from GitHub without a local cache.

.PARAMETER Version
The released version. It must match package.json on the pushed main commit.

.PARAMETER NotesFile
The untracked release-notes draft. Defaults to the sibling LOCAL-NOTES draft for this version.

.PARAMETER PrivateKey
The local update-signing key. Defaults to the standard per-user DSH-A11y signing location.

.PARAMETER DryRun
Check local and GitHub preconditions, then stop without dispatching or publishing.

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
$ReleaseMutexName = 'Local\DSH-A11y-release'

if (-not $NotesFile) {
    $NotesFile = Join-Path (Join-Path (Split-Path -Parent $RepoRoot) 'LOCAL-NOTES') "draft-dsh-a11y-$Version.md"
}
if (-not $PrivateKey) {
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is unavailable; pass -PrivateKey explicitly.' }
    $PrivateKey = Join-Path $env:LOCALAPPDATA 'DSH-A11y\signing\update-ed25519.pem'
}
$NotesFile = [IO.Path]::GetFullPath($NotesFile)
$PrivateKey = [IO.Path]::GetFullPath($PrivateKey)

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

function Assert-Installer([string]$Path, [string]$Hash, [long]$Size) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Installer not found: $Path"
    }
    $actualHash = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    $actualSize = (Get-Item -LiteralPath $Path).Length
    if ($actualHash -ne $Hash -or $actualSize -ne $Size) {
        throw "Installer does not match the verified Release bytes: $Path"
    }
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
$workDirectory = $null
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

    $existingRelease = Get-ExistingRelease

    Write-Host "DSH A11y $Version at $head"
    Write-Host "  Release notes: $NotesFile"
    Write-Host "  Signing key:   $PrivateKey"
    Write-Host "  GitHub Release: $(if ($null -ne $existingRelease) { 'exists' } else { 'absent' })"
    if ($DryRun) {
        Write-Host 'Dry run: preflight passed. No workflow was dispatched and nothing was published.'
        return
    }

    $workDirectory = Join-Path ([IO.Path]::GetTempPath()) ('dsh-a11y-release-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $workDirectory | Out-Null

    $release = $existingRelease
    $installerPath = $null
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
        if ($eligible.Count -gt 0) { $run = $eligible[0] }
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
        $artifactDirectory = Join-Path $workDirectory 'artifact'
        New-Item -ItemType Directory -Path $artifactDirectory | Out-Null
        & gh run download ([string]$run.databaseId) --repo $Repository --name $ArtifactName --dir $artifactDirectory
        if ($LASTEXITCODE -ne 0) { throw 'Could not download the installer artifact.' }
        $installerPath = Join-Path $artifactDirectory $InstallerName
        if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) {
            throw "Artifact did not contain $InstallerName."
        }
        $sumsPath = Join-Path $artifactDirectory 'SHA256SUMS.txt'
        if (-not (Test-Path -LiteralPath $sumsPath -PathType Leaf)) { throw 'Artifact did not contain SHA256SUMS.txt.' }
        $sumLine = @(Get-Content -LiteralPath $sumsPath | Where-Object {
            $_ -match "\s$([regex]::Escape($InstallerName))$"
        }) | Select-Object -First 1
        if (-not $sumLine) { throw "SHA256SUMS.txt has no entry for $InstallerName." }
        $actualHash = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $sumHash = (($sumLine -split '\s+')[0]).ToLowerInvariant()
        if ($sumHash -ne $actualHash) { throw "Installer SHA-256 mismatch: $actualHash != $sumHash" }
        $installerSize = (Get-Item -LiteralPath $installerPath).Length
        $metadataPath = Join-Path $artifactDirectory $ArtifactMetadataName
        if (-not (Test-Path -LiteralPath $metadataPath -PathType Leaf)) {
            throw "Artifact did not contain $ArtifactMetadataName; it is not bound to a commit and version."
        }
        $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
        if ($metadata.schemaVersion -ne 1 -or $metadata.version -ne $Version -or $metadata.commit -ne $head -or
            $metadata.installer -ne $InstallerName -or ([string]$metadata.sha256).ToLowerInvariant() -ne $actualHash) {
            throw "Artifact provenance does not match requested $Version at ${head}."
        }
        $expectedHash = $actualHash
        Write-Host "  Installer SHA-256: $actualHash ($installerSize bytes)"

        $release = Get-ExistingRelease
        if ($null -eq $release) {
            Write-Step "Create GitHub Release $Tag"
            & gh release create $Tag $installerPath --repo $Repository --target $head --title "DSH A11y $Version" `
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

    $tsx = Join-Path $RepoRoot 'node_modules\tsx\dist\cli.mjs'
    $verifyScript = Join-Path $RepoRoot 'apps\desktop\scripts\a11y-release-verify.ts'
    $feed = Join-Path $RepoRoot 'apps\desktop\scripts\a11y-feed.ts'

    Write-Step 'Check the currently published update feed'
    $statusText = (& node $tsx $verifyScript 'status' $Version $expectedHash) -join "`n"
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
        if ($null -eq $installerPath -or -not (Test-Path -LiteralPath $installerPath -PathType Leaf)) {
            Write-Step "Download verified installer from GitHub Release $Tag"
            $releaseDirectory = Join-Path $workDirectory 'release'
            New-Item -ItemType Directory -Path $releaseDirectory | Out-Null
            & gh release download $Tag --repo $Repository --pattern $InstallerName --dir $releaseDirectory
            if ($LASTEXITCODE -ne 0) { throw "Could not download $InstallerName from GitHub Release $Tag." }
            $installerPath = Join-Path $releaseDirectory $InstallerName
        }
        Assert-Installer $installerPath $expectedHash $installerSize
        Write-Host "  Feed is $($feedStatus.version) at sequence $($feedStatus.sequence)."
        Write-Step 'Sign and publish the update feed and site'
        & node $tsx $feed --installer $installerPath --version $Version --private-key $PrivateKey --deploy
        if ($LASTEXITCODE -ne 0) { throw 'The signed feed publish failed.' }
    } else {
        throw "Unexpected public feed state: $($feedStatus.state)"
    }

    Write-Step 'Verify the public feed, signature, pages, and installer digest'
    $verifyText = (& node $tsx $verifyScript 'verify' $Version $expectedHash) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw 'Public feed verification failed.' }
    $verified = $verifyText | ConvertFrom-Json

    Write-Host ''
    Write-Host "Released DSH A11y $Version." -ForegroundColor Green
    Write-Host "  Release:  $($release.url)"
    Write-Host "  Feed sequence: $($verified.sequence)"
    Write-Host '  Verified the signed feed, public downloads, and installer digest.'
}
finally {
    if ($null -ne $workDirectory -and (Test-Path -LiteralPath $workDirectory)) {
        Remove-Item -LiteralPath $workDirectory -Recurse -Force -ErrorAction SilentlyContinue
    }
    if ($releaseLockHeld) { $releaseMutex.ReleaseMutex() }
    $releaseMutex.Dispose()
    Pop-Location
}
