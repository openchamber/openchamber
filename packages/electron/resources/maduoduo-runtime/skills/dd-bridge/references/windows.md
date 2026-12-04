# Windows Notes

This skill is validated for a Windows always-online local controller. Current runtime evidence uses OpenCode `1.17.20`; no minimum OpenCode version is inferred.

## Baseline

- Windows 10/11 x64.
- PowerShell 5.1+.
- Python 3.12.
- OpenCode CLI available on `PATH` or via its installed executable path.
- Feishu app bot with long connection enabled.

## Active Runtime

The active production route is:

```text
Feishu long connection
-> scripts/feishu_long_connection_client.py
-> scripts/dd_command_router.py
-> scripts/opencode_control_adapter.py
-> opencode run --session <session_id>
-> opencode export <session_id>
```

OpenCode Server API is part of the same skill operations boundary when configured:

```text
opencode serve --port 4096 --hostname 127.0.0.1
-> strictly empty /dd new
-> create-and-run /dd new <任务>
-> native /dd 1 compact
```

`/dd new <任务>` must create a fresh session, make it visible to the MaDuoDuo/OpenChamber desktop app when present, set it as the Feishu default session, and immediately execute `<任务>` through `opencode run --session`. Bare `/dd new` remains an empty-session command.

On Windows desktop hosts, the controller tries these sources for the new-session directory:

```text
DD_BRIDGE_NEW_SESSION_DIRECTORY
OPENCODE_WORKING_DIR
OpenChamber settings.json activeProjectId / lastDirectory / homeDirectory
%USERPROFILE%
```

If the MaDuoDuo/OpenChamber desktop app is not installed or not configured, set an explicit user environment variable before installing or restarting the scheduled task:

```powershell
[Environment]::SetEnvironmentVariable("DD_BRIDGE_NEW_SESSION_DIRECTORY", "D:\your-workspace", "User")
```

`MADUODUO_WORKSPACE` is a separate absolute-path setting for `/dd file` authorization and authorized-input copies. When unset it defaults to `%USERPROFILE%\Maduoduo-workspace`; `DD_BRIDGE_ALLOWED_PATH_ROOTS` may add semicolon-separated absolute roots on Windows. These roots do not change the `/dd new` directory:

```powershell
[Environment]::SetEnvironmentVariable("MADUODUO_WORKSPACE", "D:\your-workspace", "User")
```

For execution-directory continuity, `opencode run --session` is called with `--dir <session.directory>` when the controller can read the session from opencode.db. The default database discovery tries `OPENCODE_DB_PATH`, `%LOCALAPPDATA%\opencode\opencode.db`, `%APPDATA%\opencode\opencode.db`, and the cross-platform `~\.local\share\opencode\opencode.db` path.

Use these background service helpers instead of foreground PowerShell windows:

```text
scripts/windows/start-dd-controller.ps1
scripts/windows/stop-dd-controller.ps1
scripts/windows/status-dd-controller.ps1
scripts/windows/restart-dd-controller-async.ps1
scripts/windows/install-dd-controller-scheduled-task.ps1
scripts/windows/start-opencode-server.ps1
scripts/windows/stop-opencode-server.ps1
scripts/windows/status-opencode-server.ps1
scripts/windows/install-opencode-server-scheduled-task.ps1
```

When an assistant session needs to restart long-running services, prefer async/background scripts and return immediately with log paths. Do not block the foreground OpenCode session waiting for readiness unless the user explicitly asks for a synchronous check.

`restart-dd-controller-async.ps1` must use the full controller stop path before starting again. After restart, verify exactly one `dd_controller_supervisor.py` process and one `feishu_long_connection_client.py` child. A fresh heartbeat from the new child is not sufficient if an older orphan child still holds another Feishu long connection.

## Scheduled Tasks

Expected Windows scheduled tasks:

```text
MaduoduoDDController
MaduoduoOpenCodeServer
```

Both should start at login or boot and should use restart-on-failure behavior. Keep OpenCode Server API as its own scheduled task instead of merging it into `MaduoduoDDController`, so health checks and recovery stay independent. Status scripts should accept scheduled-task, direct, or monitor-started controller/server processes when `Running=True` and `HealthOk=True`.

`MaduoduoDDController` should read Feishu credentials and allowlists through dd onboarding managed config. The default config path is:

```text
%USERPROFILE%\.config\opencode\dd-bridge\config.json
```

The controller scheduled task installer supports a config path:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\install-dd-controller-scheduled-task.ps1 -ConfigPath "$env:USERPROFILE\.config\opencode\dd-bridge\config.json"
```

`MaduoduoOpenCodeServer` does not need Feishu credentials. It should be checked by onboarding but not modified by Feishu config management.

## dd Onboarding On Windows

Use onboarding first on new or migrated Windows machines:

```powershell
python -B scripts\dd_onboarding.py menu
python -B scripts\dd_onboarding.py env init-config
python -B scripts\dd_onboarding.py env validate
python -B scripts\dd_onboarding.py env bootstrap --json-file templates\feishu-env-values.example.json
python -B scripts\dd_onboarding.py check-services
```

`env init-config` is a dry-run. Use `env init-config --write` to create the private config skeleton before filling real Feishu values.

`env bootstrap --json-file ...` is a combined dry-run for config skeleton creation and batch Feishu value import. Use explicit `--write` and replacement confirmation flags before applying changes.

If the machine has no Feishu connection, `menu` should offer new bot, existing bot, and migrated bot onboarding. If Feishu is already configured, `menu` should offer validate, show config, repair, replace, clear, and service checks. Local service checks use `check-services`; there is no separate `local_only_check` profile.

## Availability

For Feishu remote control to work, the local machine must be powered on, connected to the network, not sleeping, and running the controller process.

Recommended Windows power posture:

- Disable sleep while plugged in.
- Allow display off without system sleep.
- Keep network connected while plugged in.
- Do not rely on mobile Feishu to wake a sleeping or powered-off machine.

## Diagnostics

Use non-blocking checks first:

```powershell
python scripts/acceptance-smoke.py
python scripts/bridge_health.py
python scripts/dd_onboarding.py env validate
python scripts/dd_onboarding.py check-services
powershell -ExecutionPolicy Bypass -File scripts/windows/status-dd-controller.ps1
powershell -ExecutionPolicy Bypass -File scripts/windows/status-opencode-server.ps1
```

`/dd ls` uses global Server API discovery, so new project directories created later by the desktop app are visible without any config change. Optional `sessionDirectories` only names known roots for Desktop API enrichment and keeps acting as `/dd new` directory hints:

```json
{
  "bridge": {
    "sessionDirectories": [
      "C:\\Users\\example",
      "C:\\Users\\example\\project"
    ]
  }
}
```

The equivalent Windows environment variable uses semicolons: `DD_BRIDGE_SESSION_DIRECTORIES=C:\Users\example;C:\Users\example\project`. Global discovery fetches the most recent `DD_BRIDGE_SESSION_LIMIT` sessions (default 500) per `/dd ls`; raise it only if a very large history pushes active sessions out of the window.

The bridge OpenCode Server must run with a working directory that is not inside a git project. `opencode serve` resolves the directory-less `GET /session` list from the server's own project, so a working directory inside a git worktree (for example the scheduled task's default `-WorkingDirectory <scripts root>`) makes that global list return only that project and hides non-git "global" session directories such as `C:\Users\Administrator\test`. The Windows supervisor starts the child with a neutral directory (`--directory`, default `%USERPROFILE%`, override with the user environment variable `DD_BRIDGE_SERVER_DIRECTORY`); `install-opencode-server-scheduled-task.ps1` and `start-opencode-server.ps1` accept `-Directory` and restart the server for the change to take effect.

Functional acceptance after setup or migration:

```powershell
# From Feishu:
/dd new windows验收：只回复 OK
```

Expected result: Feishu receives a 码多多执行报告, the new session appears in the desktop app when available, and that session has at least one user message plus one assistant reply.

Rollover acceptance after setup or migration:

```powershell
# From Feishu:
/dd new 请记住 rollover 验证标记 ROLLOVER_CHECK_WINDOWS，只回复“源会话已记录 ROLLOVER_CHECK_WINDOWS”
/dd 1 rollover rollover-smoke-windows
/dd cur
/dd ls
```

Expected result: rollover runs through the `/dd` router, not a bare adapter script; the handoff and seed attempts both succeed; the new session becomes the scoped default; the new session appears in the desktop app when available; and `opencode export <new_session_id>` or the configured OpenCode DB contains `ROLLOVER_CHECK_WINDOWS`. If an ad-hoc Python validation directly instantiates `OpenCodeCliAdapter()`, pass `allow_send=True` or inject the same scheduled-task runtime config, otherwise the handoff can fail with `CLI send is disabled`.

Do not expose secrets in diagnostics. Redact App Secret, verification tokens, encrypt keys, tenant access tokens, OpenCode Server passwords, and long-connection tickets.

For common runtime failures, see `references/troubleshooting-runtime.md`.

After a real Windows restart, use `references/restart-acceptance.md` to record the acceptance result.
