param(
    [string]$Python = "python",
    [string]$Adapter = "",
    [switch]$AllowSend,
    [int]$ContextWindow = 1000000,
    [string]$ConfigPath = "",
    [int]$ReadyTimeoutSeconds = 0,
    [string]$TaskName = "MaduoduoDDController",
    [switch]$Direct
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsRoot = Split-Path -Parent $ScriptDir
$ScriptPath = Join-Path $ScriptsRoot "feishu_long_connection_client.py"
$SupervisorScript = Join-Path $ScriptsRoot "dd_controller_supervisor.py"
$StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
$StateRoot = Join-Path $StateBase "long-connection"
$LogPath = Join-Path $StateRoot "dd-controller.log"
$ErrPath = Join-Path $StateRoot "dd-controller.err.log"
$PidPath = Join-Path $StateRoot "dd-controller.pid"
$SupervisorPidPath = Join-Path $StateRoot "dd-controller-supervisor.pid"
$StatusPath = Join-Path $StateRoot "status.json"
$RotateScript = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "rotate-bridge-logs.ps1"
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
        $AllowSendValue = "false"
    }
}
$AllowSendEnabled = $AllowSendValue.Trim().ToLowerInvariant() -in @("1", "true", "yes", "on")

$FeishuEnvNames = @(
    "FEISHU_APP_ID",
    "FEISHU_APP_SECRET",
    "FEISHU_VERIFICATION_TOKEN",
    "FEISHU_ENCRYPT_KEY",
    "FEISHU_EVENT_ENCRYPTION_ENABLED",
    "FEISHU_VERIFY_SIGNATURE",
    "FEISHU_ALLOWED_OPEN_IDS",
    "FEISHU_ALLOWED_CHAT_IDS",
    "FEISHU_CARD_ACTIONS_ENABLED"
)
foreach ($Name in $FeishuEnvNames) {
    $UserValue = [Environment]::GetEnvironmentVariable($Name, "User")
    if ($null -ne $UserValue -and $UserValue -ne "") {
        Set-Item -LiteralPath "Env:\$Name" -Value $UserValue
    } else {
        Remove-Item -LiteralPath "Env:\$Name" -ErrorAction SilentlyContinue
    }
}

New-Item -ItemType Directory -Force -Path $StateRoot | Out-Null
if (Test-Path -LiteralPath $RotateScript) {
    try {
        & $RotateScript -Paths @($LogPath, $ErrPath, (Join-Path $StateRoot "events.log"), (Join-Path $StateRoot "dd-controller-restart-async.log"), (Join-Path $StateRoot "dd-controller-restart-async.err.log")) | Out-Null
    } catch {
        "dd-controller log rotation skipped: $($_.Exception.Message)"
    }
}

if (Test-Path -LiteralPath $SupervisorPidPath) {
    $ExistingPid = (Get-Content -LiteralPath $SupervisorPidPath -Raw).Trim()
    $ExistingProcess = if ($ExistingPid -as [int]) { Get-CimInstance Win32_Process -Filter "ProcessId=$ExistingPid" -ErrorAction SilentlyContinue } else { $null }
    if ($ExistingProcess -and $ExistingProcess.ExecutablePath -match '(?i)pythonw?\.exe$' -and $ExistingProcess.CommandLine -like "*$SupervisorScript*" -and $ExistingProcess.CommandLine -like "*--state-root*$StateBase*") {
        "dd-controller supervisor already running: supervisor_pid=$ExistingPid"
        exit 0
    }
    Remove-Item -LiteralPath $SupervisorPidPath -Force -ErrorAction SilentlyContinue
}

if (-not $Direct.IsPresent) {
    $Task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($Task) {
        Start-ScheduledTask -TaskName $TaskName
        "dd-controller scheduled task start requested: task=$TaskName adapter=$Adapter allow_send=$AllowSendEnabled context_window=$ContextWindow config=$ConfigPath"
        "dd-controller startup delegated to scheduled task; use status-dd-controller.ps1 to verify readiness"
        exit 0
    }
    "dd-controller scheduled task not found; falling back to direct start"
}

$env:OPENCODE_CONTROL_ADAPTER = $Adapter
$env:OPENCODE_CONTEXT_WINDOW = [string]$ContextWindow
$env:DD_BRIDGE_CONFIG = $ConfigPath
$env:DD_BRIDGE_STATE_DIR = $StateBase
foreach ($Name in @("DD_BRIDGE_NEW_SESSION_DIRECTORY", "OPENCODE_WORKING_DIR", "OPENCODE_DB_PATH", "OPENCHAMBER_DATA_DIR")) {
    $UserValue = [Environment]::GetEnvironmentVariable($Name, "User")
    if ($null -ne $UserValue -and $UserValue -ne "") {
        Set-Item -LiteralPath "Env:\$Name" -Value $UserValue
    }
}
if ($AllowSendEnabled) {
    $env:OPENCODE_CLI_ADAPTER_ALLOW_SEND = "true"
} else {
    $env:OPENCODE_CLI_ADAPTER_ALLOW_SEND = "false"
}
$FeishuDirectHosts = "open.feishu.cn,.feishu.cn,open.larksuite.com,.larksuite.com"
foreach ($Name in @("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy")) {
    Remove-Item -LiteralPath "Env:\$Name" -ErrorAction SilentlyContinue
}
$ExistingNoProxy = @($env:NO_PROXY, $env:no_proxy) -join ","
$NoProxyParts = @($ExistingNoProxy.Split(",") + $FeishuDirectHosts.Split(",")) | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique
$env:NO_PROXY = $NoProxyParts -join ","
$env:no_proxy = $env:NO_PROXY
$allowValue = if ($AllowSendEnabled) { "true" } else { "false" }
$Args = @("-B", $SupervisorScript, "--python", $Python, "--script", $ScriptPath, "--adapter", $Adapter, "--allow-send", $allowValue, "--context-window", [string]$ContextWindow, "--state-root", $StateBase, "--config", $ConfigPath)
$Process = Start-Process -FilePath $Python -ArgumentList $Args -WindowStyle Hidden -PassThru

"dd-controller supervisor started: supervisor_pid=$($Process.Id) adapter=$Adapter allow_send=$AllowSendEnabled context_window=$ContextWindow config=$ConfigPath log=$LogPath err=$ErrPath"

if ($ReadyTimeoutSeconds -le 0) {
    "dd-controller launched without readiness wait: pid=$($Process.Id) status=$StatusPath"
    exit 0
}

$deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
$ready = $false
$lastStatus = $null
$expectedAllowSend = [bool]$AllowSendEnabled

while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    if (-not (Get-Process -Id $Process.Id -ErrorAction SilentlyContinue)) {
        break
    }
    if (-not (Test-Path -LiteralPath $StatusPath)) {
        continue
    }
    try {
        $lastStatus = Get-Content -LiteralPath $StatusPath -Raw | ConvertFrom-Json
    } catch {
        continue
    }
    $runtime = $lastStatus.runtime_config
    if ($lastStatus.connected -eq $true -and
        $runtime.adapter -eq $Adapter -and
        $runtime.cli_headless_send_enabled -eq $expectedAllowSend -and
        [int]$runtime.context_window_tokens -eq $ContextWindow) {
        $ready = $true
        break
    }
}

if ($ready) {
    "dd-controller ready: pid=$($Process.Id) connected=true adapter=$Adapter allow_send=$expectedAllowSend context_window=$ContextWindow status=$StatusPath"
    exit 0
}

$stillRunning = [bool](Get-Process -Id $Process.Id -ErrorAction SilentlyContinue)
$lastError = ""
if ($lastStatus -and $lastStatus.last_error) {
    $lastError = $lastStatus.last_error
}
"dd-controller readiness timeout: pid=$($Process.Id) running=$stillRunning connected=$($lastStatus.connected) status=$StatusPath config=$ConfigPath log=$LogPath err=$ErrPath last_error=$lastError hint=python -B scripts/dd_onboarding.py menu"
exit 1
