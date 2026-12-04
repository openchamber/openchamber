param(
    [string]$TaskName = "MaduoduoOpenCodeServer",
    [string]$Command = "opencode",
    [string]$Pythonw = "pythonw",
    [int]$Port = 4096,
    [string]$Hostname = "127.0.0.1",
    [string]$Directory = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsRoot = Split-Path -Parent $ScriptDir
$SupervisorScript = Join-Path $ScriptsRoot "opencode_server_supervisor.py"
$StateRoot = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateRoot) { $StateRoot = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateRoot) { $StateRoot = Join-Path $env:TEMP "dd-bridge" }
$StateDir = Join-Path $StateRoot "opencode-server"
$LogPath = Join-Path $StateDir "opencode-server.log"
$ErrPath = Join-Path $StateDir "opencode-server.err.log"

if (-not (Test-Path -LiteralPath $SupervisorScript)) {
    throw "Missing supervisor script: $SupervisorScript"
}

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

$resolved = Get-Command $Command -ErrorAction SilentlyContinue
if ($resolved -and $resolved.Source) {
    $Command = $resolved.Source
}
$resolvedPythonw = Get-Command $Pythonw -ErrorAction SilentlyContinue
if ($resolvedPythonw -and $resolvedPythonw.Source) {
    $Pythonw = $resolvedPythonw.Source
}

if (-not $Directory) {
    $Directory = [Environment]::GetEnvironmentVariable("DD_BRIDGE_SERVER_DIRECTORY", "User")
    if (-not $Directory) { $Directory = $env:DD_BRIDGE_SERVER_DIRECTORY }
    if (-not $Directory) { $Directory = $env:USERPROFILE }
}

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    $StopTask = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "Stop-ScheduledTask -TaskName '$TaskName' -ErrorAction SilentlyContinue") -WindowStyle Hidden -PassThru
    if (-not $StopTask.WaitForExit(3000)) {
        Stop-Process -Id $StopTask.Id -Force -ErrorAction SilentlyContinue
        "opencode server scheduled task stop timed out after 3s: task=$TaskName"
    }
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

$arguments = "`"$SupervisorScript`" --command `"$Command`" --port $Port --hostname `"$Hostname`" --directory `"$Directory`" --state-root `"$StateRoot`""

$action = New-ScheduledTaskAction -Execute $Pythonw -Argument $arguments -WorkingDirectory $ScriptsRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $settings -Principal $principal
Register-ScheduledTask -TaskName $TaskName -InputObject $task | Out-Null

"opencode server scheduled task installed: name=$TaskName url=http://$Hostname`:$Port restart_count=10 restart_interval=1m log=$LogPath err=$ErrPath"
"start manually: Start-ScheduledTask -TaskName `"$TaskName`""
