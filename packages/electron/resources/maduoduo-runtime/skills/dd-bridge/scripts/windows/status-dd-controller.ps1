param(
    [string]$TaskName = "MaduoduoDDController",
    [switch]$RawStatus
)

$StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
$StateRoot = Join-Path $StateBase "long-connection"
$PidPath = Join-Path $StateRoot "dd-controller.pid"
$SupervisorPidPath = Join-Path $StateRoot "dd-controller-supervisor.pid"
$StatusPath = Join-Path $StateRoot "status.json"
$LogPath = Join-Path $StateRoot "dd-controller.log"
$ErrPath = Join-Path $StateRoot "dd-controller.err.log"
$SupervisorLogPath = Join-Path $StateRoot "dd-controller-supervisor.log"

function Get-MatchingProcess([string]$Path, [string[]]$Markers) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $Value = (Get-Content -LiteralPath $Path -Raw).Trim()
    if (-not ($Value -as [int])) { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$Value" -ErrorAction SilentlyContinue
    if (-not $Process -or $Process.ExecutablePath -notmatch '(?i)pythonw?\.exe$') { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null }
    foreach ($Marker in $Markers) { if ($Process.CommandLine -notlike "*$Marker*") { Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; return $null } }
    return $Process
}
$ScriptsRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ControllerScript = Join-Path $ScriptsRoot "feishu_long_connection_client.py"
$SupervisorScript = Join-Path $ScriptsRoot "dd_controller_supervisor.py"
$Controller = Get-MatchingProcess $PidPath @($ControllerScript)
$Supervisor = Get-MatchingProcess $SupervisorPidPath @($SupervisorScript, "--state-root", $StateBase)
$PidValue = if ($Controller) { [string]$Controller.ProcessId } else { "" }
$SupervisorPidValue = if ($Supervisor) { [string]$Supervisor.ProcessId } else { "" }
$Running = [bool]$Controller
$StatusRaw = $null
if (Test-Path -LiteralPath $StatusPath) {
    try {
        $StatusRaw = Get-Content -LiteralPath $StatusPath -Raw
    } catch {
        $StatusRaw = $null
    }
}

function Get-JsonScalarValue {
    param(
        [string]$Text,
        [string]$Name
    )
    if (-not $Text) { return $null }
    $pattern = '(?m)"' + [regex]::Escape($Name) + '"\s*:\s*("(?<str>(?:\\.|[^"\\])*)"|(?<bool>true|false)|(?<num>-?\d+(?:\.\d+)?)|null)'
    $match = [regex]::Match($Text, $pattern)
    if (-not $match.Success) { return $null }
    if ($match.Groups['str'].Success) {
        return [regex]::Unescape($match.Groups['str'].Value)
    }
    if ($match.Groups['bool'].Success) {
        return [System.Convert]::ToBoolean($match.Groups['bool'].Value)
    }
    if ($match.Groups['num'].Success) {
        return [int64]$match.Groups['num'].Value
    }
    return $null
}

$UpdatedAt = Get-JsonScalarValue -Text $StatusRaw -Name "updated_at"
$HeartbeatAt = Get-JsonScalarValue -Text $StatusRaw -Name "heartbeat_at"
$StatusControllerPid = Get-JsonScalarValue -Text $StatusRaw -Name "controller_pid"
$Connected = Get-JsonScalarValue -Text $StatusRaw -Name "connected"
$HeartbeatAgeSeconds = if ($HeartbeatAt) { [int]([DateTimeOffset]::Now.ToUnixTimeSeconds() - [int64]$HeartbeatAt) } else { $null }
$HeartbeatFreshSeconds = 45
if ($env:DD_BRIDGE_HEARTBEAT_FRESH_SECONDS -as [int]) { $HeartbeatFreshSeconds = [int]$env:DD_BRIDGE_HEARTBEAT_FRESH_SECONDS }
$HeartbeatFresh = ($null -ne $HeartbeatAgeSeconds -and $HeartbeatAgeSeconds -ge 0 -and $HeartbeatAgeSeconds -le $HeartbeatFreshSeconds)
$ProcessIdentityOk = ($StatusControllerPid -and $PidValue -eq [string]$StatusControllerPid)

[PSCustomObject]@{
    Service = "dd-controller"
    TaskName = $TaskName
    TaskState = (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue).State
    Running = $Running
    SupervisorRunning = [bool]$Supervisor
    SupervisorPid = $SupervisorPidValue
    ChildRunning = $Running
    ChildPid = $PidValue
    HealthOk = ($Running -and $ProcessIdentityOk -and ($Connected -eq $true) -and $HeartbeatFresh)
    StateDir = $StateRoot
    Adapter = $env:OPENCODE_CONTROL_ADAPTER
    CliAllowSend = $env:OPENCODE_CLI_ADAPTER_ALLOW_SEND
    ContextWindow = $env:OPENCODE_CONTEXT_WINDOW
    ConfigPath = Get-JsonScalarValue -Text $StatusRaw -Name "config_path"
    StatusPath = $StatusPath
    LogPath = $LogPath
    ErrPath = $ErrPath
    SupervisorLogPath = $SupervisorLogPath
    Connected = $Connected
    HeartbeatAt = $HeartbeatAt
    HeartbeatAgeSeconds = $HeartbeatAgeSeconds
    HeartbeatFresh = $HeartbeatFresh
    HeartbeatFreshSeconds = $HeartbeatFreshSeconds
    StatusControllerPid = $StatusControllerPid
    ProcessIdentityOk = $ProcessIdentityOk
    Processing = Get-JsonScalarValue -Text $StatusRaw -Name "processing"
    StatusAgeSeconds = if ($UpdatedAt) { [int]([DateTimeOffset]::Now.ToUnixTimeSeconds() - [int64]$UpdatedAt) } else { $null }
    LastText = Get-JsonScalarValue -Text $StatusRaw -Name "last_text"
    LastError = Get-JsonScalarValue -Text $StatusRaw -Name "last_error"
    RuntimeAdapter = Get-JsonScalarValue -Text $StatusRaw -Name "adapter"
    RuntimeAllowSend = Get-JsonScalarValue -Text $StatusRaw -Name "cli_headless_send_enabled"
    RuntimeContextWindow = Get-JsonScalarValue -Text $StatusRaw -Name "context_window_tokens"
    RuntimeAdapterTimeoutSeconds = Get-JsonScalarValue -Text $StatusRaw -Name "adapter_timeout_seconds"
    RuntimeEventTimeoutSeconds = Get-JsonScalarValue -Text $StatusRaw -Name "event_timeout_seconds"
    RuntimeServerTimeoutSeconds = Get-JsonScalarValue -Text $StatusRaw -Name "server_timeout_seconds"
} | Format-List

if ($RawStatus -and (Test-Path -LiteralPath $StatusPath)) {
    "status.json:"
    Get-Content -LiteralPath $StatusPath -Raw
}
