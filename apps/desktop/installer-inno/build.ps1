param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$')]
  [string]$Version,
  [string]$Iscc = $(if ($env:ISCC) { $env:ISCC } else { Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe' })
)
$ErrorActionPreference = 'Stop'
$desktop = Split-Path -Parent $PSScriptRoot
$payload = Join-Path $desktop '.desktop-build\targets\win-x64\unsigned-artifacts\win-unpacked'
$script = Join-Path $PSScriptRoot 'dsh-a11y.iss'
if (-not (Test-Path -LiteralPath $Iscc)) { throw "Inno Setup compiler not found: $Iscc" }
if (-not (Test-Path -LiteralPath (Join-Path $payload 'DSH A11y.exe'))) { throw "Build the Desktop payload first: $payload" }

# Inno Setup 6.7 cannot read some deep runtime paths under the normal checkout.
# Compile from a short temporary root, then remove it after the installer is written.
$staging = Join-Path ([IO.Path]::GetPathRoot($desktop)) 'dsha11y-inno-stage'
if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
try {
  New-Item -ItemType Directory -Path $staging | Out-Null
  & robocopy $payload $staging /E /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed with exit code $LASTEXITCODE" }
  & $Iscc /Qp "/DPayloadDir=$staging" "/DMyAppVersion=$Version" $script
  if ($LASTEXITCODE -ne 0) { throw "Inno Setup compilation failed with exit code $LASTEXITCODE" }
} finally {
  if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
}

$output = Join-Path $desktop '.desktop-build\targets\win-x64\inno-artifacts'
$installer = Join-Path $output "dsh-a11y-$Version-win-x64-unsigned.exe"
$hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $output 'SHA256SUMS.txt'), "$hash  $(Split-Path -Leaf $installer)`n", [Text.UTF8Encoding]::new($false))
Write-Output "$hash  $installer"
