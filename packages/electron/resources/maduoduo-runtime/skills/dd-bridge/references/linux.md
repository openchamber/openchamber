# Linux Notes

This skill provides a supported/experimental Linux always-online controller using systemd services. Keep this status until a fresh live systemd validation is recorded.

## Baseline

- Linux with systemd.
- Python 3.12 available as `python3`, or a private venv such as `/data/dd-bridge/.venv/bin/python`.
- OpenCode CLI available as `opencode` or `/root/.local/bin/opencode`.
- Feishu app bot with long connection enabled.
- Private dd config at `/data/dd-bridge/config/config.json` for `/data`-scoped deployments, or `/etc/dd-bridge/config.json` for classic system deployments.
- State directory at `/data/dd-bridge/state` for `/data`-scoped deployments, or `/var/lib/dd-bridge` for classic system deployments.
- Log directory at `/data/dd-bridge/logs` for `/data`-scoped deployments, or `/var/log/dd-bridge` for classic system deployments.

## Active Runtime

```text
Feishu long connection
-> scripts/feishu_long_connection_client.py
-> scripts/dd_command_router.py
-> scripts/opencode_control_adapter.py
-> opencode run --session <session_id>
-> opencode export <session_id>
```

Current command-plane additions apply on Linux too:

- Accepted Feishu events should receive a native `OK` reaction acknowledgement when `message_id` is available; override with `DD_BRIDGE_RECEIVED_REACTION_EMOJI`.
- Slow quick controls use one delayed text acknowledgement after `DD_BRIDGE_PROGRESS_INITIAL_SECONDS` when still running; long tasks use periodic progress every `DD_BRIDGE_PROGRESS_INTERVAL_SECONDS`.
- `/dd file <path>` sends an allowed local file to Feishu when `im:resource` permission is granted and the file path passes allowlist checks.

OpenCode Server API is started by systemd:

```text
opencode serve --port 4096 --hostname 127.0.0.1
-> strictly empty /dd new
-> create-and-run /dd new <任务>
-> native /dd 1 compact
```

`/dd new <任务>` applies on Linux too. It creates a fresh session, sets it as the Feishu default session, then immediately executes `<任务>` through `opencode run --session`. Bare `/dd new` still creates an empty session only.

## systemd Services

Install as root from the skill directory:

```bash
scripts/linux/install-dd-controller-systemd.sh
scripts/linux/install-opencode-server-systemd.sh
```

Expected units:

```text
maduoduo-dd-controller.service
maduoduo-opencode-server.service
```

Status checks:

```bash
scripts/linux/status-dd-controller.sh
scripts/linux/status-opencode-server.sh
```

Start or restart:

```bash
scripts/linux/start-dd-controller.sh
scripts/linux/start-opencode-server.sh
scripts/linux/restart-dd-controller-async.sh
```

Stop:

```bash
scripts/linux/stop-dd-controller.sh
scripts/linux/stop-opencode-server.sh
```

Uninstall:

```bash
scripts/linux/uninstall-dd-controller-systemd.sh
scripts/linux/uninstall-opencode-server-systemd.sh
```

Log rotation helper:

```bash
scripts/linux/rotate-bridge-logs.sh /var/log/dd-bridge/dd-controller.log /var/log/dd-bridge/dd-controller.err.log
```

## Runtime Environment

Recommended controller environment:

```text
DD_BRIDGE_CONFIG=/etc/dd-bridge/config.json
DD_BRIDGE_STATE_DIR=/var/lib/dd-bridge
DD_BRIDGE_LOG_DIR=/var/log/dd-bridge
OPENCODE_CONTROL_ADAPTER=cli
OPENCODE_CLI_ADAPTER_ALLOW_SEND=true
OPENCODE_CONTEXT_WINDOW=256000
OPENCODE_CONTEXT_LIMIT_TOKENS=256000
OPENCODE_SERVER_URL=http://127.0.0.1:4096
OPENCODE_ADAPTER_TIMEOUT_SECONDS=3600
OPENCODE_SERVER_TIMEOUT_SECONDS=3600
DD_BRIDGE_EVENT_TIMEOUT_SECONDS=3600
DD_BRIDGE_NEW_SESSION_DIRECTORY=/data/dd-bridge/workspaces
OPENCODE_WORKING_DIR=/data/dd-bridge/workspaces
```

Optional OpenCode Server workspace:

```text
OPENCODE_WORKING_DIR=/data/dd-bridge/workspaces
```

Set `OPENCODE_WORKING_DIR` before installing `maduoduo-opencode-server.service` when new empty sessions should default to a dedicated workspace directory. Set `DD_BRIDGE_NEW_SESSION_DIRECTORY` for the controller as well; on headless Linux this is the main source used by `/dd new <任务>` to create the session in the intended workspace before executing the first task.

For execution-directory continuity, the controller reads the target session directory from opencode.db and calls `opencode run --session <id> --dir <session.directory>`. The database path can be overridden with `OPENCODE_DB_PATH`; otherwise the controller checks `$XDG_DATA_HOME/opencode/opencode.db` and `~/.local/share/opencode/opencode.db`.

## Important Linux Notes

- Do not expose the OpenCode Server API publicly. Keep it bound to `127.0.0.1`.
- Do not store Feishu App Secret in a world-readable file. Use `/etc/dd-bridge/config.json` with `chmod 600`.
- Run systemd installers as root. They write to `/etc/systemd/system` and manage `/var/lib/dd-bridge` plus `/var/log/dd-bridge`.
- Service health is `Active=active`, `Running=True`, and `HealthOk=True`. A unit being enabled is not enough by itself.
- If SSH password access was used during setup, rotate the root password after deployment and prefer SSH keys.

## Diagnostics

```bash
python3 -B scripts/acceptance-smoke.py
python3 -B scripts/bridge_health.py
python3 -B scripts/dd_onboarding.py check-services
scripts/linux/status-dd-controller.sh
scripts/linux/status-opencode-server.sh
systemctl status maduoduo-dd-controller.service --no-pager
systemctl status maduoduo-opencode-server.service --no-pager
```

Functional acceptance after setup or migration:

```text
# From Feishu:
/dd new linux验收：只回复 OK
```

Expected result: Feishu receives a 码多多执行报告, the new session is listed by `opencode session list`, and the session export contains the user prompt plus assistant reply.

Rollover acceptance after setup or migration:

```text
# From Feishu:
/dd new 请记住 rollover 验证标记 ROLLOVER_CHECK_LINUX，只回复“源会话已记录 ROLLOVER_CHECK_LINUX”
/dd 1 rollover rollover-smoke-linux
/dd cur
/dd ls
```

Expected result: rollover runs through the `/dd` command router and systemd controller runtime, not a bare adapter script. The handoff and seed attempts both succeed; the new session is set as the scoped default; `opencode session list` shows the new session; and `opencode export <new_session_id>` or the configured OpenCode DB contains `ROLLOVER_CHECK_LINUX`. The new session directory should be the old/template workspace or `DD_BRIDGE_NEW_SESSION_DIRECTORY`/`OPENCODE_WORKING_DIR`, not `/`. If an ad-hoc validator instantiates `OpenCodeCliAdapter()` directly, pass `allow_send=True` or inject the same systemd runtime config, otherwise `CLI send is disabled` indicates an invalid test path.

Do not expose secrets in diagnostics. Redact App Secret, verification tokens, encrypt keys, tenant access tokens, OpenCode Server passwords, and long-connection tickets.
