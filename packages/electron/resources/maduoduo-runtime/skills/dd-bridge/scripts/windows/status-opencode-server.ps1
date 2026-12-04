param(
    [string]$TaskName = "MaduoduoOpenCodeServer",
    [int]$Port = 4096,
    [string]$Hostname = "127.0.0.1",
    [string]$StateDir = ""
)

if (-not $StateDir) {
    $StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
    if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
    if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
    $StateDir = Join-Path $StateBase "opencode-server"
} else { $StateBase = Split-Path -Parent $StateDir }
$SupervisorPidPath = Join-Path $StateDir "opencode-server-supervisor.pid"
$ChildPidPath = Join-Path $StateDir "opencode-server.pid"
$HealthUrl = "http://$Hostname`:$Port/global/health"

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
$Child = Get-MatchingProcess $ChildPidPath '(?i)(opencode|node)\.exe$' @("serve", "--port", [string]$Port, "--hostname", $Hostname)
$Health = $null
$HealthOk = $false
try { $Health = Invoke-RestMethod -Method Get -Uri $HealthUrl -TimeoutSec 5; $HealthOk = $true } catch { $Health = $_.Exception.Message }

[PSCustomObject]@{
    Service = "opencode-server"
    TaskName = $TaskName
    TaskState = (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue).State
    Running = [bool]$Child
    SupervisorRunning = [bool]$Supervisor
    SupervisorPid = if ($Supervisor) { [string]$Supervisor.ProcessId } else { "" }
    ChildRunning = [bool]$Child
    ChildPid = if ($Child) { [string]$Child.ProcessId } else { "" }
    StateDir = $StateDir
    Url = "http://$Hostname`:$Port"
    HealthUrl = $HealthUrl
    HealthOk = ($HealthOk -and [bool]$Child)
    Health = $Health
    LogPath = Join-Path $StateDir "opencode-server.log"
    ErrPath = Join-Path $StateDir "opencode-server.err.log"
    SupervisorLogPath = Join-Path $StateDir "opencode-server-supervisor.log"
} | Format-List
