param(
    [string]$TaskName = "MaduoduoOpenCodeServer",
    [int]$Port = 4096,
    [string]$StateDir = ""
)

$ErrorActionPreference = "Stop"
if (-not $StateDir) {
    $StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
    if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
    if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
    $StateDir = Join-Path $StateBase "opencode-server"
} else { $StateBase = Split-Path -Parent $StateDir }
$SupervisorPidPath = Join-Path $StateDir "opencode-server-supervisor.pid"
$ChildPidPath = Join-Path $StateDir "opencode-server.pid"

function Get-MatchingProcess([string]$Path, [string]$ExecutablePattern, [string[]]$Markers) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $Value = (Get-Content -LiteralPath $Path -Raw).Trim()
    if (-not ($Value -as [int])) { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$Value" -ErrorAction SilentlyContinue
    if (-not $Process -or $Process.ExecutablePath -notmatch $ExecutablePattern) { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    foreach ($Marker in $Markers) { if ($Process.CommandLine -notlike "*$Marker*") { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null } }
    return $Process
}

$Supervisor = Get-MatchingProcess $SupervisorPidPath '(?i)pythonw?\.exe$' @("opencode_server_supervisor.py", "--state-root", $StateBase)
$Child = Get-MatchingProcess $ChildPidPath '(?i)(opencode|node)\.exe$' @("serve", "--port", [string]$Port)
if ($Supervisor) {
    Stop-Process -Id $Supervisor.ProcessId -ErrorAction SilentlyContinue
    "opencode server supervisor stop requested: supervisor_pid=$($Supervisor.ProcessId)"
} else { "opencode server supervisor not running" }
if ($Child) {
    & taskkill.exe /PID $Child.ProcessId /T /F 2>$null | Out-Null
    "opencode server child tree stop requested: child_pid=$($Child.ProcessId)"
} else { "opencode server child not running" }
Remove-Item -LiteralPath $SupervisorPidPath,$ChildPidPath -Force -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
"opencode server scheduled task stop requested: task=$TaskName"
