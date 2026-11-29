$ErrorActionPreference = "Stop"

$PgBin = "C:\Program Files\PostgreSQL\18\bin"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RepoRoot ".local\pgdata"
$LogFile = Join-Path $RepoRoot ".local\pg.log"
$Port = 55432

if (-not (Test-Path "$PgBin\initdb.exe")) {
    Write-Error "PostgreSQL 18 binaries not found at $PgBin"
    exit 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $RepoRoot ".local") | Out-Null

if (-not (Test-Path (Join-Path $DataDir "PG_VERSION"))) {
    Write-Host "Initializing local PostgreSQL 18 cluster at $DataDir..."
    & "$PgBin\initdb.exe" -D $DataDir -U postgres --auth=trust --encoding=UTF8 --locale=C | Out-Host
    Add-Content -Path (Join-Path $DataDir "postgresql.conf") -Value "`nlisten_addresses = '127.0.0.1'`nport = $Port`nmax_connections = 100`n"
}

$status = & "$PgBin\pg_ctl.exe" -D $DataDir status 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "Starting local PostgreSQL 18 on 127.0.0.1:$Port..."
    & "$PgBin\pg_ctl.exe" -D $DataDir -l $LogFile -o "-p $Port" start | Out-Host
} else {
    Write-Host "Local PostgreSQL 18 is already running on 127.0.0.1:$Port."
}

# Create role and databases idempotently
$sql = @"
DO \$\$
BEGIN
   IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dineos') THEN
      CREATE ROLE dineos LOGIN PASSWORD 'dineos_dev_password' SUPERUSER;
   END IF;
END
\$\$;
"@
& "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 -c $sql | Out-Host

foreach ($db in @("dineos", "dineos_test")) {
    $exists = & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'"
    if ($exists -ne "1") {
        Write-Host "Creating database $db..."
        & "$PgBin\psql.exe" -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $db OWNER dineos;" | Out-Host
    }
}

Write-Host "PostgreSQL 18 ready at postgresql+psycopg://dineos:dineos_dev_password@127.0.0.1:$Port/dineos"
