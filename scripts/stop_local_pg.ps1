$ErrorActionPreference = "Stop"
$PgBin = "C:\Program Files\PostgreSQL\18\bin"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RepoRoot ".local\pgdata"

if (Test-Path (Join-Path $DataDir "PG_VERSION")) {
    & "$PgBin\pg_ctl.exe" -D $DataDir stop -m fast | Out-Host
}
