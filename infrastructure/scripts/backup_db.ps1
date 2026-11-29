param(
    [string]$DbHost = "127.0.0.1",
    [int]$Port = 55432,
    [string]$User = "dineos",
    [string]$Database = "dineos",
    [string]$OutputFile = ""
)

$ErrorActionPreference = "Stop"
$PgDump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$BackupDir = Join-Path $RepoRoot "backups"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

if (-not $OutputFile) {
    $ts = Get-Date -Format "yyyyMMdd_HHmmss"
    $OutputFile = Join-Path $BackupDir "${Database}_${ts}.sql"
}

$env:PGPASSWORD = if ($env:PGPASSWORD) { $env:PGPASSWORD } else { "dineos_dev_password" }
& $PgDump -h $DbHost -p $Port -U $User -d $Database --no-owner --no-privileges -f $OutputFile
if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed with exit code $LASTEXITCODE"
}
Write-Host "Backup created: $OutputFile"
