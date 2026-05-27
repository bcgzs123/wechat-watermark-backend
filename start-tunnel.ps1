# ============================================
# 阿乐去水印后端 - Cloudflare Tunnel 启动脚本
# ============================================

$backendDir = "C:\Users\beichen\WorkBuddy\2026-05-05-task-1\wechat-watermark-backend"
$urlFile = "$env:TEMP\cf-tunnel-url.txt"
$logFile = "$env:TEMP\cf-tunnel.log"
$cfPath = "$env:USERPROFILE\Downloads\cloudflared.exe"

Write-Output "========================================"
Write-Output "  阿乐去水印后端 - 启动中..."
Write-Output "========================================"

# 1. 清理旧进程
Write-Output "[1/3] 清理旧进程..."
$existing = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($p in $existing) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Remove-Item $urlFile -Force -ErrorAction SilentlyContinue
Remove-Item $logFile -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# 2. 启动后端
Write-Output "[2/3] 启动 Node.js 后端..."
$nodePath = (Get-Command node).Source
Start-Process -FilePath $nodePath -ArgumentList "server.js" -WorkingDirectory $backendDir -WindowStyle Hidden
Start-Sleep -Seconds 4

try {
    $r = Invoke-RestMethod -Uri "http://localhost:3000/health" -TimeoutSec 5
    Write-Output "  后端状态: OK"
} catch {
    Write-Output "  后端启动失败: $_"
    exit 1
}

if (-not (Test-Path $cfPath)) {
    Write-Output "  cloudflared 未找到！"
    Write-Output "  下载地址: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
    exit 1
}

# 3. 启动 Cloudflare Tunnel
Write-Output "[3/3] 启动 Cloudflare Tunnel..."

# 使用 bat 文件保持隧道持久运行
$batFile = Join-Path $backendDir "run-tunnel.bat"
if (-not (Test-Path $batFile)) {
    @"
@echo off
"%USERPROFILE%\Downloads\cloudflared.exe" tunnel --url http://127.0.0.1:3000 > "%TEMP%\cf-tunnel.log" 2>&1
"@ | Out-File -FilePath $batFile -Encoding ASCII
}

Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "`"$batFile`"" -WindowStyle Hidden

# 等待隧道 URL
Write-Output "  等待隧道建立..."
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 3
    if (Test-Path $logFile) {
        $content = Get-Content $logFile -Raw -ErrorAction SilentlyContinue
        if ($content -match 'https://([a-z0-9-]+)\.trycloudflare\.com') {
            $tunnelUrl = $matches[0]
            $tunnelUrl | Out-File -FilePath $urlFile -Encoding utf8
            
            # 验证
            Start-Sleep -Seconds 3
            try {
                $r = Invoke-RestMethod -Uri "$tunnelUrl/health" -TimeoutSec 10
                Write-Output ""
                Write-Output "========================================"
                Write-Output "  启动成功！"
                Write-Output "========================================"
                Write-Output "  API 地址: $tunnelUrl"
                Write-Output "  管理后台: $tunnelUrl/admin"
                Write-Output "  健康检查: $tunnelUrl/health"
                Write-Output "========================================"
                Write-Output "  管理后台密码: lms051119"
                Write-Output "  注意: 隧道 URL 每次重启会变化"
                Write-Output "  更新小程序 API 地址后重新编译"
                Write-Output "========================================"
            } catch {
                Write-Output "  隧道已创建: $tunnelUrl (等待同步中...)"
            }
            break
        }
    }
    $cfProc = Get-Process cloudflared -ErrorAction SilentlyContinue
    if (-not $cfProc) { Write-Output "  cloudflared 进程未运行"; break }
}
