# Feishu Long-Connection Troubleshooting Runbook

This runbook is for the active `码多多` controller route:

```text
Feishu long connection
-> scripts/feishu_long_connection_client.py
-> scripts/dd_command_router.py
-> scripts/opencode_control_adapter.py
-> opencode run --session <session_id>
-> opencode export <session_id>
```

Diagnose Feishu inbound commands through the long-connection controller, Feishu app permissions, allowlists, and local runtime state.

## Known Good Baseline

Run non-blocking checks first:

```powershell
python -B scripts\dd_onboarding.py env validate
python -B scripts\dd_onboarding.py check-services
python -B scripts\bridge_health.py
powershell -ExecutionPolicy Bypass -File scripts\windows\status-dd-controller.ps1
```

Expected signs:

- `ok=true`.
- `connected=true`.
- `runtime_config.adapter=cli`.
- `runtime_config.cli_headless_send_enabled=true`.
- `runtime_config.context_window_tokens=256000`.
- `feishu_config.app_id_set=true`.
- `feishu_config.app_secret_set=true`.
- `allowed_open_ids_count >= 1`.
- `allowed_chat_ids_count >= 1`.
- `MaduoduoDDController.exists=true`.

## Onboarding State

Use:

```powershell
python -B scripts\dd_onboarding.py menu
python -B scripts\dd_onboarding.py status
python -B scripts\dd_onboarding.py env show
python -B scripts\dd_onboarding.py env validate
```

State meanings:

| State | Meaning |
|---|---|
| `not_configured` | No useful Feishu credentials or allowlists found |
| `partial_configured` | Some Feishu values exist but required values are missing |
| `configured_unverified` | Feishu values are complete but runtime connection is not recently verified |
| `connected` | Feishu values are complete and the controller is connected/running |

If `env show` reports values from `windows_user_env`, the active config is coming from Windows user-level environment variables. If it reports `config_file`, the active config is coming from `DD_BRIDGE_CONFIG` or the default private config file.

## Runtime State Files

State root defaults to `%TEMP%\dd-bridge` unless `DD_BRIDGE_STATE_DIR` is set.

Important active files:

- `long-connection\status.json`: connection state, runtime config, last message, last success, last error.
- `long-connection\events.log`: received Feishu events and routing results.
- `long-connection\seen_events.json`: event de-duplication cache.
- `long-connection\dd-controller.log`: controller stdout.
- `long-connection\dd-controller.err.log`: controller stderr.

## No Reply In Feishu

Check in this order:

1. `bridge_health.py` shows `connected=true`.
2. `status-dd-controller.ps1` shows a running controller process.
3. The Feishu app bot is added to the target chat.
4. `FEISHU_ALLOWED_OPEN_IDS` contains the sender `open_id`.
5. `FEISHU_ALLOWED_CHAT_IDS` contains the target `chat_id`.
6. The app has message receive and reply/send permissions published.
7. `events.log` receives the message event.
8. `status.json.last_error` is empty or actionable.

If outbound send-test succeeds but inbound user messages do not appear in `events.log`, treat it as a Feishu Open Platform publishing/subscription problem, not a dd router problem. Recheck:

- App capability `Bot` is enabled.
- Permissions are granted: `im:message`, `im:message.p2p_msg:readonly`, `im:message.group_at_msg:readonly`, `im:message:send_as_bot`, and `im:resource`. Native message reaction acknowledgement works with `im:message`; `im:message.reactions:write_only` is optional as a narrower dedicated reaction scope.
- Long connection has been revalidated after credential or event changes.
- A new app version was created, published, and approved after changing permissions, bot capability, or `im.message.receive_v1` event subscription.
- `im.message.receive_v1` is subscribed for the same app ID that the controller uses.
- Callback `card.action.trigger` is configured through long connection if card buttons/actions are expected.
- The target chat contains the new bot, not only the old bot.

Experience note: after replacing a Feishu bot, local token acquisition and send-test can be successful while inbound events still do not arrive until long connection is revalidated in Feishu Open Platform and a new version is published. Token success only proves App ID/App Secret are valid; it does not prove event delivery or card callback delivery.

## Command Rejected

Expected rejections:

- Non-whitelisted `open_id`.
- Non-whitelisted `chat_id`.
- Naked non-`/dd` slash command such as `/run`, `/opencode`, `/compact`, or `/module`.

The active bot only handles `/dd` and ordinary non-slash text routed to the current default session.

## Image Mentioned But Not Visible

If an execution report says an image was attached but Feishu shows only text, check whether the task merely opened the image through an OpenCode `Read` tool. Local OpenCode tool attachments are not Feishu message attachments. The reliable route is:

```text
/dd file %USERPROFILE%\Maduoduo-workspace\...\screenshot.png
```

Expected behavior for common image extensions:

1. The path passes the controller workspace allowlist.
2. The controller uploads through `POST /im/v1/images` with `image_type=message`.
3. The controller sends `msg_type=image` with the returned `image_key`.
4. Feishu displays the image inline rather than as a report-card statement or generic file.

If this route fails, inspect the returned upload response and confirm the published app version has `im:resource`. Do not treat a successful text/card reply as proof that image upload succeeded.

## `/compact` Or `/module` Does Not Work

This is expected in the current validated route. `opencode run --session` is CLI headless and cannot execute OpenCode TUI internal slash commands.

Correct behavior is to return an unsupported message and suggest running `/compact` or `/module` in the local OpenCode TUI.

Do not claim context was compacted or the model was switched unless a real native or CLI mechanism confirms it.

## Long Task Has No Immediate Final Answer

Expected behavior:

- After `DD_BRIDGE_PROGRESS_INITIAL_SECONDS`, Feishu receives an “已收到，仍在处理” progress message.
- Every `DD_BRIDGE_PROGRESS_INTERVAL_SECONDS`, Feishu receives another progress update.
- After `DD_BRIDGE_EVENT_TIMEOUT_SECONDS`, Feishu receives a timeout/blocking message.

If this does not happen, check `dd-controller.err.log` and `status.json.processing`.

## Duplicate Replies

Feishu may retry events. The long-connection client suppresses duplicates using `message_id` first and a fallback key when needed. Recent seen events are stored in `seen_events.json`.

## App ID / Secret Mismatch

Symptoms:

- Reply delivery fails.
- Tenant token acquisition fails.
- `open_id cross app` appears.
- The bot can receive but not reply.

Fix:

1. Confirm the active App ID in Feishu Open Platform.
2. Run `python -B scripts\dd_onboarding.py env show` to confirm the active source.
3. Set matching `FEISHU_APP_ID` and `FEISHU_APP_SECRET` through dd onboarding, user-level environment variables, or the configured private config file.
4. Restart the controller asynchronously or wait for the scheduled task to restart it.
5. Re-run `python -B scripts\dd_onboarding.py check-feishu` and `bridge_health.py`.

## Migrated Machine Reads Old Or Unexpected Values

Symptoms:

- `env validate` is ok but commands still fail.
- `env show` reports `windows_system_env` or `windows_user_env` when you expected `config_file`.
- The controller scheduled task command line does not include the expected `--config` path.

Fix:

1. Run `python -B scripts\dd_onboarding.py env show`.
2. Confirm `DD_BRIDGE_CONFIG` and default config path.
3. Reinstall `MaduoduoDDController` with `scripts\windows\install-dd-controller-scheduled-task.ps1 -ConfigPath <path>` if needed.
4. Do not delete `default_sessions.json`, `session_models.json`, or OpenCode sessions while fixing Feishu config.

## Outbound Report Shows Mojibake In Feishu

If a report or notification arrives in Feishu with Chinese replaced by `?` (for example `AI-Shrek ?? SolidWorks ????`) while the send returned HTTP 200 / Feishu code 0, the corruption happened before the API call, not in `feishu_client`.

Most common cause on Windows: piping a PowerShell here-string into a native program's stdin.

```powershell
# WRONG: non-ASCII becomes '?' (PowerShell 5.1 $OutputEncoding defaults to us-ascii)
@'
text = '''中文报告'''
'@ | python -
```

`[Console]::OutputEncoding` may be `gb2312`, but the pipe uses `$OutputEncoding`, whose default is ASCII, so each non-ASCII character is replaced by `?` before Python reads it.

Use the file-based sender instead of shell stdin:

```powershell
python -B scripts\feishu_report_sender.py --file D:\path\to\report.txt
python -B scripts\feishu_report_sender.py --file D:\path\to\report.txt --dry-run
```

`feishu_report_sender.py` reads the report from a UTF-8 file and sends it through `feishu_client.send_text`, so no shell encoding is involved. It fails closed (exit 2, nothing sent) on a missing file, non-UTF-8 bytes, U+FFFD replacement characters, empty text, a target outside the allowlist, or an ambiguous default target. Write the report file as real UTF-8 (do not use `Set-Content -Encoding UTF8` from PowerShell 5.1, which adds a BOM: use `UTF8Encoding($false)`).

The other safe options are `python -c` with the text as an argument, or setting `$OutputEncoding = [System.Text.UTF8Encoding]::new($false)` before piping. Do not assume a successful `message_id` receipt means the content was intact; verify the sent text, not only the API code.

## Never Print Secrets

Never print App Secret, tenant access tokens, verification tokens, encrypt keys, OpenCode Server passwords, or long-connection tickets.
