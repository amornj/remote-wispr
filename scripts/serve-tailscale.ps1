$ErrorActionPreference = 'Stop'
$tailscaleCommand = Get-Command tailscale -ErrorAction SilentlyContinue
$tailscaleExecutable = if ($tailscaleCommand) { $tailscaleCommand.Source } else { 'C:\Program Files\Tailscale\tailscale.exe' }
if (-not (Test-Path -LiteralPath $tailscaleExecutable)) { throw 'Install Tailscale from https://tailscale.com/download/windows and sign in first.' }
& $tailscaleExecutable serve --bg http://127.0.0.1:8787
if ($LASTEXITCODE -ne 0) { throw 'Tailscale Serve could not start. Follow the HTTPS setup URL shown above, then run this script again.' }
& $tailscaleExecutable serve status
Write-Output 'Use the HTTPS .ts.net address in the webapp. Keep Tailscale connected on your phone too.'
