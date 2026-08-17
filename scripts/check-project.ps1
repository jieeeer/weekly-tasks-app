$ErrorActionPreference = 'Stop'

if (-not (Get-Command Get-FileHash -ErrorAction SilentlyContinue)) {
  $utilityModule = Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1'
  Import-Module -Name $utilityModule -ErrorAction Stop
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$assetsRoot = Join-Path $root '_gitee_assets_wt'

$mirroredFiles = @(
  'main.js',
  'preload-main.js',
  'preload-pet.js',
  'pet-catalog.js',
  'pet-activity-monitor.js',
  'pet-talk.js',
  'subtask-reminder.js',
  'pet-progression.js',
  'pet-controller.js',
  'pet-state-machine.js',
  'pet-surface-layout.js',
  'weekly-tasks.html',
  'pet.html',
  'spritesheet.webp'
)

if (-not (Test-Path -LiteralPath $assetsRoot)) {
  throw "Missing package/assets worktree: $assetsRoot"
}

$hasDiff = $false
foreach ($file in $mirroredFiles) {
  $source = Join-Path $root $file
  $target = Join-Path $assetsRoot $file

  if (-not (Test-Path -LiteralPath $source)) {
    Write-Error "Missing source file: $source"
    $hasDiff = $true
    continue
  }
  if (-not (Test-Path -LiteralPath $target)) {
    Write-Error "Missing mirrored file: $target"
    $hasDiff = $true
    continue
  }

  $sourceHash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
  $targetHash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
  if ($sourceHash -ne $targetHash) {
    Write-Error "Mirror mismatch: $file"
    $hasDiff = $true
  }
}

$rootPackage = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$assetsPackage = Get-Content -LiteralPath (Join-Path $assetsRoot 'package.json') -Raw | ConvertFrom-Json
if ($rootPackage.version -ne $assetsPackage.version) {
  Write-Error "Package version mismatch: root=$($rootPackage.version), package=$($assetsPackage.version)"
  $hasDiff = $true
}

if ($hasDiff) {
  exit 1
}

Write-Host 'Project check passed: mirrored files and package versions are in sync.'
