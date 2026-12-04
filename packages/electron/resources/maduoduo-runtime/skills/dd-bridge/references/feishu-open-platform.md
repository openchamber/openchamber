# Feishu Open Platform Setup

Use a Feishu/Lark app bot with long connection for inbound commands. Feishu custom bots that only send outbound messages cannot receive `/dd` commands from the user.

The active `码多多` route uses Feishu long connection and does not require public inbound networking.

## Required Feishu Items

- App ID.
- App Secret.
- Bot capability enabled.
- Message receive permissions approved and published.
- Message reply/send permissions approved and published.
- Event subscription enabled for message receive events.
- Long connection mode enabled for the app.
- Bot added to the target chat.
- Sender `open_id` and target `chat_id` added to local allowlists.

## Local Environment Variables

Use dd onboarding as the management entrypoint for local Feishu values. Use real values only in user-level environment variables or local config. Do not paste secrets into chat.

```powershell
python -B scripts/dd_onboarding.py menu
python -B scripts/dd_onboarding.py env show
python -B scripts/dd_onboarding.py env validate
python -B scripts/dd_onboarding.py env commands --app-id cli_xxx
python -B scripts/dd_onboarding.py env configure-bot --app-id cli_xxx --app-secret <secret> --write
python -B scripts/dd_onboarding.py env wait-hi --write
python -B scripts/dd_onboarding.py env init-config
python -B scripts/dd_onboarding.py env set --json-file templates/feishu-env-values.example.json
python -B scripts/dd_onboarding.py env bootstrap --json-file templates/feishu-env-values.example.json
```

`env init-config` is dry-run by default. Use `env init-config --write` only when you want to create the private dd config skeleton.

`env bootstrap --json-file ...` combines config skeleton initialization and batch value import. It is also dry-run by default. Use `--write` to apply changes, `--force` to overwrite existing config values, and `--confirm-replace-feishu-bot` when replacing the effective App ID.

## Configure Bot Shortcut

When the user wants to configure the dd Feishu bot, first ask which onboarding path applies:

```text
1. First-time Feishu bot for dd.
2. Existing Feishu bot being connected to dd.
3. Migrated dd bot on a new computer.
4. Replacing the Feishu bot used by dd.
```

Also ask whether the user already has App ID/App Secret and whether Feishu long connection has been validated and published as a new app version. This avoids starting with an unfriendly command dump and catches the common case where credentials are valid but inbound events are not yet published.

After the scenario is known, ask how the user wants to provide credentials:

```text
1. Paste App ID/App Secret here and let the assistant configure it.
2. Use a Shell/PowerShell command locally and do not paste the secret into chat.
```

Show a minimal PowerShell environment-variable template before asking for the secret:

```powershell
[Environment]::SetEnvironmentVariable("FEISHU_APP_ID", "cli_xxx", "User")
[Environment]::SetEnvironmentVariable("FEISHU_APP_SECRET", "<APP_SECRET>", "User")
```

If the user chooses Shell/PowerShell, do not ask them to paste App Secret back into chat. After they run the two environment-variable commands, the assistant should clear stale Feishu verification/encryption/allowlist values through dd onboarding or config management, then continue with the post-command steps: restart/verify the controller so it sees the new user-level environment, add the bot to the chat, send `hi`, run `env wait-hi --write`, and validate inbound events.

If the user provides App ID/App Secret after the path is clear, configure with `env configure-bot --write`. This sets App ID/App Secret, clears stale Feishu verification/encryption/allowlist values, and prepares for identity discovery.

After configuring credentials:

1. Add the new bot to the target Feishu chat.
2. Send `hi` from the target user and chat.
3. Run `python -B scripts/dd_onboarding.py env wait-hi --write`.
4. Restart the controller if needed.
5. In Feishu Open Platform, revalidate long connection and create/publish a new app version if any permissions, event subscriptions, or bot settings changed.
6. Verify inbound delivery by sending `dd ls` or `/dd ls` from the target chat and confirming `events.log` receives the event.
7. Verify command behavior with `/dd status`.

Important distinction:

- `feishu_app_check.py --send-test` proves the bot can send messages to the chat.
- It does not prove that `im.message.receive_v1` is delivering inbound messages to long connection.
- `tenant_access_token` acquisition proves App ID/App Secret are valid. It does not prove message events, card callbacks, or app-version publishing are complete.
- If send-test succeeds but `events.log` does not receive `hi`, `dd ls`, or `@bot dd ls`, check Feishu event subscription, message receive permissions, long connection validation, and app version publishing.

Required Feishu Open Platform checklist before dd credentials are accepted:

```text
[ ] 添加应用能力：机器人
[ ] 权限：im:message
[ ] 权限：im:message.reactions:write_only（可选；原生消息 reaction 的更窄权限，已有 im:message 时非必须）
[ ] 权限：im:message.p2p_msg:readonly
[ ] 权限：im:message.group_at_msg:readonly
[ ] 权限：im:message:send_as_bot
[ ] 权限：im:resource
[ ] 事件配置：长连接 + im.message.receive_v1
[ ] 回调配置：长连接 + card.action.trigger
[ ] 已发布新版本并完成管理员审批
```

If any checklist item is missing, finish it in Feishu Open Platform first, then publish a new app version before continuing with `FEISHU_APP_ID` and `FEISHU_APP_SECRET` setup.

Native received acknowledgement uses `POST /im/v1/messages/:message_id/reactions` with default emoji type `OK` for the Feishu "收到" reaction. Feishu official docs allow this API with `im:message`; `im:message.reactions:write_only` is optional if the app should use a narrower dedicated reaction scope.

```text
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=<secret>
FEISHU_VERIFICATION_TOKEN=<token if needed>
FEISHU_ENCRYPT_KEY=<encrypt key if encryption is enabled>
FEISHU_EVENT_ENCRYPTION_ENABLED=false
FEISHU_VERIFY_SIGNATURE=false
FEISHU_ALLOWED_OPEN_IDS=ou_xxx
FEISHU_ALLOWED_CHAT_IDS=oc_xxx
OPENCODE_CONTROL_ADAPTER=cli
OPENCODE_CLI_ADAPTER_ALLOW_SEND=true
OPENCODE_CONTEXT_WINDOW=256000
OPENCODE_CONTEXT_LIMIT_TOKENS=256000
```

Default private config path:

```text
Windows: %USERPROFILE%\.config\opencode\dd-bridge\config.json
macOS: ~/.config/opencode/dd-bridge/config.json
```

## dd Onboarding Profiles

Use these profile plans before changing live configuration:

```powershell
python -B scripts/dd_onboarding.py plan --profile new_feishu_bot
python -B scripts/dd_onboarding.py plan --profile existing_feishu_bot
python -B scripts/dd_onboarding.py plan --profile migrated_dd_feishu_bot
python -B scripts/dd_onboarding.py plan --profile replace_feishu_bot
```

Profile meaning:

| Profile | Purpose |
|---|---|
| `new_feishu_bot` | Create a new Feishu enterprise app bot for dd |
| `existing_feishu_bot` | Connect an existing Feishu app bot to dd |
| `migrated_dd_feishu_bot` | Reconnect dd after moving to a new computer |
| `replace_feishu_bot` | Replace the Feishu bot used by dd |

`replace_feishu_bot` must not modify OpenCode sessions, `default_sessions.json`, `session_models.json`, logs, scheduled tasks, or OpenCode Server config. Real replacement requires `--confirm-replace-feishu-bot`.

## Identity Discovery

The controller authorizes by:

```text
open_id + chat_id
```

Not by device type, source IP, local/remote machine, or Feishu client type.

Preferred discovery flow:

1. Temporarily run the long-connection controller with narrow test conditions.
2. Send `/dd help` from the target Feishu account and chat.
3. Run `python -B scripts/dd_onboarding.py discover-identity --source events` or read `long-connection\events.log` to confirm `open_id` and `chat_id`.
4. If events are unavailable, run `python -B scripts/dd_onboarding.py discover-identity --source status` to extract any IDs present in `status.json`.
5. Set `FEISHU_ALLOWED_OPEN_IDS` and `FEISHU_ALLOWED_CHAT_IDS` through dd onboarding or the configured private config file.
6. Restart the controller asynchronously or via scheduled task only when explicitly needed.
7. Send `/dd status` or `/dd ls` to verify.

## Starting The Local Controller

Prefer background scripts and scheduled tasks. Do not keep foreground PowerShell windows open for daily use.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\start-dd-controller.ps1 -Adapter cli -AllowSend -ContextWindow 256000
```

For persistent Windows startup:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\install-dd-controller-scheduled-task.ps1
```

Expected scheduled task:

```text
MaduoduoDDController
```

## Active Command Test

In Feishu, use:

```text
/dd help
/dd status
/dd ls
/dd 1
/dd 1 <短任务>
```

Ordinary non-slash text is sent to the current default session when one is selected for the same `open_id + chat_id` scope.

## Common Pitfalls

- A send-only custom bot cannot receive `/dd` commands.
- If the machine is sleeping, powered off, disconnected, or the controller process is stopped, Feishu commands cannot take effect.
- `/compact` and `/module` are OpenCode TUI internal slash commands and cannot be truly executed through current CLI headless control.
- `/run`, `/runpwsh`, `/runbash`, `/oc`, `/opencode`, and `/dd-gateway` are not active 码多多 commands.

## Verification

Use non-blocking checks:

```powershell
python -B scripts\bridge_health.py
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1
```

Expected health highlights:

```text
ok=true
connected=true
runtime_config.adapter=cli
runtime_config.cli_headless_send_enabled=true
runtime_config.context_window_tokens=256000
```
