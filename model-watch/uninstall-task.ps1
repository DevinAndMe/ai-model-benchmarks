# Remove the model-watch scheduled tasks. The scripts, state and logs stay.
#
#   pwsh -File model-watch\uninstall-task.ps1

[CmdletBinding()]
param(
    [string]$TaskFolder = 'Johanna Benchmarks',
    [string]$TaskName = 'OpenRouter Model Watch'
)

$ErrorActionPreference = 'Stop'
$taskPath = "\$TaskFolder\"

foreach ($name in @($TaskName, "$TaskName Toast")) {
    $task = Get-ScheduledTask -TaskName $name -TaskPath $taskPath -ErrorAction SilentlyContinue
    if ($task) {
        Unregister-ScheduledTask -TaskName $name -TaskPath $taskPath -Confirm:$false
        Write-Host "Removed $taskPath$name" -ForegroundColor Green
    }
    else {
        Write-Host "Not registered: $taskPath$name"
    }
}

# Drop the folder too, if this was the last thing in it.
try {
    $folder = New-Object -ComObject Schedule.Service
    $folder.Connect()
    $root = $folder.GetFolder('\')
    $sub = $root.GetFolder($TaskFolder)
    if ($sub.GetTasks(0).Count -eq 0 -and $sub.GetFolders(0).Count -eq 0) {
        $root.DeleteFolder($TaskFolder, 0)
        Write-Host "Removed the empty task folder \$TaskFolder"
    }
}
catch {
    # The folder is cosmetic — leaving it behind is not a failure.
}
