# macOS Notes

This skill supports a local always-online controller using macOS launchd. Dated maintenance evidence covers helper integration, plist parsing, and cross-platform smoke checks; live LaunchAgent validation on the target Mac remains required.

## Baseline

- macOS 13+ recommended.
- zsh or sh.
- Python 3.12 available as `python3`.
- OpenCode CLI available as `opencode`.
- Feishu app bot with long connection enabled.
- Private dd config at `~/.config/opencode/dd-bridge/config.json`.
- State directory at `~/Library/Application Support/dd-bridge`.
- Log directory at `~/Library/Logs/dd-bridge`.

## Active Runtime

The macOS route is:

```text
Feishu long connection
-> scripts/feishu_long_connection_client.py
-> scripts/dd_command_router.py
-> scripts/opencode_control_adapter.py
-> opencode run --session <session_id>
-> opencode export <session_id>
```

Current command-plane additions apply on macOS too:

- Accepted Feishu events should receive a native `OK` reaction acknowledgement when `message_id` is available; override with `DD_BRIDGE_RECEIVED_REACTION_EMOJI`.
- Slow quick controls use one delayed text acknowledgement after `DD_BRIDGE_PROGRESS_INITIAL_SECONDS` when still running; long tasks use periodic progress every `DD_BRIDGE_PROGRESS_INTERVAL_SECONDS`.
- `/dd file <path>` sends an allowed local file to Feishu when `im:resource` permission is granted and the file path passes allowlist checks.

OpenCode Server API is started by launchd:

```text
opencode serve --port 4096 --hostname 127.0.0.1
-> strictly empty /dd new
-> create-and-run /dd new <任务>
-> native /dd 1 compact
```

`/dd new <任务>` creates a fresh MaDuoDuo/OpenChamber-visible session, sets it as the Feishu default session, and immediately executes `<任务>` through `opencode run --session`. Bare `/dd new` still creates an empty session only.

## State And Logs

Recommended state directory:

```text
~/Library/Application Support/dd-bridge
```

Recommended log directory:

```text
~/Library/Logs/dd-bridge
```

Set `DD_BRIDGE_STATE_DIR` explicitly when installing LaunchAgents if a different location is required.
Set `DD_BRIDGE_LOG_DIR` explicitly when installing LaunchAgents if a different log location is required.
Set `OPENCODE_WORKING_DIR` before installing the OpenCode Server LaunchAgent when new empty sessions should default to a specific workspace directory.

Recommended runtime environment in the controller LaunchAgent:

```text
DD_BRIDGE_CONFIG=$HOME/.config/opencode/dd-bridge/config.json
DD_BRIDGE_STATE_DIR=$HOME/Library/Application Support/dd-bridge
DD_BRIDGE_LOG_DIR=$HOME/Library/Logs/dd-bridge
OPENCODE_CONTROL_ADAPTER=cli
OPENCODE_CLI_ADAPTER_ALLOW_SEND=true
OPENCODE_CONTEXT_WINDOW=256000
OPENCODE_CONTEXT_LIMIT_TOKENS=256000
OPENCODE_SERVER_URL=http://127.0.0.1:4096
OPENCODE_ADAPTER_TIMEOUT_SECONDS=3600
OPENCODE_SERVER_TIMEOUT_SECONDS=3600
DD_BRIDGE_EVENT_TIMEOUT_SECONDS=3600
DD_BRIDGE_NEW_SESSION_DIRECTORY=
OPENCODE_WORKING_DIR=
OPENCODE_DB_PATH=
OPENCHAMBER_DATA_DIR=
```

## LaunchAgents

Recommended configuration path for launchd:

```text
~/.config/opencode/dd-bridge/config.json
```

LaunchAgents do not inherit the interactive shell environment reliably. Prefer setting Feishu credentials and allowlists in `DD_BRIDGE_CONFIG` before installing the controller. The installer writes `DD_BRIDGE_CONFIG` into the controller plist, defaulting to the path above when the variable is not already set.

On macOS, do not leave Feishu secrets in the config as `env:FEISHU_APP_ID` or `env:FEISHU_APP_SECRET` unless those environment variables are also written into the LaunchAgent. Prefer literal values in the private config file and restrict permissions:

```bash
chmod 600 "${DD_BRIDGE_CONFIG:-$HOME/.config/opencode/dd-bridge/config.json}"
```

Install:

```bash
scripts/macos/install-dd-controller-launchagent.sh
scripts/macos/install-opencode-server-launchagent.sh
```

Expected labels:

```text
com.maduoduo.dd-controller
com.maduoduo.opencode-server
```

Status checks:

```bash
scripts/macos/status-dd-controller.sh
scripts/macos/status-opencode-server.sh
```

Start or restart:

```bash
scripts/macos/start-dd-controller.sh
scripts/macos/start-opencode-server.sh
scripts/macos/restart-dd-controller-async.sh
```

Stop:

```bash
scripts/macos/stop-dd-controller.sh
scripts/macos/stop-opencode-server.sh
```

The stop helpers unload the matching LaunchAgent without deleting the plist, so KeepAlive will not immediately restart the service. Use the start helpers to bootstrap and kickstart the existing plist again.

Uninstall:

```bash
scripts/macos/uninstall-dd-controller-launchagent.sh
scripts/macos/uninstall-opencode-server-launchagent.sh
```

Log rotation helper:

```bash
scripts/macos/rotate-bridge-logs.sh "$HOME/Library/Logs/dd-bridge/dd-controller.log" "$HOME/Library/Logs/dd-bridge/dd-controller.err.log"
```

## Important macOS Notes

- launchd does not inherit the interactive shell environment. Use absolute paths or explicit `EnvironmentVariables` in the generated plist.
- Homebrew may install `opencode` under `/opt/homebrew/bin` on Apple Silicon or `/usr/local/bin` on Intel Macs.
- The controller must have filesystem permissions for any paths it needs to read. macOS privacy controls may require granting Terminal or Python access to Desktop, Documents, Downloads, or removable volumes.
- Service health is `Running=True` and `HealthOk=True`. A loaded LaunchAgent alone is not sufficient.
- When Feishu credentials change, write them to the private config or generated LaunchAgent environment, then restart the controller with `scripts/macos/start-dd-controller.sh`.
- Do not use Windows PowerShell scripts on macOS. Keep `*.ps1` files only for Windows migration and legacy deployments.

## Diagnostics

Run:

```bash
python3 -B scripts/acceptance-smoke.py
python3 -B scripts/bridge_health.py
scripts/macos/status-dd-controller.sh
scripts/macos/status-opencode-server.sh
launchctl print gui/$(id -u)/com.maduoduo.dd-controller
launchctl print gui/$(id -u)/com.maduoduo.opencode-server
```

Do not expose secrets in diagnostics. Redact App Secret, verification tokens, encrypt keys, tenant access tokens, OpenCode Server passwords, and long-connection tickets.

Functional acceptance after setup or migration:

```text
# From Feishu:
/dd new mac验收：只回复 OK
```

Expected result: Feishu receives a 码多多执行报告, the new session appears in the MaDuoDuo/OpenChamber app when available, and that session has at least one user message plus one assistant reply.

Rollover acceptance:

```text
# From Feishu:
/dd new 请记住 rollover 验证标记 ROLLOVER_CHECK_MAC，只回复“源会话已记录 ROLLOVER_CHECK_MAC”
/dd 1 rollover rollover-smoke-mac
/dd cur
/dd ls
```

Expected result: rollover uses the `/dd` command router and LaunchAgent runtime config; `handoff_attempt.ok=true`, `seed_attempt.ok=true`, and the new session is the scoped default. The new session should use the old/template workspace or configured app-visible workspace, not `/`, and `opencode export <new_session_id>` or the OpenCode DB should contain `ROLLOVER_CHECK_MAC`. Do not validate normal macOS rollover with a naked `OpenCodeCliAdapter()` unless the script passes `allow_send=True` or reproduces the controller runtime config; otherwise `CLI send is disabled` is a test setup problem, not a production rollover failure.
