param(
    [switch]$SQLite,
    [string]$Model = 'qwen3.5:2b',
    [string]$EmbeddingModel = 'nomic-embed-text'
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Invoke-Step {
    param([string]$Exe, [string[]]$ArgsList)
    & $Exe @ArgsList
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed ($LASTEXITCODE)" }
}

if (!(Test-Path 'backend\.env')) {
    $setup = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $dbpass = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $lines = @(
        "MEDAUDIT_SETUP_CODE=$setup",
        'MEDAUDIT_DATA=data',
        'OLLAMA_BASE_URL=http://127.0.0.1:11434',
        "OLLAMA_MODEL=$Model",
        "OLLAMA_EMBED_MODEL=$EmbeddingModel",
        'MEDAUDIT_WORKER=1'
    )
    if (!$SQLite) {
        if (!(Test-Path '.env')) { "POSTGRES_PASSWORD=$dbpass" | Set-Content -Encoding ascii .env }
        $dbpass = ((Get-Content .env | Where-Object { $_ -like 'POSTGRES_PASSWORD=*' }) -replace '^POSTGRES_PASSWORD=', '')
        $lines += "DATABASE_URL=postgresql+psycopg://medaudit:$dbpass@127.0.0.1:5434/medaudit"
    }
    $lines | Set-Content -Encoding ascii backend\.env
    Write-Host "First administrator setup code (save privately): $setup"
} else {
    Write-Host 'Existing backend\.env preserved.'
}

$dbLine = Get-Content backend\.env | Where-Object { $_ -match '^DATABASE_URL=postgresql' } | Select-Object -First 1
if ($dbLine) {
    $pgPort = if ($dbLine -match '@(?:127\.0\.0\.1|localhost):(\d+)/') { [int]$Matches[1] } else { 5434 }
    $env:MEDAUDIT_PG_PORT = "$pgPort"
    $pgReady = $false
    try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $ar = $client.BeginConnect('127.0.0.1', $pgPort, $null, $null)
        $pgReady = $ar.AsyncWaitHandle.WaitOne(1000) -and $client.Connected
        $client.Close()
    } catch { $pgReady = $false }

    if (-not $pgReady) {
        if (Test-Path '.env') {
            Invoke-Step docker @('compose', 'up', '-d', '--wait')
        } else {
            Invoke-Step docker @('compose', '-f', 'backend\docker-compose.yml', '--env-file', 'backend\.env', 'up', '-d', '--wait', 'db')
        }
    }
}

if (-not $env:OLLAMA_MODELS -and (Test-Path 'D:\AI\Models\Ollama')) {
    $env:OLLAMA_MODELS = 'D:\AI\Models\Ollama'
}

Push-Location backend
try {
    if (!(Test-Path '.venv\Scripts\python.exe')) { Invoke-Step py @('-3.12', '-m', 'venv', '.venv') }
    Invoke-Step '.\.venv\Scripts\python.exe' @('-m', 'pip', 'install', '-r', 'requirements.txt')
    Invoke-Step '.\.venv\Scripts\python.exe' @('-m', 'alembic', 'upgrade', 'head')
} finally {
    Pop-Location
}

Push-Location frontend
try {
    Invoke-Step npm.cmd @('ci')
    Invoke-Step npm.cmd @('run', 'build')
} finally {
    Pop-Location
}

Write-Host 'Setup completed. Start Ollama if needed, then run .\start.ps1.'
