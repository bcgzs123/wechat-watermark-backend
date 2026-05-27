@echo off
"%USERPROFILE%\Downloads\cloudflared.exe" tunnel --url http://127.0.0.1:3000 > "%TEMP%\cf-tunnel.log" 2>&1
