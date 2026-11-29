$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

# Detect Wi-Fi / LAN IPv4 so real phones on the same Wi-Fi can scan QR codes
$LanIp = (Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.InterfaceAlias -notlike '*vEthernet*' -and $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -First 1 -ExpandProperty IPAddress)

if (-not $LanIp) { $LanIp = "127.0.0.1" }
$env:PUBLIC_APP_URL = "http://${LanIp}:3000"
$env:BACKEND_INTERNAL_URL = "http://127.0.0.1:8000"

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host " DineOS Live Local / Wi-Fi Server Launcher" -ForegroundColor Cyan
Write-Host " Open on this PC:    http://localhost:3000" -ForegroundColor Green
Write-Host " Open/Scan on Phone: http://${LanIp}:3000" -ForegroundColor Green
Write-Host "=====================================================" -ForegroundColor Cyan

Start-Process -FilePath (Join-Path $RepoRoot ".venv\Scripts\python.exe") -ArgumentList @("-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000") -WorkingDirectory (Join-Path $RepoRoot "apps\api")
Start-Process -FilePath "node" -ArgumentList @(".\node_modules\next\dist\bin\next","start","-H","0.0.0.0","-p","3000") -WorkingDirectory (Join-Path $RepoRoot "apps\web")
