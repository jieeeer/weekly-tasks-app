$ErrorActionPreference = 'Stop'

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

foreach ($file in $mirroredFiles) {
  $source = Join-Path $root $file
  $target = Join-Path $assetsRoot $file
  Copy-Item -LiteralPath $source -Destination $target -Force
  Write-Host "Synced $file"
}

$rootPackage = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$assetsPackagePath = Join-Path $assetsRoot 'package.json'
$assetsPackageText = Get-Content -LiteralPath $assetsPackagePath -Raw
$assetsPackageText = $assetsPackageText -replace '"version"\s*:\s*"[^"]+"', ('"version": "' + $rootPackage.version + '"')
[System.IO.File]::WriteAllText($assetsPackagePath, $assetsPackageText, [System.Text.UTF8Encoding]::new($false))
Write-Host "Synced package version $($rootPackage.version)"
