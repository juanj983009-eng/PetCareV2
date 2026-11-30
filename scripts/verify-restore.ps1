param(
    [ValidateSet("demo", "normal")]
    [string]$Environment = "demo",
    [string]$BackupFile = "",
    [string]$BackupDir = (Join-Path $env:LOCALAPPDATA "PetCare\backups")
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$isDemo = $Environment -eq "demo"
$projectName = if ($isDemo) { "petcare-demo" } else { "petcare" }
$envFileName = if ($isDemo) { ".env.demo" } else { ".env" }
$composeFileName = if ($isDemo) { "compose.demo.yaml" } else { "compose.yaml" }
$envFile = Join-Path $projectRoot $envFileName
$composeFile = Join-Path $projectRoot $composeFileName

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker no está disponible. Inicia Docker Desktop e inténtalo nuevamente."
}

& $env:ComSpec /d /c "docker info >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    throw "Docker no está disponible. Inicia Docker Desktop e inténtalo nuevamente."
}

if (-not (Test-Path -LiteralPath $envFile)) {
    throw "Falta el archivo de entorno esperado para '$Environment'."
}

if (-not $BackupFile) {
    if (-not (Test-Path -LiteralPath $BackupDir)) {
        throw "No existe la carpeta de respaldos: $BackupDir"
    }
    $latest = Get-ChildItem -LiteralPath $BackupDir -Filter "petcare_${Environment}_*.dump" |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $latest) {
        throw "No se encontró ningún respaldo para '$Environment' en $BackupDir"
    }
    $BackupFile = $latest.FullName
}

if (-not (Test-Path -LiteralPath $BackupFile)) {
    throw "No se encontró el archivo de respaldo: $BackupFile"
}

$actualSha = (Get-FileHash -LiteralPath $BackupFile -Algorithm SHA256).Hash.ToLowerInvariant()
$shaSidecar = "$BackupFile.sha256"
if (Test-Path -LiteralPath $shaSidecar) {
    $expectedSha = ((Get-Content -LiteralPath $shaSidecar -TotalCount 1) -split '\s+')[0].Trim().ToLowerInvariant()
    if ($expectedSha -and $expectedSha -ne $actualSha) {
        throw "El SHA-256 del respaldo no coincide con $shaSidecar."
    }
}

$envMap = @{}
Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') {
        $envMap[$matches[1].Trim()] = $matches[2].Trim()
    }
}

$pgUser = if ($envMap.ContainsKey("POSTGRES_USER") -and $envMap["POSTGRES_USER"]) { $envMap["POSTGRES_USER"] } else { "petcare" }
$pgDb = if ($envMap.ContainsKey("POSTGRES_DB") -and $envMap["POSTGRES_DB"]) { $envMap["POSTGRES_DB"] } else { "petcare" }

$containerId = (& docker compose --project-name $projectName --env-file $envFile -f $composeFile ps -q postgres).Trim()
if (-not $containerId) {
    throw "El servicio postgres no está en ejecución para el entorno '$Environment'."
}

$tempDb = "petcare_restore_verify_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
$fileName = Split-Path -Leaf $BackupFile
$containerTempDump = "/tmp/verify_$fileName"

function Invoke-PsqlScalar([string]$dbName, [string]$sql) {
    $out = & docker exec $containerId psql -U $pgUser -d $dbName -t -A -c $sql
    if ($LASTEXITCODE -ne 0) {
        throw "Error consultando '$dbName': $sql"
    }
    return ($out | Out-String).Trim()
}

try {
    & docker exec $containerId psql -U $pgUser -d postgres -c "CREATE DATABASE $tempDb;" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo crear la base temporal $tempDb."
    }

    & docker cp $BackupFile "${containerId}:${containerTempDump}"
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo copiar el respaldo al contenedor PostgreSQL."
    }

    & docker exec $containerId pg_restore --no-owner --no-privileges -U $pgUser -d $tempDb $containerTempDump
    if ($LASTEXITCODE -ne 0) {
        throw "pg_restore falló con código de salida $LASTEXITCODE."
    }

    $flywaySql = "SELECT version || ' (' || description || ')' FROM flyway_schema_history WHERE success = true ORDER BY installed_rank DESC LIMIT 1;"
    $srcFlyway = Invoke-PsqlScalar $pgDb $flywaySql
    $dstFlyway = Invoke-PsqlScalar $tempDb $flywaySql

    $srcPatients = [int64](Invoke-PsqlScalar $pgDb "SELECT count(*) FROM patients;")
    $dstPatients = [int64](Invoke-PsqlScalar $tempDb "SELECT count(*) FROM patients;")

    $srcAppts = [int64](Invoke-PsqlScalar $pgDb "SELECT count(*) FROM appointments;")
    $dstAppts = [int64](Invoke-PsqlScalar $tempDb "SELECT count(*) FROM appointments;")

    $srcMovements = [int64](Invoke-PsqlScalar $pgDb "SELECT count(*) FROM inventory_movements;")
    $dstMovements = [int64](Invoke-PsqlScalar $tempDb "SELECT count(*) FROM inventory_movements;")

    if ($srcFlyway -ne $dstFlyway -or $srcPatients -ne $dstPatients -or $srcAppts -ne $dstAppts -or $srcMovements -ne $dstMovements) {
        throw "Discrepancia detectada entre origen ($pgDb) y restauración temporal ($tempDb)."
    }

    Write-Output "Verificación de restauración exitosa:"
    Write-Output "  Respaldo:       $BackupFile"
    Write-Output "  SHA-256:        $actualSha"
    Write-Output "  Base temporal:  $tempDb (eliminada tras verificar)"
    Write-Output "  Última Flyway:  $dstFlyway"
    Write-Output "  patients:       $dstPatients (origen: $srcPatients)"
    Write-Output "  appointments:   $dstAppts (origen: $srcAppts)"
    Write-Output "  inventory_mov:  $dstMovements (origen: $srcMovements)"
}
finally {
    & docker exec $containerId rm -f $containerTempDump *> $null
    & docker exec $containerId psql -U $pgUser -d postgres -c "DROP DATABASE IF EXISTS $tempDb WITH (FORCE);" *> $null
}
