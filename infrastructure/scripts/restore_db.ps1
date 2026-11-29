param(
    [Parameter(Mandatory=$true)]
    [string]$BackupFile,
    [string]$DbHost = "127.0.0.1",
    [int]$Port = 55432,
    [string]$User = "dineos",
    [string]$TargetDatabase = "dineos_restore_verify"
)

$ErrorActionPreference = "Stop"
$Psql = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$env:PGPASSWORD = if ($env:PGPASSWORD) { $env:PGPASSWORD } else { "dineos_dev_password" }

& $Psql -h $DbHost -p $Port -U $User -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $TargetDatabase;"
& $Psql -h $DbHost -p $Port -U $User -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $TargetDatabase OWNER $User;"
& $Psql -h $DbHost -p $Port -U $User -d $TargetDatabase -v ON_ERROR_STOP=1 -f $BackupFile
if ($LASTEXITCODE -ne 0) {
    throw "Restore failed with exit code $LASTEXITCODE"
}
Write-Host "Restored $BackupFile into database $TargetDatabase successfully."
