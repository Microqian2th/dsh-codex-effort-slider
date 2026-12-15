$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot '../install-profile.ps1'
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$fixture = Join-Path $tempRoot ('ces-install-test-' + [guid]::NewGuid())
$profileDir = Join-Path $fixture 'profiles/desktop'
$link = Join-Path $profileDir 'node_modules/dsh-codex-effort-slider'
$engine = (Get-Process -Id $PID).Path

try {
  New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
  Set-Content -LiteralPath (Join-Path $profileDir 'package.json') -Value '{"dependencies":{},"dsh":{"profile":{"bundles":[]}}}'
  foreach ($name in @('old', 'new')) {
    $packageDir = Join-Path $fixture $name
    New-Item -ItemType Directory -Path $packageDir | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../package.json') -Destination $packageDir
    Set-Content -LiteralPath (Join-Path $packageDir 'marker') -Value $name
    & $engine -NoProfile -ExecutionPolicy Bypass -File $installer -DshHome $fixture -PluginDir $packageDir
    if ($LASTEXITCODE -ne 0 -or (Get-Content -LiteralPath (Join-Path $link 'marker')) -ne $name) {
      throw "Installed link does not load the expected package: $name"
    }
  }
  & $engine -NoProfile -ExecutionPolicy Bypass -File $installer -DshHome $fixture -Uninstall
  if ($LASTEXITCODE -ne 0 -or (Test-Path -LiteralPath $link)) { throw 'Uninstall failed' }
  foreach ($name in @('old', 'new')) {
    if (!(Test-Path -LiteralPath (Join-Path $fixture "$name/marker"))) { throw 'Source directory changed' }
  }
  Write-Output 'Install, upgrade and uninstall passed'
} finally {
  if ((Test-Path -LiteralPath $link) -and (Get-Item -LiteralPath $link).LinkType) {
    [IO.Directory]::Delete($link)
  }
  if ((Split-Path -Parent ([IO.Path]::GetFullPath($fixture))) -eq $tempRoot.TrimEnd([IO.Path]::DirectorySeparatorChar)) {
    Remove-Item -LiteralPath $fixture -Recurse -Force
  }
}
