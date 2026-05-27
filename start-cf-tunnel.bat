@echo off
set CF_PATH=%USERPROFILE%\Downloads\cloudflared.exe
set LOG_FILE=%TEMP%\cf-tunnel.log

echo Starting Cloudflare Tunnel...
echo Log: %LOG_FILE%

"%CF_PATH%" tunnel --url http://127.0.0.1:3000 > "%LOG_FILE%" 2>&1
