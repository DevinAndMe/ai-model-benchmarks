# Put the Pushover credentials where the watch can find them, without them ever
# passing through a terminal or a chat window.
#
#   pwsh -File model-watch\setup-pushover.ps1
#   pwsh -File model-watch\setup-pushover.ps1 -Token abc… -UserKey uxyz…
#
# By default it copies the two SecureStrings the admin-notification stack
# already keeps in SSM (see OtrMobileBackend\server-notificiation-stack) into
# model-watch\.env, which is gitignored. That reuses the "OTR Alerts" Pushover
# application, so these pushes land in the same app on the phone; make a second
# application at https://pushover.net/apps/build and pass -Token if you would
# rather they arrive under their own name and icon.

[CmdletBinding()]
param(
    [string]$Token,
    [string]$UserKey,
    [string]$Region = 'us-east-1',
    [string]$TokenParam = '/otr-notification/pushover/api-token',
    [string]$UserParam = '/otr-notification/pushover/user-key',
    [switch]$SkipTest
)

$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $here '.env'

function Get-SsmValue([string]$name) {
    $value = aws ssm get-parameter --name $name --with-decryption --region $Region `
        --query Parameter.Value --output text 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Could not read $name from SSM: $value" }
    return ($value | Out-String).Trim()
}

if (-not $Token) {
    Write-Host "Reading $TokenParam from SSM…"
    $Token = Get-SsmValue $TokenParam
}
if (-not $UserKey) {
    Write-Host "Reading $UserParam from SSM…"
    $UserKey = Get-SsmValue $UserParam
}
if (-not $Token -or -not $UserKey) { throw 'Both a Pushover application token and a user key are required.' }

# Rewrite only our two keys, so anything else in .env survives.
$lines = @()
if (Test-Path -LiteralPath $envFile) {
    $lines = Get-Content -LiteralPath $envFile | Where-Object { $_ -notmatch '^\s*PUSHOVER_(TOKEN|USER)\s*=' }
}
$lines += "PUSHOVER_TOKEN=$Token"
$lines += "PUSHOVER_USER=$UserKey"
Set-Content -LiteralPath $envFile -Value $lines -Encoding utf8

Write-Host "Wrote PUSHOVER_TOKEN and PUSHOVER_USER to $envFile (gitignored)." -ForegroundColor Green

if (-not $SkipTest) {
    Write-Host 'Sending a test notification…'
    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if ($node) { & $node (Join-Path $here 'check-new-models.mjs') --test }
    else { Write-Host 'node.exe not on PATH — run: node model-watch\check-new-models.mjs --test' -ForegroundColor Yellow }
}
