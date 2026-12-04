# Runtime Troubleshooting

This guide covers the current Feishu long-connection 码多多 runtime.

## Quick Smoke Check

Run the no-side-effect acceptance check first:

```powershell
python -B scripts\acceptance-smoke.py
```

It checks `/dd status` routing, OpenCode Server API health, `opencode models`, status scripts, and default/session model state files. It does not send a task to OpenCode.

In Feishu, `/dd status` should return a `码多多状态` card. If card delivery fails, the controller falls back to text.

## Feishu Does Not Respond

Check the controller:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1
python -B scripts\bridge_health.py
```

Use `-RawStatus` only when the full `status.json` payload is needed:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1 -RawStatus
```

Expected:

```text
Running = True
connected = true
heartbeat/status timestamp = fresh
```

A running PID with a stale heartbeat is degraded/unhealthy, not a healthy controller.

If not, start the task:

```powershell
Start-ScheduledTask -TaskName "MaduoduoDDController"
```

## Server API Unavailable

Check:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\status-opencode-server.ps1
```

Expected:

```text
Running = True
HealthOk = True
Url = http://127.0.0.1:4096
```

If unavailable:

```powershell
Start-ScheduledTask -TaskName "MaduoduoOpenCodeServer"
```

Server API is required for strict empty `/dd new` and native `/dd 1 compact`.

## Foreground Cmd Window Appears

Current services should run as background controller/server processes:

```text
MaduoduoDDController -> feishu_long_connection_client.py
MaduoduoOpenCodeServer -> opencode serve --port 4096 --hostname 127.0.0.1
```

If an old foreground window remains after migration, close it manually, then verify:

```powershell
python -B scripts\bridge_health.py
```

## OpenCode CLI Not Found

Run:

```powershell
opencode --version
opencode models
```

If unavailable, fix `PATH` or set `OPENCODE_COMMAND` in the runtime environment before starting the controller.

## Model Match Has Multiple Candidates

Use a more specific command:

```text
/dd 1 models getaitoken/gpt-5.5
/dd 1 models MaDuoDuo/MiniMax-M2.7-code
```

Do not expect the controller to guess among multiple candidates.

## Compact Fails

Check Server API first. If Server API is down, use:

```text
/dd 1 rollover
```

If Server API is up but compact fails, check the session has provider/model metadata in `opencode export`.

If compact returns `timed out`, distinguish the two timeout layers:

```text
OPENCODE_SERVER_TIMEOUT_SECONDS: timeout for POST /session/:id/summarize
OPENCODE_ADAPTER_TIMEOUT_SECONDS: timeout for ordinary CLI headless opencode run tasks
DD_BRIDGE_EVENT_TIMEOUT_SECONDS: whole Feishu event hard timeout
```

Current runtime contract:

```text
OPENCODE_SERVER_TIMEOUT_SECONDS=3600
OPENCODE_ADAPTER_TIMEOUT_SECONDS=3600 (minimum 3600)
DD_BRIDGE_EVENT_TIMEOUT_SECONDS=3600 (minimum 900)
```

Do not restore historical 120/300/360/540-second baselines. A shorter bounded timeout may be used for read-only health probes, but it is not the task, compact, or whole-event timeout.

## Default Session Missing

Use:

```text
/dd ls
/dd 1
```

Then re-run:

```text
/dd cur
```

## Slow Or Stale Session Listing

`/dd ls` reads the selected Desktop/Server/CLI discovery source without exporting every session. `/dd ls full` and `/dd hot`/`risk` export only recent candidates that need context or message details. Expected warm behavior may use a two-second Desktop list cache and a bounded five-second export cache; both live only in controller memory and disappear after restart.

Current behavior fetches one global Server API session list (`GET /session?limit=<DD_BRIDGE_SESSION_LIMIT，默认500>`), which covers every project directory including directories created later by the desktop app, then merges Desktop API results for known directories and sorts once by `updated_at_ms`. If expected sessions disappear, first check the `server_global_ok` flag and whether the session fell outside the global limit window; `sessionDirectories` is no longer the discovery boundary. If the global list returns `[]` while per-directory `GET /session?directory=<dir>` returns sessions, the bridge OpenCode Server is running with its working directory inside a git project (`opencode serve` resolves `/session` from that project), so non-git "global" project sessions are dropped: start the bridge server with a neutral non-git working directory (Windows default is `%USERPROFILE%`, override with `--directory` or `DD_BRIDGE_SERVER_DIRECTORY`). Do not use a local `local|default` snapshot as evidence for a Feishu `open_id + chat_id` scope.

`tail`, task execution reports, compact before/after reads, and post-mutation discovery force fresh data. If those commands return old content, restart the controller and inspect `session_list_snapshots.json`; the snapshot stores only the Feishu-scoped index-to-session-ID mapping, not transcript content.

An executing session with unsettled token accounting should show `context: calculating`, never `0%`. A real `0%` is reserved for an export with an empty `messages` array.

## Stalled Task Or Report Showing A Previous Task

Server API runs (`DD_BRIDGE_SERVER_EXECUTION=auto|server`) show `状态：stalled` when the session stays busy but no progress signal advances for `DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS` (default 3600) checked every `DD_BRIDGE_SERVER_PROGRESS_INTERVAL_SECONDS` (default 30). The progress fingerprint is the session `time.updated` plus the latest-message growth read from `GET /session/:id/message?limit=1` (part count, text length, token total, message timestamp), so a slow turn that is still producing parts or text counts as progress. The controller then calls `POST /session/:id/abort` and reports the run as `stalled` with `abort` evidence. This is an inactivity watchdog, not proof the model crashed: one long tool call that never returns and never changes the message can trigger it, so raise `DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS` if that is expected.

Run reports are scoped to the current run: assistant messages created before the task start are ignored by `_extract_run_report`, so a stalled, cancelled, or timed-out run never displays the previous task's answer. When an unfinished run produced no final text, the report explicitly says `本轮无完成输出：任务在 N 秒后被中止（状态：...）` instead of reusing older text. When the stall was caused by unfinished tool calls, the report also appends `停滞诊断：工具 <name>、<name> 已运行 M 秒未返回，任务已被中止。` and sets `run_report.stalled_tool` (tool, tools, parallel_count, status, start_ms, end_ms, duration_seconds). Detection runs on the post-abort export, so it also recognizes tool parts that OpenCode marked `error` with `Tool execution aborted` / `metadata.interrupted=true`, not only parts that are still `running`; tools that failed normally (with an `end` time) are ignored.

## Permission Approval Not Working

When a Server API task (`DD_BRIDGE_SERVER_EXECUTION=auto|server`) hits an OpenCode permission request, the controller pauses execution and sends a 码多多权限审批 card. If approval appears broken, check in order:

```text
1. config: feishu.card_actions_enabled must be true (FEISHU_CARD_ACTIONS_ENABLED)
2. Feishu console: card.action.trigger callback published + app version released
3. events.log: look for "Feishu card action received" after clicking a button
4. state: <state_dir>/dd-controller/server_permissions.json shows waiting/approved/rejected/consumed
```

Fail-closed behaviors:

- Card actions disabled or delivery fails -> the permission request is auto-rejected (task continues, tool call fails, report shows blocked).
- Sensitive path patterns (`.ssh`, `appdata`, `.env`, credentials, etc.) never show an approval card and are rejected immediately.
- Approval TTL (`DD_BRIDGE_PERMISSION_APPROVAL_TTL_SECONDS`, default 1800) expiry resolves to reject.
- `POST /permission/:requestID/reply` returning 404 means the request was already resolved elsewhere (e.g. desktop app); the controller records it and continues without faking success.

Verify the reply path with a read-only probe:

```powershell
# no-side-effect list of pending permissions (empty when idle)
python -B -c "import json,urllib.request;print(urllib.request.urlopen('http://127.0.0.1:4096/permission', timeout=5).read().decode())"
```

## Scheduled Task Exists But Process Is Offline

Use the matching status script:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1
powershell -ExecutionPolicy Bypass -File scripts\windows\status-opencode-server.ps1
```

Then restart the specific task with `Start-ScheduledTask -TaskName <name>`.
