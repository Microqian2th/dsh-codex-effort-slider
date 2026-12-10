<#
  把本插件装进某个 DSH profile（默认 desktop）。

  为什么需要它：`desktop` 是 Electron 应用保留的 profile，命令行 `dsh plugin --profile desktop …`
  会被直接拒绝（"managed exclusively by the Electron application"）；当 DSH 的设置侧栏里
  没有「插件」面板时（`profileContext` 没挂上，`dsh-base` 会把整行 `plugin-manager` disabled），
  就只能手工改 profile 的 package.json + 建一个链接。这个脚本把那几步封装起来。

  用法：
    pwsh -File install-profile.ps1                    # 装进 desktop
    pwsh -File install-profile.ps1 -Profile tui       # 装进别的 profile
    pwsh -File install-profile.ps1 -WhatIf            # 只看要做什么，不落盘
    pwsh -File install-profile.ps1 -Uninstall         # 卸载（还原依赖与 bundles）

  做的事（每一步都会打印）：
    1. 备份 profile 的 package.json（带时间戳）
    2. 加一条 `link:` 依赖指向本插件目录
    3. 把包名追加进 `dsh.profile.bundles`
    4. 在 profile 的 node_modules 下建链接（Windows 用 junction，其它平台用符号链接）
    5. 校验写回的文件能解析、两项都在
  之后**完全退出并重开** DSH Desktop 才生效。
#>
[CmdletBinding()]
param(
  [string]$Profile = "desktop",
  [string]$DshHome = $(if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE ".dsh" }),
  [string]$PluginDir = "",
  [switch]$Uninstall,
  [switch]$WhatIf
)

# PS 5.1 里 $PSScriptRoot 在参数默认值求值时可能是空的，所以在这里兜底
if (-not $PluginDir) {
  $PluginDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
}

$ErrorActionPreference = "Stop"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Say($message) { Write-Host "  $message" }
function Fail($message) { Write-Host "✗ $message" -ForegroundColor Red; exit 1 }

Write-Host "`n=== dsh-codex-effort-slider 安装器 ===" -ForegroundColor Cyan
Say "DSH home     : $DshHome"
Say "profile      : $Profile"
Say "插件目录     : $PluginDir"
Say "模式         : $(if ($Uninstall) { '卸载' } else { '安装' })"

# ── 前置检查 ────────────────────────────────────────────────────────────────
$profileDir = Join-Path $DshHome (Join-Path "profiles" $Profile)
if (-not (Test-Path $profileDir)) {
  Fail "找不到 profile 目录：$profileDir`n  先用 DSH 启动过一次这个 profile（例如 `dsh --profile $Profile`），它才会被创建。"
}
$manifestPath = Join-Path $profileDir "package.json"
if (-not (Test-Path $manifestPath)) { Fail "profile 里没有 package.json：$manifestPath" }
if (-not $Uninstall) {
  $PluginDir = (Get-Item -LiteralPath $PluginDir).FullName.TrimEnd([IO.Path]::DirectorySeparatorChar)
  $pluginManifest = Join-Path $PluginDir "package.json"
  if (-not (Test-Path $pluginManifest)) { Fail "插件目录里没有 package.json：$PluginDir" }
  $plugin = Get-Content $pluginManifest -Raw -Encoding utf8 | ConvertFrom-Json
  if ($plugin.name -ne "dsh-codex-effort-slider") { Fail "插件 package.json 的包名不匹配" }
  if (-not $plugin.dsh.bundle.patch) { Fail "插件没有声明 dsh.bundle.patch（DSH 需要它来挂进组合包）" }
}
$name = if ($Uninstall) { "dsh-codex-effort-slider" } else { $plugin.name }

# ── 读 profile 清单 ────────────────────────────────────────────────────────
$raw = Get-Content $manifestPath -Raw -Encoding utf8
try { $manifest = $raw | ConvertFrom-Json } catch { Fail "profile 的 package.json 解析失败：$($_.Exception.Message)" }
if (-not $manifest.PSObject.Properties["dependencies"]) {
  $manifest | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force
}
if (-not $manifest.PSObject.Properties["dsh"]) {
  $manifest | Add-Member -NotePropertyName dsh -NotePropertyValue ([pscustomobject]@{}) -Force
}

$depSpec = "link:" + ($PluginDir -replace "\\", "/")
if ($Uninstall) {
  if ($manifest.dependencies.PSObject.Properties[$name]) { $manifest.dependencies.PSObject.Properties.Remove($name) }
  $bundles = @($manifest.dsh.profile.bundles | Where-Object { $_ -ne $name })
} else {
  $manifest.dependencies | Add-Member -NotePropertyName $name -NotePropertyValue $depSpec -Force
  $bundles = @($manifest.dsh.profile.bundles)
  if ($bundles -notcontains $name) { $bundles += $name }
}
if (-not $manifest.dsh.PSObject.Properties["profile"]) {
  $manifest.dsh | Add-Member -NotePropertyName profile -NotePropertyValue ([pscustomobject]@{}) -Force
}
$manifest.dsh.profile | Add-Member -NotePropertyName bundles -NotePropertyValue $bundles -Force

$json = $manifest | ConvertTo-Json -Depth 20
try { $null = $json | ConvertFrom-Json } catch { Fail "写回前校验失败（不会落盘）：$($_.Exception.Message)" }

Write-Host "`n--- 将要写入的改动 ---"
Say "dependencies[""$name""] = $(if ($Uninstall) { '(移除)' } else { $depSpec })"
Say "dsh.profile.bundles  = $($bundles -join ', ')"

if ($WhatIf) { Write-Host "`n（-WhatIf：没有落盘）" -ForegroundColor Yellow; exit 0 }

$modulesDir = Join-Path $profileDir 'node_modules'
$linkPath = Join-Path $modulesDir $name
$existing = Get-Item -LiteralPath $linkPath -Force -ErrorAction SilentlyContinue
if ($existing -and $existing.LinkType -notin @('Junction', 'SymbolicLink')) {
  Fail "目标不是插件目录链接，已保留原目录：$linkPath"
}

function Test-PluginTarget {
  $item = Get-Item -LiteralPath $linkPath -Force -ErrorAction SilentlyContinue
  if (!$item -or !$item.Target) { return $false }
  $destination = @($item.Target)[0]
  if (![IO.Path]::IsPathRooted($destination)) { $destination = Join-Path $modulesDir $destination }
  $actual = [IO.Path]::GetFullPath($destination).TrimEnd([IO.Path]::DirectorySeparatorChar)
  if ($env:OS -eq 'Windows_NT') { return $actual -ieq $PluginDir }
  return $actual -ceq $PluginDir
}

$operation = [guid]::NewGuid().ToString('N')
$backup = "$manifestPath.bak-$operation"
$oldLink = "$linkPath.previous-$operation"
$stagedManifest = "$manifestPath.new-$operation"
$moved = $false
$created = $false
try {
  [IO.File]::WriteAllText($stagedManifest, $json, $utf8NoBom)
  if ($existing -and ($Uninstall -or !(Test-PluginTarget))) {
    [IO.Directory]::Move($linkPath, $oldLink)
    $moved = $true
  }
  if (!$Uninstall) {
    if (!$existing -or $moved) {
      [IO.Directory]::CreateDirectory($modulesDir) | Out-Null
      $type = if ($env:OS -eq 'Windows_NT') { 'Junction' } else { 'SymbolicLink' }
      New-Item -ItemType $type -Path $linkPath -Target $PluginDir -ErrorAction Stop | Out-Null
      $created = $true
    }
    if (!(Test-PluginTarget)) { throw "目录链接未指向本次安装目录：$PluginDir" }
    $loadedManifest = Join-Path $linkPath 'package.json'
    if ((Get-FileHash -LiteralPath $loadedManifest).Hash -ne (Get-FileHash -LiteralPath $pluginManifest).Hash) {
      throw "从 DSH 加载路径读取的 package.json 与安装包不一致"
    }
  }
  [IO.File]::Replace($stagedManifest, $manifestPath, $backup)
} catch {
  if ($created) { [IO.Directory]::Delete($linkPath) }
  if ($moved) { [IO.Directory]::Move($oldLink, $linkPath) }
  throw
} finally {
  if ([IO.File]::Exists($stagedManifest)) { [IO.File]::Delete($stagedManifest) }
}
if ($moved) { [IO.Directory]::Delete($oldLink) }
Say "已备份：$backup"


if ($Uninstall) {
  Write-Host "`n卸载完成。完全退出并重开 DSH Desktop 后生效。`n" -ForegroundColor Green
} else {
  Write-Host "`n安装完成 ✅  现在**完全退出并重开** DSH Desktop（关窗口不够，要退出进程）。" -ForegroundColor Green
  Write-Host "重开后打开模型菜单，『推理等级』那一行下面就会出现滑条。`n"
}
