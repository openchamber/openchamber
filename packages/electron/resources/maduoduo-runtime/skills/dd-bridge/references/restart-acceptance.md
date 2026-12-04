# Restart Acceptance Checklist

Use this checklist after a real Windows restart. Do not mark an item as passed unless it was verified after reboot.

## Local Checks

Run:

```powershell
python -B scripts\acceptance-smoke.py
python -B scripts\bridge_health.py
python -B scripts\dd_onboarding.py status
python -B scripts\dd_onboarding.py env validate
python -B scripts\dd_onboarding.py check-services
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1
powershell -ExecutionPolicy Bypass -File scripts\windows\status-opencode-server.ps1
```

Expected:

```text
acceptance-smoke.py ok=true
bridge_health.py ok=true
dd_onboarding.py status state=connected
dd_onboarding.py env validate ok=true
dd_onboarding.py check-services ok=true
MaduoduoDDController Running=True HealthOk=True
MaduoduoDDController ConfigPath is populated and points to the dd onboarding config path
MaduoduoOpenCodeServer Running=True HealthOk=True
Controller heartbeat/status timestamp is fresh
Exactly one `dd_controller_supervisor.py` process and one `feishu_long_connection_client.py` child are running
Exactly one fixed-port Server supervisor and one `opencode serve --port 4096` child are running
No pre-restart controller child remains as an orphan long connection
```

## Feishu Checks

From mobile Feishu or another Feishu client, send:

```text
/dd status
/dd ls
/dd new 重启验收：只回复 OK
/dd 1 compact
把当前的屏幕截图发给我
```

Expected:

```text
/dd status shows Controller / Server API online.
/dd ls returns recent sessions.
/dd new <任务> creates a fresh session through Server API and immediately executes the task through CLI headless.
/dd 1 compact uses Server API native summarize or returns a clear actionable error.
The screenshot request returns both the execution report and a native Feishu image message; a local path alone is a failure.
```

## Result Log

Record fresh post-reboot evidence outside this reusable checklist or append an empty copy of these fields to the task report: date, OpenCode version, local checks, service health, heartbeat freshness, Feishu commands, and notes.
