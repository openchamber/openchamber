param(
    [string]$TaskName = "MaduoduoDDController",
    [string]$Python = "python",
    [string]$Pythonw = "pythonw",
    [string]$Adapter = "",
    [switch]$AllowSend,
    [int]$ContextWindow = 1000000,
    [string]$ConfigPath = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsRoot = Split-Path -Parent $ScriptDir
$ControllerScript = Join-Path $ScriptsRoot "feishu_long_connection_client.py"
$SupervisorScript = Join-Path $ScriptsRoot "dd_controller_supervisor.py"
$StateRoot = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateRoot) { $StateRoot = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateRoot) { $StateRoot = Join-Path $env:TEMP "dd-bridge" }
$StateDir = Join-Path $StateRoot "long-connection"
if (-not $ConfigPath) {
    $ConfigPath = Join-Path $env:USERPROFILE ".config\opencode\dd-bridge\config.json"
}

if (-not $Adapter) {
    $Adapter = [Environment]::GetEnvironmentVariable("OPENCODE_CONTROL_ADAPTER", "User")
    if (-not $Adapter) {
        $Adapter = $env:OPENCODE_CONTROL_ADAPTER
    }
    if (-not $Adapter) {
        $Adapter = "cli"
    }
}

$AllowSendValue = ""
if ($AllowSend.IsPresent) {
    $AllowSendValue = "true"
} else {
    $AllowSendValue = [Environment]::GetEnvironmentVariable("OPENCODE_CLI_ADAPTER_ALLOW_SEND", "User")
    if (-not $AllowSendValue) {
        $AllowSendValue = $env:OPENCODE_CLI_ADAPTER_ALLOW_SEND
    }
    if (-not $AllowSendValue) {
        $AllowSendValue = "true"
    }
}
$AllowSendEnabled = $AllowSendValue.Trim().ToLowerInvariant() -in @("1", "true", "yes", "on")

if (-not (Test-Path -LiteralPath $ControllerScript)) {
    throw "Missing controller script: $ControllerScript"
}
if (-not (Test-Path -LiteralPath $SupervisorScript)) {
    throw "Missing supervisor script: $SupervisorScript"
}
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

$resolvedPython = Get-Command $Python -ErrorAction SilentlyContinue
if ($resolvedPython -and $resolvedPython.Source) {
    $Python = $resolvedPython.Source
}
$resolvedPythonw = Get-Command $Pythonw -ErrorAction SilentlyContinue
if ($resolvedPythonw -and $resolvedPythonw.Source) {
    $Pythonw = $resolvedPythonw.Source
}

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

$allowValue = if ($AllowSendEnabled) { "true" } else { "false" }
$arguments = "`"$SupervisorScript`" --python `"$Python`" --script `"$ControllerScript`" --adapter `"$Adapter`" --allow-send `"$allowValue`" --context-window $ContextWindow --state-root `"$StateRoot`" --config `"$ConfigPath`""

foreach ($Name in @("DD_BRIDGE_NEW_SESSION_DIRECTORY", "OPENCODE_WORKING_DIR", "OPENCODE_DB_PATH", "OPENCHAMBER_DATA_DIR")) {
    $UserValue = [Environment]::GetEnvironmentVariable($Name, "User")
    if ($null -ne $UserValue -and $UserValue -ne "") {
        Set-Item -LiteralPath "Env:\$Name" -Value $UserValue
    }
}

$action = New-ScheduledTaskAction -Execute $Pythonw -Argument $arguments -WorkingDirectory $ScriptsRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $settings -Principal $principal
Register-ScheduledTask -TaskName $TaskName -InputObject $task | Out-Null

"dd-controller scheduled task installed: name=$TaskName adapter=$Adapter allow_send=$AllowSendEnabled context_window=$ContextWindow config=$ConfigPath supervisor=$SupervisorScript"
"start manually: Start-ScheduledTask -TaskName `"$TaskName`""
"verify: python -B scripts/dd_onboarding.py status; python -B scripts/dd_onboarding.py check-services"
