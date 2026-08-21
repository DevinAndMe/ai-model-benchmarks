# Show a Windows toast on this desktop. Called by check-new-models.mjs, either
# directly or — normally — through the on-demand "…Toast" scheduled task, which
# is how a check running in session 0 reaches the interactive desktop.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File toast.ps1 -Title "..." -Message "..."
#   powershell -NoProfile -ExecutionPolicy Bypass -File toast.ps1 -PayloadFile state\pending-toast.json
#
# Toasts need an AppUserModelID that Windows recognizes, and a script has none of
# its own, so this borrows PowerShell's own registered id — the standard way to
# notify from a script without shipping an installed app. With no desktop to draw
# on it exits non-zero, which the caller logs and shrugs off.

[CmdletBinding(DefaultParameterSetName = 'Inline')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Inline')][string]$Title,
    [Parameter(Mandatory = $true, ParameterSetName = 'Inline')][string]$Message,
    [Parameter(Mandatory = $true, ParameterSetName = 'File')][string]$PayloadFile,
    [string]$AppId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
)

$ErrorActionPreference = 'Stop'

try {
    if ($PSCmdlet.ParameterSetName -eq 'File') {
        $payload = Get-Content -Raw -LiteralPath $PayloadFile | ConvertFrom-Json
        $Title = $payload.title
        $Message = $payload.message
    }

    [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]

    $xml = @"
<toast scenario="reminder">
  <visual>
    <binding template="ToastGeneric">
      <text>$([System.Security.SecurityElement]::Escape($Title))</text>
      <text>$([System.Security.SecurityElement]::Escape($Message))</text>
    </binding>
  </visual>
  <audio src="ms-winsoundevent:Notification.Default" />
</toast>
"@

    $doc = New-Object Windows.Data.Xml.Dom.XmlDocument
    $doc.LoadXml($xml)
    $toast = New-Object Windows.UI.Notifications.ToastNotification $doc
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($AppId).Show($toast)
    exit 0
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
