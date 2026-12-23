param(
    [string]$StateDirectory = (Join-Path $env:LOCALAPPDATA 'DJ-Arwenn-Gallery')
)

$monitor = Join-Path $PSScriptRoot 'cloudinary-gallery.py'
$state = Join-Path $StateDirectory 'cloudinary-usage.json'
$raw = & py -3 $monitor --state $state
$monitorExit = $LASTEXITCODE
if ($monitorExit -notin 0, 2) {
    Write-Error 'Cloudinary Free usage check failed. Verify the app configuration.'
    exit 1
}
$result = $raw | ConvertFrom-Json
if ($result.alerts.Count -gt 0) {
    $thresholds = $result.alerts -join ' %, '
    $current = [math]::Round($result.percent, 1)
    $message = "Cloudinary Free: $current %. Preseženi pragovi: $thresholds %."
    if ($result.pause_uploads) { $message += ' Začasno ustavi nova nalaganja.' }
    $shell = New-Object -ComObject WScript.Shell
    [void]$shell.Popup($message, 45, 'DJ Arwenn – galerija', 48)
}
exit 0
