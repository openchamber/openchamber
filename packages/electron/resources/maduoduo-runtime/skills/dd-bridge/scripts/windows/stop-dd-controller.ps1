param([string]$TaskName = "MaduoduoDDController")

$ErrorActionPreference = "Stop"
$StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
$StateRoot = Join-Path $StateBase "long-connection"
$SupervisorPidPath = Join-Path $StateRoot "dd-controller-supervisor.pid"
$ChildPidPath = Join-Path $StateRoot "dd-controller.pid"
$ScriptsRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$SupervisorScript = Join-Path $ScriptsRoot "dd_controller_supervisor.py"
$ChildScript = Join-Path $ScriptsRoot "feishu_long_connection_client.py"

function Get-MatchingProcess([string]$Path, [string]$ExecutablePattern, [string[]]$Markers) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $Value = (Get-Content -LiteralPath $Path -Raw).Trim()
    if (-not ($Value -as [int])) { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$Value" -ErrorAction SilentlyContinue
    if (-not $Process -or $Process.ExecutablePath -notmatch $ExecutablePattern) { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    foreach ($Marker in $Markers) { if ($Process.CommandLine -notlike "*$Marker*") { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null } }
    return $Process
}

$Supervisor = Get-MatchingProcess $SupervisorPidPath '(?i)pythonw?\.exe$' @($SupervisorScript, "--state-root", $StateBase)
$Child = Get-MatchingProcess $ChildPidPath '(?i)pythonw?\.exe$' @($ChildScript)
if ($Supervisor) {
    Stop-Process -Id $Supervisor.ProcessId -ErrorAction SilentlyContinue
    "dd-controller supervisor stop requested: supervisor_pid=$($Supervisor.ProcessId)"
} else { "dd-controller supervisor not running" }
if ($Child) {
    & taskkill.exe /PID $Child.ProcessId /T /F 2>$null | Out-Null
    "dd-controller child tree stop requested: child_pid=$($Child.ProcessId)"
} else { "dd-controller child not running" }
Remove-Item -LiteralPath $SupervisorPidPath,$ChildPidPath -Force -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
"dd-controller scheduled task stop requested: task=$TaskName"
