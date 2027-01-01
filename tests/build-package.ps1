# XINHU Digital Hub - release package builder.
# ASCII-only on purpose: Windows PowerShell 5.1 reads .ps1 files with the
# system ANSI codepage, so non-ASCII source text could be garbled.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\build-package.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\build-package.ps1 -OutputDir C:\somewhere
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\build-package.ps1 -OutputPath C:\somewhere\XINHU-Hub-1.1.0.zip
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\build-package.ps1 -SourcePath <dir> -NodeModulesPath <dir>
#
# Builds two release assets (version read from package.json):
#   XINHU-Hub-<version>.zip      standalone app (includes node_modules when available)
#   dsh-xinhu-hub-<version>.zip  DSH plugin (payload/app refreshed from app/ + node_modules)
# plus a .sha256 sidecar for each zip.
#
# Excluded from both zips:
#   data\, .git\, caches, *.zip, *.log, *.tmp, *.bak, *.bak-*, *.pid,
#   *.sqlite / *.db, .env*, and any local config.json (e.g. the plugin's
#   per-machine config.json). The script re-opens each zip and refuses to
#   finish if a forbidden file somehow made it in.

[CmdletBinding()]
param(
  [string]$SourcePath = '',
  [string]$OutputPath = '',
  [string]$OutputDir = '',
  [string]$NodeModulesPath = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

if ([string]::IsNullOrWhiteSpace($SourcePath)) {
  $SourcePath = Split-Path -Parent $PSScriptRoot
}
$source = [System.IO.Path]::GetFullPath($SourcePath)
if (-not [System.IO.Directory]::Exists($source)) {
  throw "Source directory not found: $source"
}
$source = $source.TrimEnd([char]'\')

$pkgJsonPath = Join-Path $source 'package.json'
if (-not [System.IO.File]::Exists($pkgJsonPath)) {
  throw "package.json not found: $pkgJsonPath"
}
$pkg = Get-Content -LiteralPath $pkgJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($null -eq $pkg.version -or [string]::IsNullOrWhiteSpace([string]$pkg.version)) {
  throw 'package.json has no version field'
}
$version = [string]$pkg.version
$pkgName = 'XINHU-Hub-' + $version

$pluginDir = Join-Path $source 'plugin\dsh-xinhu-hub'
$pluginJsonPath = Join-Path $pluginDir 'package.json'
if (-not [System.IO.File]::Exists($pluginJsonPath)) {
  throw "Plugin package.json not found: $pluginJsonPath"
}
$pluginPkg = Get-Content -LiteralPath $pluginJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$pluginPkg.version -ne $version) {
  throw "Plugin version '$($pluginPkg.version)' does not match package version '$version'"
}
$pluginName = 'dsh-xinhu-hub-' + $version

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
  if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputDir = Join-Path $source 'dist'
  } else {
    $OutputDir = Split-Path -Parent ([System.IO.Path]::GetFullPath($OutputPath))
  }
}
$outDirFull = [System.IO.Path]::GetFullPath($OutputDir)
if (-not [System.IO.Directory]::Exists($outDirFull)) {
  [void][System.IO.Directory]::CreateDirectory($outDirFull)
}
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $OutputPath = Join-Path $outDirFull ($pkgName + '.zip')
}
$output = [System.IO.Path]::GetFullPath($OutputPath)
$pluginOutput = Join-Path $outDirFull ($pluginName + '.zip')

if ([string]::IsNullOrWhiteSpace($NodeModulesPath)) {
  $candidate = Join-Path $source 'node_modules'
  if ([System.IO.Directory]::Exists($candidate)) { $NodeModulesPath = $candidate } else { $NodeModulesPath = '' }
} else {
  $NodeModulesPath = [System.IO.Path]::GetFullPath($NodeModulesPath)
}
$hasNodeModules = ($NodeModulesPath -ne '') -and [System.IO.Directory]::Exists($NodeModulesPath)
if (-not $hasNodeModules) {
  Write-Warning 'node_modules not found: release zip will not include offline PDF/DOCX extractors.'
}

$excludedDirNames = @('data', '.git', '.svn', '.hg', 'dist', '.cache', '__pycache__', '.tmp', 'tmp', 'coverage', 'node_modules')
$excludedFilePatterns = @(
  '*.zip', '*.7z', '*.rar', '*.log', '*.tmp', '*.bak', '*.bak-*', '*.orig', '*.pid',
  '*.sqlite', '*.sqlite-*', '*.db', '*.db-*', 'Thumbs.db', '.DS_Store', '.env', '.env.*'
)

function Test-ExcludedLeaf([string]$name) {
  if ($name -ieq 'config.json') { return $true }
  foreach ($pattern in $excludedFilePatterns) {
    if ($name -like $pattern) { return $true }
  }
  return $false
}

function Copy-ReleaseTree([string]$from, [string]$to) {
  [void][System.IO.Directory]::CreateDirectory($to)
  foreach ($file in [System.IO.Directory]::GetFiles($from)) {
    $leaf = [System.IO.Path]::GetFileName($file)
    if (Test-ExcludedLeaf $leaf) { continue }
    [System.IO.File]::Copy($file, (Join-Path $to $leaf), $true)
  }
  foreach ($sub in [System.IO.Directory]::GetDirectories($from)) {
    $leaf = [System.IO.Path]::GetFileName($sub)
    if ($excludedDirNames -contains $leaf) { continue }
    Copy-ReleaseTree $sub (Join-Path $to $leaf)
  }
}

function Copy-NodeModules([string]$targetRoot) {
  if (-not $hasNodeModules) { return }
  $dest = Join-Path $targetRoot 'node_modules'
  if ([System.IO.Directory]::Exists($dest)) { [System.IO.Directory]::Delete($dest, $true) }
  Copy-Item -LiteralPath $NodeModulesPath -Destination $dest -Recurse -Force
}

function Get-Sha256([string]$file) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($file)
  try {
    return (($sha.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) -join '')
  } finally {
    $stream.Dispose()
    $sha.Dispose()
  }
}

function Assert-Zip([string]$zipPath, [string[]]$required, [bool]$isPlugin) {
  $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $names = @($zip.Entries | ForEach-Object { $_.FullName.Replace([char]'\', [char]'/') })
    $prefix = if ($isPlugin) { '' } else { $pkgName + '/' }
    foreach ($rel in $required) {
      if (-not ($names -contains ($prefix + $rel))) {
        throw "Refusing to publish: missing entry $prefix$rel"
      }
    }
    $bad = New-Object 'System.Collections.Generic.List[string]'
    $patterns = @(
      @{ re = '(^|/)data/'; note = 'runtime data' },
      @{ re = '(^|/)\.git/'; note = '.git' },
      @{ re = '\.(sqlite|sqlite3|db|db-wal|db-shm)$'; note = 'database' },
      @{ re = '\.(zip|7z|rar|log|tmp|bak)$'; note = 'archive/log/temp' },
      @{ re = '\.bak[:-]'; note = 'backup file' },
      @{ re = '(^|/)config\.json$'; note = 'local config' },
      @{ re = '(^|/)\.env(\.|$)'; note = 'env file' },
      @{ re = '\.pid$'; note = 'pid file' },
      @{ re = '(^|/)(Thumbs\.db|\.DS_Store)$'; note = 'OS junk' }
    )
    foreach ($name in $names) {
      foreach ($rule in $patterns) {
        if ($name -match $rule.re) { $bad.Add($name + ' (' + $rule.note + ')'); break }
      }
    }
    if ($bad.Count -gt 0) {
      throw ('Refusing to publish: forbidden entries in ' + [System.IO.Path]::GetFileName($zipPath) + ': ' + $bad[0])
    }
    return $names.Count
  } finally {
    $zip.Dispose()
  }
}

$stagingRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('xinhu-hub-pack-' + [System.Guid]::NewGuid().ToString('N'))
try {
  # ---- standalone XINHU-Hub zip (single top folder) ----
  $standaloneStage = Join-Path $stagingRoot ('standalone\' + $pkgName)
  Copy-ReleaseTree $source $standaloneStage
  Copy-NodeModules $standaloneStage
  if ([System.IO.File]::Exists($output)) { [System.IO.File]::Delete($output) }
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    (Join-Path $stagingRoot 'standalone'), $output, [System.IO.Compression.CompressionLevel]::Optimal, $false)
  $standaloneRequired = @(
    'README.md', 'package.json', 'LICENSE', 'app/server.mjs', 'app/cli.mjs',
    'app/public/index.html', 'app/public/favicon.svg', 'xinhu.cmd', 'xinhu.ps1', 'xinhu',
    'tests/selftest.mjs', 'tests/build-package.ps1'
  )
  $standaloneCount = Assert-Zip $output $standaloneRequired $false

  # ---- DSH plugin zip (entries at archive root, same layout as before) ----
  $pluginStage = Join-Path $stagingRoot 'plugin'
  Copy-ReleaseTree $pluginDir $pluginStage
  $payloadApp = Join-Path $pluginStage 'payload\app'
  if ([System.IO.Directory]::Exists($payloadApp)) { [System.IO.Directory]::Delete($payloadApp, $true) }
  Copy-ReleaseTree (Join-Path $source 'app') $payloadApp
  Copy-NodeModules $payloadApp
  if ([System.IO.File]::Exists($pluginOutput)) { [System.IO.File]::Delete($pluginOutput) }
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $pluginStage, $pluginOutput, [System.IO.Compression.CompressionLevel]::Optimal, $false)
  $pluginRequired = @(
    'index.js', 'client.js', 'package.json', 'cordis.patch.yml', 'icon.svg', 'config.example.json',
    'README.md', 'README.en.md', 'payload/version.json', 'payload/app/server.mjs', 'payload/app/cli.mjs',
    'payload/app/public/index.html'
  )
  $pluginCount = Assert-Zip $pluginOutput $pluginRequired $true
}
finally {
  if ([System.IO.Directory]::Exists($stagingRoot)) {
    try { [System.IO.Directory]::Delete($stagingRoot, $true) } catch {}
  }
}

$hashStandalone = Get-Sha256 $output
$hashPlugin = Get-Sha256 $pluginOutput
[System.IO.File]::WriteAllText($output + '.sha256', $hashStandalone + '  ' + [System.IO.Path]::GetFileName($output))
[System.IO.File]::WriteAllText($pluginOutput + '.sha256', $hashPlugin + '  ' + [System.IO.Path]::GetFileName($pluginOutput))

$sizeStandalone = [math]::Round((Get-Item -LiteralPath $output).Length / 1024, 1)
$sizePlugin = [math]::Round((Get-Item -LiteralPath $pluginOutput).Length / 1024, 1)
Write-Host ("Built: {0}  ({1} entries, {2} KB)" -f $output, $standaloneCount, $sizeStandalone)
Write-Host ("  SHA256 {0}" -f $hashStandalone)
Write-Host ("Built: {0}  ({1} entries, {2} KB)" -f $pluginOutput, $pluginCount, $sizePlugin)
Write-Host ("  SHA256 {0}" -f $hashPlugin)
Write-Host ("Version: {0}   Node modules included: {1}" -f $version, $hasNodeModules)
