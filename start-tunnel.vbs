Set WshShell = CreateObject("WScript.Shell")
cfPath = WshShell.ExpandEnvironmentStrings("%USERPROFILE%") & "\Downloads\cloudflared.exe"
logFile = WshShell.ExpandEnvironmentStrings("%TEMP%") & "\cf-tunnel.log"

cmd = """" & cfPath & """ tunnel --url http://127.0.0.1:3000 > """ & logFile & """ 2>&1"
WshShell.Run cmd, 0, False
