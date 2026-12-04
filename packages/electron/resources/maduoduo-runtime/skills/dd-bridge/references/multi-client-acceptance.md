# Multi-Client Acceptance Checklist

Use this checklist to validate the active `码多多` Feishu long-connection controller from multiple Feishu clients.

The authorization scope is always:

```text
open_id + chat_id
```

It is not based on device type, IP address, or whether the Feishu client is on the local machine.

## Before Testing

Run a non-blocking local health check:

```powershell
python -B scripts\bridge_health.py
```

Expected highlights:

```text
ok=true
connected=true
runtime_config.adapter=cli
runtime_config.cli_headless_send_enabled=true
runtime_config.context_window_tokens=256000
```

## Desktop Feishu On Local Machine

Send:

```text
/dd help
/dd status
/dd ls
/dd cur
```

Expected:

- `/dd help` shows only active `/dd` commands and the `/compact`/`/module` limitation.
- `/dd status` shows long connection online, adapter `cli`, and 256000 context window.
- `/dd ls` shows up to 10 recently updated top-level sessions from the single selected source: Desktop, fixed Server, then CLI fallback.
- `/dd cur` either shows the current default session or asks to select one with `/dd ls` and `/dd 1`.

## Mobile Feishu

Send:

```text
/dd ls
/dd 1
/dd cur
/dd 1 请只回复一句话：手机端链路正常
```

Expected:

- The same authorized account and chat can control the local controller.
- `/dd 1` sets the default session for the same `open_id + chat_id` scope.
- The short task returns a `码多多执行报告` card or text report.
- The report includes final conclusion and context usage.

## Feishu On Another Computer

Send from the same Feishu account in the same chat:

```text
/dd ls
/dd cur
```

Expected:

- Access is allowed because the `open_id + chat_id` pair is the same.
- The default session state is shared for the same Feishu account and chat.

## Feishu Web

Send:

```text
/dd ls
/dd status
```

Expected:

- Access is allowed for the same account and chat.
- Replies remain concise and readable in the web client.

## Negative Tests

Send these from the allowed chat:

```text
/run whoami
/runpwsh whoami
/opencode test
/oc test
/compact
/module gpt-5.5
```

Expected:

- None of these are executed.
- The controller replies that non-`/dd` slash commands are not forwarded.
- Suggestions should point to `/dd ls`, `/dd 1`, or `/dd 1 <自然语言任务>`.

Send these through `/dd`:

```text
/dd pending
/dd compact
/dd 1 models gpt-5.5
/dd 1 models default
```

Expected:

- `/dd pending` explains that no reliable pending/approval source is available and returns no inferred result.
- `/dd compact` uses Server API native summarize when available, otherwise suggests local TUI `/compact` or rollover.
- `/dd 1 models gpt-5.5` sets a scoped CLI headless model override.
- `/dd 1 models default` clears that override.

## Pass Criteria

The multi-client acceptance passes when:

- Local desktop, mobile, another computer, and Feishu Web all work for the same allowed `open_id + chat_id`.
- Non-`/dd` slash commands are rejected and not forwarded.
- `/dd` commands remain mobile-friendly.
- Short headless tasks return final reports with context usage.
- No reply leaks secrets.
- Local health remains `ok=true` after tests.
