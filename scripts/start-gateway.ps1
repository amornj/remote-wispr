param([switch]$Background)
$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectDirectory
if (-not (Test-Path -LiteralPath '.env.gateway')) { & node scripts/setup.mjs; if ($LASTEXITCODE -ne 0) { throw 'Setup failed.' } }
if ($Background) {
    $logDirectory = Join-Path $projectDirectory '.runtime'
    New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
    $process = Start-Process -FilePath (Get-Command node).Source -ArgumentList @('--env-file=.env.gateway', 'gateway/index.mjs') -WorkingDirectory $projectDirectory -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDirectory 'gateway.log') -RedirectStandardError (Join-Path $logDirectory 'gateway-error.log')
    $process.Id | Set-Content -LiteralPath (Join-Path $logDirectory 'gateway.pid')
    Write-Output "Started gateway PID $($process.Id). Check .runtime/gateway.log for GPU readiness."
} else { & node --env-file=.env.gateway gateway/index.mjs }
