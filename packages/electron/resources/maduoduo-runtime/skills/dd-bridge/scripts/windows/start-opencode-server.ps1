param(
    [string]$Command = "opencode",
    [int]$Port = 4096,
    [string]$Hostname = "127.0.0.1",
    [string]$StateDir = "",
    [switch]$Foreground,
    [string]$TaskName = "MaduoduoOpenCodeServer",
    [string]$Directory = "",
    [switch]$Direct
)

$ErrorActionPreference = "Stop"

if (-not $StateDir) {
    $StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
    if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
    if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
    $StateDir = Join-Path $StateBase "opencode-server"
} else {
    $StateBase = Split-Path -Parent $StateDir
}
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
if (-not $Directory) {
    $Directory = [Environment]::GetEnvironmentVariable("DD_BRIDGE_SERVER_DIRECTORY", "User")
    if (-not $Directory) { $Directory = $env:DD_BRIDGE_SERVER_DIRECTORY }
    if (-not $Directory) { $Directory = $env:USERPROFILE }
}
$PidPath = Join-Path $StateDir "opencode-server.pid"
$SupervisorPidPath = Join-Path $StateDir "opencode-server-supervisor.pid"
$OutPath = Join-Path $StateDir "opencode-server.log"
$ErrPath = Join-Path $StateDir "opencode-server.err.log"
$RotateScript = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "rotate-bridge-logs.ps1"

if (Test-Path -LiteralPath $RotateScript) {
    & $RotateScript -Paths @($OutPath, $ErrPath) | Out-Null
}

if (Test-Path -LiteralPath $SupervisorPidPath) {
    $existingPid = (Get-Content -LiteralPath $SupervisorPidPath -Raw).Trim()
    $existingProcess = if ($existingPid -as [int]) { Get-CimInstance Win32_Process -Filter "ProcessId=$existingPid" -ErrorAction SilentlyContinue } else { $null }
    if ($existingProcess -and $existingProcess.ExecutablePath -match '(?i)pythonw?\.exe$' -and $existingProcess.CommandLine -match 'opencode_server_supervisor\.py' -and $existingProcess.CommandLine -like "*--state-root*$StateBase*") {
        "opencode server supervisor already running: supervisor_pid=$existingPid url=http://$Hostname`:$Port log=$OutPath err=$ErrPath"
        exit 0
    }
    Remove-Item -LiteralPath $SupervisorPidPath -Force -ErrorAction SilentlyContinue
}

if (-not $Direct.IsPresent -and -not $Foreground.IsPresent) {
    $Task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($Task) {
        Start-ScheduledTask -TaskName $TaskName
        "opencode server scheduled task start requested: task=$TaskName url=http://$Hostname`:$Port"
        "opencode server startup delegated to scheduled task; use status-opencode-server.ps1 to verify readiness"
        exit 0
    }
    "opencode server scheduled task not found; falling back to direct start"
}

$ScriptsRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$SupervisorScript = Join-Path $ScriptsRoot "opencode_server_supervisor.py"
$Python = (Get-Command python -ErrorAction Stop).Source
$args = @("-B", $SupervisorScript, "--command", $Command, "--port", [string]$Port, "--hostname", $Hostname, "--directory", $Directory, "--state-root", $StateBase)
$process = Start-Process -FilePath $Python -ArgumentList $args -WindowStyle Hidden -PassThru

"opencode server supervisor started: supervisor_pid=$($process.Id) url=http://$Hostname`:$Port command=$Command log=$OutPath err=$ErrPath"

if ($Foreground) {
    "opencode server foreground mode: waiting until server exits"
    Wait-Process -Id $process.Id
    $exitCode = 0
    try {
        $process.Refresh()
        $exitCode = [int]$process.ExitCode
    } catch {
        $exitCode = 1
    }
    Remove-Item -LiteralPath $PidPath -Force -ErrorAction SilentlyContinue
    "opencode server exited: pid=$($process.Id) exit_code=$exitCode"
    exit $exitCode
}
