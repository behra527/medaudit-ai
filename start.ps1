param([int]$Port = 8000)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (!(Test-Path 'frontend\dist\index.html')) { throw 'Build frontend first: run .\setup.ps1' }
if (!(Test-Path 'backend\.env')) { throw 'Missing backend\.env: run .\setup.ps1 first' }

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
            docker compose up -d --wait
        } else {
            docker compose -f backend\docker-compose.yml --env-file backend\.env up -d --wait db
        }
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL startup failed' }
    }
}

if (-not $env:OLLAMA_MODELS -and (Test-Path 'D:\AI\Models\Ollama')) {
    $env:OLLAMA_MODELS = 'D:\AI\Models\Ollama'
}

try {
    Invoke-RestMethod http://127.0.0.1:11434/api/tags -TimeoutSec 3 | Out-Null
} catch {
    Write-Warning 'Ollama not reachable. Run ollama serve in a separate terminal; extraction still works without AI.'
}

Set-Location backend
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port $Port
