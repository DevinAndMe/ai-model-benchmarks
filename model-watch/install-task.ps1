# Register the model watch with Windows Task Scheduler. Idempotent — run it
# again to change the interval or to repair a broken registration.
#
#   pwsh -File model-watch\install-task.ps1
#   pwsh -File model-watch\install-task.ps1 -IntervalMinutes 30
#
# It registers two tasks under the "Johanna Benchmarks" folder:
#
#   OpenRouter Model Watch        the check itself, every -IntervalMinutes and
#                                 once at logon
#   OpenRouter Model Watch Toast  no trigger of its own; the check starts it on
#                                 demand when it has news
#
# The split exists so the check can run with no console window at all. A task
# set to "run whether the user is logged on or not" runs in session 0, where
# nothing is ever drawn on screen — but session 0 also has no desktop to put a
# toast on, so the toast is handed to the second task, which Task Scheduler
# starts in the logged-on session. Registering an S4U (logged-off) task can be
# refused on some machines; the script falls back to an interactive task, which
# works exactly as well except that it flashes a console window each run and
# only runs while you are logged in.

[CmdletBinding()]
param(
    [ValidateRange(5, 720)][int]$IntervalMinutes = 15,
    [ValidateSet('Auto', 'Background', 'Interactive')][string]$Mode = 'Auto',
    [string]$NodePath,
    [string]$TaskFolder = 'Johanna Benchmarks',
    [string]$TaskName = 'OpenRouter Model Watch'
)

$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here 'check-new-models.mjs'
$toastScript = Join-Path $here 'toast.ps1'
$payload = Join-Path $here 'state\pending-toast.json'
$taskPath = "\$TaskFolder\"
$toastName = "$TaskName Toast"

if (-not $NodePath) {
    $NodePath = (Get-Command node -ErrorAction SilentlyContinue).Source
}
if (-not $NodePath -or -not (Test-Path -LiteralPath $NodePath)) {
    throw "Could not find node.exe. Pass -NodePath 'C:\path\to\node.exe'."
}
if (-not (Test-Path -LiteralPath $script)) { throw "Missing $script" }

$me = "$env:USERDOMAIN\$env:USERNAME"

Write-Host "Registering the OpenRouter model watch" -ForegroundColor Cyan
Write-Host "  node      $NodePath"
Write-Host "  script    $script"
Write-Host "  interval  every $IntervalMinutes minutes"
Write-Host "  as        $me"

# --- the toast task: on demand only, always in the interactive session --------
$toastAction = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$toastScript`" -PayloadFile `"$payload`"" `
    -WorkingDirectory $here
$toastSettings = New-ScheduledTaskSettingsSet -MultipleInstances Parallel -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
$toastPrincipal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $toastName -TaskPath $taskPath -Action $toastAction `
    -Settings $toastSettings -Principal $toastPrincipal -Force `
    -Description 'Draws the model-watch toast on the desktop. Started on demand by the check; it has no schedule of its own.' | Out-Null
Write-Host "  ok        $taskPath$toastName" -ForegroundColor Green

# --- the check itself ---------------------------------------------------------
$action = New-ScheduledTaskAction -Execute $NodePath `
    -Argument "`"$script`" --quiet" -WorkingDirectory $here

# StartWhenAvailable is what makes a check that was missed while the machine was
# asleep or off run shortly after it wakes up, instead of waiting for the next
# slot. IgnoreNew means a hung check can never pile up behind itself.
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) `
    -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)

$repeating = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $me
$atLogon.Delay = 'PT2M'
$triggers = @($repeating, $atLogon)

function Register-Watch([string]$logonType) {
    $principal = New-ScheduledTaskPrincipal -UserId $me -LogonType $logonType -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -TaskPath $taskPath -Action $action `
        -Trigger $triggers -Settings $settings -Principal $principal -Force `
        -Description "Checks the OpenRouter model feed every $IntervalMinutes minutes and notifies (Pushover + Windows toast) when an id shows up that was not there before. Part of the johanna-benchmarks repo: model-watch\check-new-models.mjs." | Out-Null
}

$registeredMode = $null
if ($Mode -ne 'Interactive') {
    try {
        Register-Watch 'S4U'
        $registeredMode = 'Background'
    }
    catch {
        if ($Mode -eq 'Background') { throw }
        Write-Host "  note      this machine would not register a logged-off task ($($_.Exception.Message.Trim()))" -ForegroundColor Yellow
        Write-Host "            falling back to an interactive task" -ForegroundColor Yellow
    }
}
if (-not $registeredMode) {
    Register-Watch 'Interactive'
    $registeredMode = 'Interactive'
}

Write-Host "  ok        $taskPath$TaskName ($registeredMode)" -ForegroundColor Green

$info = Get-ScheduledTaskInfo -TaskName $TaskName -TaskPath $taskPath
Write-Host ""
Write-Host "Next run: $($info.NextRunTime)"
if ($registeredMode -eq 'Interactive') {
    Write-Host "Interactive mode runs only while you are logged in, and flashes a console window each check." -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Try it now:  Start-ScheduledTask -TaskName '$TaskName' -TaskPath '$taskPath'"
Write-Host "Log:         $(Join-Path $here 'logs\watch.log')"
Write-Host "Remove:      pwsh -File $(Join-Path $here 'uninstall-task.ps1')"
