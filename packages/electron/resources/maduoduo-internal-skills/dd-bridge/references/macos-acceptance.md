# macOS Acceptance Checklist

Use this checklist on a real Mac after installing the LaunchAgents.

## Local Checks

Before installing LaunchAgents, confirm the controller config file exists or `DD_BRIDGE_CONFIG` points to it:

```bash
test -f "${DD_BRIDGE_CONFIG:-$HOME/.config/opencode/dd-bridge/config.json}"
chmod 600 "${DD_BRIDGE_CONFIG:-$HOME/.config/opencode/dd-bridge/config.json}"
```

Expected: the config contains real Feishu values or launchd-provided environment variables, not unresolved `env:FEISHU_*` placeholders.

Run:

```bash
python3 --version
opencode --version
opencode models
python3 -B scripts/acceptance-smoke.py
python3 -B scripts/bridge_health.py
scripts/macos/status-dd-controller.sh
scripts/macos/status-opencode-server.sh
```

Expected:

```text
Python 3.12.x
opencode available
acceptance-smoke.py ok=true
bridge_health.py ok=true
DD controller Running=True HealthOk=True
OpenCode Server Running=True HealthOk=True
```

## LaunchAgent Checks

Run:

```bash
launchctl print gui/$(id -u)/com.maduoduo.dd-controller
launchctl print gui/$(id -u)/com.maduoduo.opencode-server
```

Expected: both labels are loaded and restartable by launchd.

## Feishu Checks

From the target Feishu chat, send:

```text
/dd status
/dd ls
/dd new mac迁移验收：只回复 OK
/dd 1 compact
/dd 1 models
/dd 1 <短任务>
```

Expected:

```text
/dd status shows controller and Server API online.
/dd ls returns recent sessions.
/dd new <任务> creates a fresh app-visible session and immediately executes the task.
/dd 1 compact uses Server API native summarize or returns a clear actionable error.
/dd 1 <短任务> returns a 码多多执行报告 card or text report.
```

## Path Authorization Checks

Test these cases only if path authorization is enabled:

```text
Read a file under ~/Maduoduo-workspace.
Read a file under ~/Downloads.
Try ~/.ssh/config and confirm it is blocked or requires strict authorization.
Try ~/Library/Keychains and confirm it is blocked.
```

## Result Log

Fill this section after the real Mac run.

```text
Date:
Mac model:
macOS version:
Python version:
OpenCode version:
acceptance-smoke.py ok:
bridge_health.py ok:
DD controller Running/HealthOk:
OpenCode Server Running/HealthOk:
Feishu /dd status:
Feishu /dd ls:
Feishu /dd new mac迁移验收：只回复 OK:
Feishu /dd 1 compact:
Notes:
```
