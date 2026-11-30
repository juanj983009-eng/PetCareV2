param(
    [ValidateSet("demo", "normal")]
    [string]$Environment = "demo",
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

if (-not (Test-Path -LiteralPath $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$timestampUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$fileStamp = Get-Date -Format "yyyyMMdd_HHmmss"
$fileName = "petcare_${Environment}_${fileStamp}.dump"
$backupPath = Join-Path $BackupDir $fileName
$containerTempPath = "/tmp/$fileName"

try {
    & docker exec $containerId pg_dump -U $pgUser -d $pgDb -Fc -f $containerTempPath
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump falló con código de salida $LASTEXITCODE."
    }

    & docker cp "${containerId}:${containerTempPath}" $backupPath
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backupPath)) {
        throw "No se pudo copiar el respaldo desde el contenedor PostgreSQL."
    }
}
finally {
    & docker exec $containerId rm -f $containerTempPath *> $null
}

$fileInfo = Get-Item -LiteralPath $backupPath
$sha256 = (Get-FileHash -LiteralPath $backupPath -Algorithm SHA256).Hash.ToLowerInvariant()

$shaFile = "$backupPath.sha256"
Set-Content -LiteralPath $shaFile -Value "$sha256 *$fileName" -Encoding ascii

$manifestPath = Join-Path $BackupDir "backup-manifest.csv"
if (-not (Test-Path -LiteralPath $manifestPath)) {
    Set-Content -LiteralPath $manifestPath -Value "timestamp_utc,environment,database,file_name,size_bytes,sha256" -Encoding utf8
}
Add-Content -LiteralPath $manifestPath -Value "$timestampUtc,$Environment,$pgDb,$fileName,$($fileInfo.Length),$sha256" -Encoding utf8

Write-Output "Respaldo completado:"
Write-Output "  Entorno:   $Environment ($pgDb)"
Write-Output "  Fecha UTC: $timestampUtc"
Write-Output "  Archivo:   $backupPath"
Write-Output "  Tamaño:    $($fileInfo.Length) bytes"
Write-Output "  SHA-256:   $sha256"
