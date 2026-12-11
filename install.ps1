#Requires -Version 5.1
<#
    安装 / 卸载 ComfyUI ↔ Photoshop CEP 面板（Windows）
    用法：
        .\install.ps1                 安装（默认读脚本所在目录，装到 %APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel）
        .\install.ps1 -Uninstall      卸载面板（保留用户数据：主题、头像、设置）
        .\install.ps1 -Uninstall -PurgeUserData   卸载并清空用户数据
        .\install.ps1 -DryRun         只打印将要执行的动作，不写入
        .\install.ps1 -ExtensionsDir "D:\CEP\extensions"   指定扩展目录
        .\install.ps1 -NoBackup       覆盖安装时不备份旧版本
    说明：只写 HKCU 注册表与 %APPDATA%，不需要管理员权限。
#>

param(
    [string]$Source = '',
    [string]$ExtensionsDir = '',
    [switch]$Uninstall,
    [switch]$PurgeUserData,
    [switch]$NoBackup,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$BundleName = 'comfyui-ps-panel'

function Write-Step([string]$Text) { Write-Host "==> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text)   { Write-Host "  [OK] $Text" -ForegroundColor Green }
function Write-Warn2([string]$Text){ Write-Host "  [!]  $Text" -ForegroundColor Yellow }
function Write-Info([string]$Text) { Write-Host "       $Text" -ForegroundColor DarkGray }

if (-not $Source) { $Source = $PSScriptRoot }
if (-not $ExtensionsDir) { $ExtensionsDir = Join-Path $env:APPDATA 'Adobe\CEP\extensions' }

$Dest = Join-Path $ExtensionsDir $BundleName
$UserDataDir = Join-Path $env:APPDATA 'comfyui-ps-panel'

Write-Host ''
Write-Host 'ComfyUI <-> Photoshop 面板 安装脚本' -ForegroundColor White
Write-Host '----------------------------------------' -ForegroundColor DarkGray
Write-Info "源目录 : $Source"
Write-Info "目标目录: $Dest"
if ($DryRun) { Write-Warn2 'DRY-RUN：只显示计划，不修改任何东西' }
Write-Host ''

# ---------- 卸载 ----------
if ($Uninstall) {
    Write-Step '卸载面板'
    if (Test-Path -LiteralPath $Dest) {
        if ($DryRun) { Write-Info "(dry-run) 将删除 $Dest" }
        else { Remove-Item -LiteralPath $Dest -Recurse -Force; Write-Ok "已删除扩展目录：$Dest" }
    } else {
        Write-Warn2 "扩展目录不存在，无需删除：$Dest"
    }

    if ($PurgeUserData) {
        if (Test-Path -LiteralPath $UserDataDir) {
            if ($DryRun) { Write-Info "(dry-run) 将删除用户数据：$UserDataDir" }
            else { Remove-Item -LiteralPath $UserDataDir -Recurse -Force; Write-Ok "已删除用户数据：$UserDataDir" }
        } else {
            Write-Info "用户数据目录不存在，跳过。"
        }
    } else {
        Write-Info "用户数据已保留（主题 / 头像 / 设置）：$UserDataDir"
        Write-Info "如需一并清除，加参数 -PurgeUserData"
    }

    Write-Host ''
    Write-Host '完成。建议完全退出并重新打开 Photoshop。' -ForegroundColor Green
    exit 0
}

# ---------- 安装 ----------
$Manifest = Join-Path $Source 'CSXS\manifest.xml'
if (-not (Test-Path -LiteralPath $Manifest)) {
    Write-Host ''
    Write-Host "源目录不是完整的插件：找不到 CSXS\manifest.xml" -ForegroundColor Red
    Write-Info "当前源目录：$Source"
    Write-Info '请把脚本放在仓库根目录，或用 -Source 指定面板目录。'
    exit 1
}

$psRunning = @(Get-Process -Name Photoshop -ErrorAction SilentlyContinue).Count -gt 0

# 1. CEP 调试模式
Write-Step '启用 CEP 调试模式（HKCU\Software\Adobe\CSXS.6 ~ CSXS.14）'
if ($DryRun) {
    Write-Info '(dry-run) 将写入 PlayerDebugMode = "1"（字符串）'
} else {
    foreach ($v in 6..14) {
        $key = "HKCU:\Software\Adobe\CSXS.$v"
        if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
        New-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force | Out-Null
    }
    Write-Ok 'PlayerDebugMode 已写入 CSXS.6 ~ CSXS.14'
}

# 2. 备份旧版本（放在扩展目录之外，避免 CEP 扫描到重复面板）
Write-Step '处理已安装的旧版本'
if (Test-Path -LiteralPath $Dest) {
    if ($NoBackup) {
        Write-Warn2 '已存在旧版本，按 -NoBackup 直接覆盖'
    } else {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $backupDir = Join-Path $env:APPDATA "comfyui-ps-panel\backup\extension-$stamp"
        if ($DryRun) {
            Write-Info "(dry-run) 将备份旧版本到 $backupDir"
        } else {
            New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
            Copy-Item -LiteralPath $Dest -Destination $backupDir -Recurse -Force
            Write-Ok "旧版本已备份：$backupDir"
        }
    }
} else {
    Write-Info '未检测到旧版本，直接安装。'
}

# 3. 复制面板
Write-Step '复制面板到 CEP 扩展目录'
if ($DryRun) {
    Write-Info "(dry-run) 将把 $Source 复制到 $Dest（排除 .git）"
} else {
    New-Item -ItemType Directory -Force -Path $ExtensionsDir | Out-Null

    $robocopy = Get-Command robocopy.exe -ErrorAction SilentlyContinue
    if ($robocopy) {
        $roboArgs = @(
            $Source, $Dest,
            '/E', '/COPY:DAT', '/R:1', '/W:1',
            '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
            '/XD', (Join-Path $Source '.git')
        )
        & $robocopy.Source @roboArgs | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "复制失败（robocopy 退出码 $LASTEXITCODE）" }
    } else {
        Get-ChildItem -LiteralPath $Source -Force | Where-Object { $_.Name -ne '.git' } | ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination $Dest -Recurse -Force
        }
    }
}

# 4. 校验
Write-Step '校验安装结果'
if ($DryRun) {
    Write-Info '(dry-run) 将检查 CSXS\manifest.xml、index.html'
} else {
    $checks = @(
        (Join-Path $Dest 'CSXS\manifest.xml'),
        (Join-Path $Dest 'index.html'),
        (Join-Path $Dest 'js\main.js')
    )
    foreach ($f in $checks) {
        if (-not (Test-Path -LiteralPath $f)) { throw "安装不完整，缺少文件：$f" }
    }
    $size = (Get-ChildItem -LiteralPath $Dest -Recurse -File | Measure-Object -Property Length -Sum).Sum
    Write-Ok ('面板文件已就位，共 {0} KB' -f [math]::Round($size / 1KB))
}

Write-Host ''
if ($psRunning) {
    Write-Warn2 '检测到 Photoshop 正在运行：请完全退出（任务管理器确认 Photoshop.exe 结束）后重新打开。'
} else {
    Write-Info '请打开 Photoshop，菜单：窗口 -> 扩展（部分版本叫「增效工具」）-> ComfyUI <-> PS 桥接'
}
Write-Host '安装完成。' -ForegroundColor Green
Write-Host ''
Write-Info '卸载：.\install.ps1 -Uninstall'
Write-Info '更多排错：docs/INSTALL.md'
