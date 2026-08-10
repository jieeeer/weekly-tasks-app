[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [Parameter(Mandatory = $true)]
  [string[]]$Asset,

  [string]$Repository = 'jieeeer/weekly-tasks-app',

  [switch]$Draft
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$packagePath = Join-Path $root 'package.json'
$package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
$version = [string]$package.version
$tag = "v$version"
$manifestPath = Join-Path $root "release-notes\$tag.json"
$notesPath = Join-Path ([System.IO.Path]::GetTempPath()) "workbuddy-$tag-release-notes.md"

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw 'GitHub CLI (gh) is required to publish a release.'
}

$resolvedAssets = @()
foreach ($assetValue in $Asset) {
  foreach ($assetPath in ($assetValue -split ',')) {
    $trimmedPath = $assetPath.Trim()
    if ($trimmedPath) {
      $resolvedAssets += (Resolve-Path -LiteralPath $trimmedPath).Path
    }
  }
}
if ($resolvedAssets.Count -eq 0) {
  throw 'At least one release asset is required.'
}

Push-Location $root
try {
  & npm run release:check
  if ($LASTEXITCODE -ne 0) {
    throw 'Release checks failed; nothing was published.'
  }

  & node scripts/release-notes.js render $manifestPath $notesPath
  if ($LASTEXITCODE -ne 0) {
    throw 'Release notes rendering failed; nothing was published.'
  }

  $arguments = @(
    'release', 'create', $tag,
    '--repo', $Repository,
    '--title', $tag,
    '--notes-file', $notesPath
  )
  if ($Draft) {
    $arguments += '--draft'
  }
  $arguments += $resolvedAssets

  if ($PSCmdlet.ShouldProcess("$Repository $tag", 'Create GitHub Release with public notes only')) {
    & gh @arguments
    if ($LASTEXITCODE -ne 0) {
      throw "GitHub Release creation failed for $tag."
    }
  }
} finally {
  Pop-Location
  Remove-Item -LiteralPath $notesPath -Force -ErrorAction SilentlyContinue -WhatIf:$false
}
