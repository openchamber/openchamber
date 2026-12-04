param(
    [string]$Python = "python",
    [string]$Adapter = "cli",
    [bool]$AllowSend = $true,
    [int]$ContextWindow = 1000000,
    [int]$ReadyTimeoutSeconds = 0
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$StartScript = Join-Path $ScriptDir "start-dd-controller.ps1"
$StopScript = Join-Path $ScriptDir "stop-dd-controller.ps1"
$StateBase = [Environment]::GetEnvironmentVariable("DD_BRIDGE_STATE_DIR", "User")
if (-not $StateBase) { $StateBase = $env:DD_BRIDGE_STATE_DIR }
if (-not $StateBase) { $StateBase = Join-Path $env:TEMP "dd-bridge" }
$StateRoot = Join-Path $StateBase "long-connection"
$RunId = "{0}-{1}" -f (Get-Date -Format "yyyyMMddHHmmss"), $PID
$AsyncLog = Join-Path $StateRoot "dd-controller-restart-$RunId.log"
$AsyncErr = Join-Path $StateRoot "dd-controller-restart-$RunId.err.log"

New-Item -ItemType Directory -Force -Path $StateRoot | Out-Null
"--- restart $(Get-Date -Format o) ---" | Out-File -LiteralPath $AsyncLog -Append -Encoding UTF8

try {
    & $StopScript *>> $AsyncLog
    $deadline = (Get-Date).AddSeconds(15)
    do {
        $remaining = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
            $_.CommandLine -like "*feishu_long_connection_client.py*" -or $_.CommandLine -like "*dd_controller_supervisor.py*"
        })
        if ($remaining.Count -eq 0) { break }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    if ($remaining.Count -gt 0) {
        throw "dd-controller stop did not remove all controller processes within 15 seconds"
    }
    if ($AllowSend) {
        & $StartScript -Python $Python -Adapter $Adapter -AllowSend -ContextWindow $ContextWindow -ReadyTimeoutSeconds $ReadyTimeoutSeconds *>> $AsyncLog
    } else {
        & $StartScript -Python $Python -Adapter $Adapter -ContextWindow $ContextWindow -ReadyTimeoutSeconds $ReadyTimeoutSeconds *>> $AsyncLog
    }
} catch {
    $_ | Out-File -LiteralPath $AsyncErr -Append -Encoding UTF8
    throw
}

"dd-controller async restart completed: adapter=$Adapter allow_send=$AllowSend context_window=$ContextWindow"
"logs: $AsyncLog ; $AsyncErr"
"check: powershell -ExecutionPolicy Bypass -File `"$(Join-Path $ScriptDir 'status-dd-controller.ps1')`""
