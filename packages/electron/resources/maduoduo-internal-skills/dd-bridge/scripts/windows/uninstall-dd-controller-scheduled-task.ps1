param(
    [string]$TaskName = "MaduoduoDDController"
)

$ErrorActionPreference = "Stop"

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($task) {
    $StopTask = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "Stop-ScheduledTask -TaskName '$TaskName' -ErrorAction SilentlyContinue") -WindowStyle Hidden -PassThru
    if (-not $StopTask.WaitForExit(3000)) {
        Stop-Process -Id $StopTask.Id -Force -ErrorAction SilentlyContinue
        "dd-controller scheduled task stop timed out after 3s: task=$TaskName"
    }
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    "dd-controller scheduled task removed: name=$TaskName"
} else {
    "dd-controller scheduled task not found: name=$TaskName"
}
