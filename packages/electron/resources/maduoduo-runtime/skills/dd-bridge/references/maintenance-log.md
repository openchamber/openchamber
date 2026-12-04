# Maintenance Log

> Historical, non-normative evidence only. Current behavior is defined by `SKILL.md`, `references/command-protocol.md`, domain documents, and active platform references. Older paths, versions, discovery designs, and timeout values below may be superseded and must not be copied into active configuration.

## 2026-09-24 UTF-8 Report Sender (PowerShell Stdin Mojibake)

```text
Scope: The last outbound message to the authorized chat (message_id om_x100b64605584e4a0b3c8612d730c4e5, 2026-09-24 23:28:52) arrived as mojibake: 214 '?' characters and zero CJK, while the send returned HTTP 200 / Feishu code 0. Root cause: the caller piped a PowerShell here-string into a native process (`@'...'@ | python -`). Windows PowerShell 5.1 `$OutputEncoding` defaults to us-ascii, so every non-ASCII character in the piped stdin was replaced with '?' before Python saw it. `feishu_client.send_text` itself encodes UTF-8 correctly (`json.dumps(..., ensure_ascii=False).encode("utf-8")`), and every controller-originated card/text send in the same window was byte-correct, so dd-bridge was not the defect.
Change: added `scripts/feishu_report_sender.py`. It reads the report from `--file` (default `utf-8`, strict) and sends it through `feishu_client.send_text`, so no shell stdin is involved. Missing file, non-UTF-8 bytes, U+FFFD replacement characters, empty text, a target outside `allowed_chat_ids`/`allowed_open_ids`, or an ambiguous default target all fail closed (exit 2) without sending. `--dry-run` validates allowlist and file only; success prints a redacted receipt (`http_status`, `feishu_code`, `message_id`). Added `scripts/test_feishu_report_sender.py` (12 tests) and a `references/feishu-troubleshooting.md` section.
Validation: py_compile passed; test_feishu_report_sender 12 passed; test_feishu_client_reliability 5 passed (no regression). Reproduced locally: default `$OutputEncoding` pipe of 4 CJK chars -> `b'???? AB\r\n'`; after `[Text.UTF8Encoding]::new($false)` -> correct UTF-8 bytes. Live end-to-end dry run against the real config resolved the single allowlisted chat and validated a UTF-8 file with no send. ruff/mypy remain unavailable and were not installed. No report was resent; no commit or push.
```

## 2026-09-20 Model Switch Phrase Recognition

```text
Scope: A Feishu model-switch attempt sent as `设置模型为 getaitoken/gpt-autra` was routed as an ordinary task (executed for ~411s, then cancelled by `stop`), so no model override was written (`session_models.json` empty). The redirect regex in `_run_action` only matched `切换模型为|切到|换成|改为|用`, so `设置模型为…` fell through to `_send_to_session`. A second, independent limit also applies: `bridge.managed_model_prefixes = ["maduoduo-custom-"]` rejects any `provider/model` outside that prefix (`model is outside configured managed model scope`), so `getaitoken/...` can never be selected while the scope is set.
Change: extracted `MODEL_SWITCH_PREFIXES` / `MODEL_SWITCH_PATTERN` / `_model_switch_query()` in `dd_command_router.py` and added `切换模型为|模型切换为|设置模型为|设定模型为|模型设置为|换模型为|改模型为|模型改为|切到|换成|改为|用`. `_run_action` now uses `_model_switch_query` and routes cli/desktop adapters to `_model_command(... "models <query>")`. `feishu_long_connection_client.should_report_progress` imports `MODEL_SWITCH_PREFIXES` so the new phrasings stay in the quick-action set and do not trigger progress messages. `references/command-protocol.md` Models section documents the accepted phrasings and the `managed_model_prefixes` scope.
Validation: py_compile passed; test_model_selection 6 passed (added `test_chinese_model_switch_phrases_are_recognized`, `test_run_action_routes_model_phrase_to_model_command`); full related suite 85 passed. Live: `list_models` ~1.8s; `_resolve_model('gpt-5.6-sol')` -> `maduoduo-custom-custom-gpt-5-6-sol-nm77kdbg/gpt-5.6-sol`, `_resolve_model('getaitoken/gpt-autra')` -> fail-closed outside managed scope.
```

## 2026-09-19 Stuck-Tool Diagnosis On Post-Abort Export

```text
Scope: The stall report for task `ok, go` (session `ses_f47a28cd4ffehFwwoKZNDA8GBd`, elapsed 3639s, threshold 3600) contained no `停滞诊断` line even though four parallel tool calls (1x bash, 3x read, all started 1789829660006..025) ran 3606.7s until the abort. `_server_run_report` exports after `_abort_and_confirm`, so OpenCode had already marked those parts `status=error`, `error="Tool execution aborted"`, `metadata.interrupted=true`, and the old detector only matched parts with no `end` and non-error status.
Change: detection is now `_stalled_tools_from_message` / `_stalled_tool_from_export`. A tool part counts as stalled when it has no `end`, or when it was interrupted by the abort (`metadata.interrupted` truthy or `error` containing `aborted`); completed tools and tools that failed normally with an `end` time are ignored. The result exposes `tools` (deduped), `parallel_count`, `start_ms`, `end_ms`, `duration_seconds`, and the note lists every stalled tool. `_running_tool_from_message` remains as a thin wrapper.
Validation: py_compile passed; test_server_execution 10 passed (added `test_stalled_tool_detects_abort_interrupted_tools`); related suites passed (75 total). Live `_stalled_tool_from_export` on the stalled session returned `tools=['bash','read']`, `parallel_count=4`, `duration_seconds=3606.7`.
```

## 2026-09-19 Stall Watchdog Default Raised To 3600

```text
Change: `DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS` default raised 1800 -> 3600 (1 hour); minimum stays 60; environment-variable override unchanged. The stall progress fingerprint and stuck-tool diagnosis added in the previous entry are unchanged. SKILL.md Runtime Contract and troubleshooting-runtime.md updated.
Validation: py_compile passed; test_server_execution 9 passed (`test_stall_timeout_default_is_sixty_minutes` now expects 3600); related suites passed (74 total). Controller restarted to load the new default.
```

## 2026-09-19 Stall Progress Fingerprint And Stuck-Tool Diagnosis

```text
Scope: A second `stalled` report (session `ses_f47a28cd4ffehFwwoKZNDA8GBd`, elapsed 1808s) fired even after the report-scoping fix. The run's last assistant message held a single `write` tool call that stayed `running` from start 1789820809511 to abort 1789822596419 (~29.8 min) and never created its target file; OpenCode's session `time.updated` only advances on message creation, so the previous watchdog saw zero progress even though the session was busy inside one step.
Change: the stall watchdog now compares a tuple fingerprint (`_server_session_progress`): session `time.updated` plus `_message_progress` of the latest message, fetched cheaply via `GET /session/:id/message?limit=1` (part count, text length, token total, message timestamp). Progress counts when any component grows, so an actively streaming turn is not mistaken for a stall. On stall the report calls `_stalled_tool_from_export`, which finds the last in-scope assistant tool part with no `end`, appends `停滞诊断：工具 <name> 已运行 M 秒未返回，任务已被中止。` to `final_text`, and exposes `run_report.stalled_tool` (tool, status, start_ms, duration_seconds).
Validation: py_compile passed; test_server_execution 9 passed (updated the stalled regression to expect `stalled_tool.tool == write` plus the diagnosis line; added `test_run_progress_detects_message_growth_and_running_tool`); test_session_discovery + test_multi_workspace_discovery + test_windows_supervisors + test_platform_runtime + test_controller_health passed (74 total). Live `_server_session_progress` for the stalled session returned `(1789820794625, 4, 113, 0, 1789822596422)`.
```

## 2026-09-19 Stalled Run Report Scoping And Stall Watchdog Default

```text
Scope: The last Feishu task (session `ses_f47a28cd4ffehFwwoKZNDA8GBd`, message "同意建议，执行 P0") returned `状态：stalled` after 936s, and its execution report showed the previous task's answer. Root causes: (1) `_extract_run_report` -> `_last_completed_assistant_message` returned the newest assistant message with `finish=="stop"` across the whole session, so when the current run's assistant message ended `finish=None` (aborted) it fell back to the previous task's completed message; (2) the stall watchdog default of 900s is short for long single tool calls.
Change: `_extract_run_report` accepts `since_ms` and only considers assistant messages created at/after the run start (`_assistant_messages_since`); `_select_run_assistant_message` prefers an in-scope `stop` message, else the last in-scope message with text, else the last in-scope message. `_server_run` passes `since_ms=int(started_at*1000)` to `_server_run_report`. A stalled/cancelled/timed-out run with no final text now reports `本轮无完成输出：任务在 N 秒后被中止（状态：...）`. `DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS` default raised 900 -> 1800 (minimum 60); documented in SKILL.md Runtime Contract and troubleshooting-runtime.md.
Validation: py_compile passed; test_server_execution 8 passed (added `test_run_report_scopes_assistant_messages_to_current_run`, `test_stall_timeout_default_is_thirty_minutes`, and a stalled-report assertion that `PREVIOUS TASK OUTPUT` never appears); test_session_discovery + test_multi_workspace_discovery + test_windows_supervisors + test_platform_runtime + test_controller_health passed (73 total). No live Feishu task was sent; the running controller loads these modules at process start, so a controller restart is required for the new defaults to take effect.
```

## 2026-09-19 Bridge OpenCode Server Working Directory For Global Session Discovery

```text
Scope: `/dd ls` could not discover the current non-git project `C:\Users\Administrator\test`. The Windows scheduled task started `opencode_server_supervisor.py` with `-WorkingDirectory <scripts root>` (`D:\HK\shrek-swamp\dd-bridge\scripts`, inside the `shrek-swamp` git worktree). `opencode serve` resolves the directory-less `GET /session` list from the server's own project, so the bridge server returned only the `shrek-swamp` project (empty) while `GET /session?directory=<dir>` still worked; non-git "global" project sessions (e.g. `ses_f47aaa385ffeaCgFj3WlhqjLVy`) stayed invisible because `/project` exposes only registered git worktrees and the `/` worktree is filtered by `_dedupe_strings`.
Change: `dd_controller_supervisor.supervise()` gained a `cwd` parameter forwarded to the child `Popen`. `opencode_server_supervisor.py` gained `--directory` (fallback env `DD_BRIDGE_SERVER_DIRECTORY`, then `%USERPROFILE%`). Windows `install-opencode-server-scheduled-task.ps1` and `start-opencode-server.ps1` accept `-Directory` and pass `--directory`. macOS/Linux units already start `opencode serve` outside any git worktree (systemd/launchd default `/`), so no change was needed there.
Validation: py_compile passed; test_windows_supervisors 6 passed (added `test_supervise_passes_working_directory_to_child`); test_session_discovery + test_multi_workspace_discovery + test_platform_runtime passed (56 total). Live: reinstalled and started `MaduoduoOpenCodeServer`; child pid 40732 cwd=`C:\Users\Administrator`; `GET /session?limit=500` returned 116 sessions across `C:\Users\Administrator\test` (3), `C:\Users\Administrator` (110), `C:\Users\Administrator\Desktop\test` (1), `D:\HK` (2); bridge `_combined_sessions()` returned total 83 with the three `C:\Users\Administrator\test` sessions ranked 1-3 via `server_api`. Feishu-side `/dd ls` was not re-sent from the user chat in this task.
```

## 2026-08-29 Project-Enumeration Discovery And Server Run Stall Watchdog

```text
Scope: Fix two issues together. (1) `/dd ls` relied on a single global `GET /session?limit=...` which on OpenCode 1.17.20 only returned the `global` project, so sessions in separately registered projects (e.g. `D:\HK\shrek`, including the SolidWorks Simulation session `ses_fb5025ea0ffeaL49ttwLL7MHKb`) were invisible. (2) The Server API async run loop (`_server_run`) treated "busy" as healthy forever and had no observable-progress watchdog, so a stream that produced no deltas for hours was never aborted by the controller.
Change: `/dd ls` now enumerates projects via `GET /project`, queries the global session list for the `global` project, then fetches each non-global worktree with `GET /session?directory=<worktree>` under bounded concurrency (`DD_BRIDGE_SERVER_DISCOVERY_CONCURRENCY`, default 4), case-insensitive worktree dedup, and per-worktree failure isolation. No disk traversal, no SQLite primary source, and `sessionDirectories` is no longer the Server discovery boundary. `_server_run` now snapshots the session `time.updated`, records a heartbeat (`last_progress_ms`/`last_observation_ms`) via `_touch_active_run`, and aborts when busy-without-progress exceeds `DD_BRIDGE_SERVER_STALL_TIMEOUT_SECONDS` (default 900) checked every `DD_BRIDGE_SERVER_PROGRESS_INTERVAL_SECONDS` (default 30); stall/timeout now go through `_abort_and_confirm` with an idle confirmation window and report status `stalled`. The Feishu event hard-timeout watcher now calls `cancel_all_active_runs` to actually abort active runs instead of only replying a message.
Validation: py_compile passed; test_server_execution (6), test_multi_workspace_discovery (9) passed; test_session_discovery added 2 dynamic-discovery regressions (worktree dedup + dynamic worktree session inclusion). Live `_list_global_server_sessions()` returned 26 top-level sessions including `ses_fb5025ea0ffeaL49ttwLL7MHKb` under `D:\HK\shrek`. Two pre-existing environment-dependent failures remain unrelated to this change (test_session_discovery context-usage-percent vs `OPENCODE_CONTEXT_LIMIT_TOKENS=1000000`, and test_image_delivery path authorization).
```

## 2026-08-20 Dynamic Global Session Discovery

```text
Scope: Diagnose why Feishu /dd ls could not see the current OpenCode session after the desktop app started working in a new project directory (C:\Users\zjywa\Shrek 第6轮优化) that was not listed in sessionDirectories.
Cause: Session discovery iterated the fixed sessionDirectories list against Desktop/Server APIs per directory. Unknown directories were invisible, and because the known directories still returned sessions, the global CLI fallback never triggered. The current session ses_fe31090bfffecNKTfnlkqkr0mW was therefore excluded from /dd ls while opencode session list showed it.
Change: Discovery is now global-first and directory-independent. One OpenCode Server API call (GET /session?limit=<DD_BRIDGE_SESSION_LIMIT，默认500>) returns all top-level sessions with directory/time.updated metadata; Desktop API remains an enhancement source for known directories (sessionDirectories + OpenChamber active directory) preserving desktop control-plane and busy/idle semantics; the CLI list is a final fallback only when both API sources return nothing, with workspace recovered from the OpenCode database. Desktop candidates win dedup ties so desktop status is preserved. Top-10 unknown statuses are enriched through bounded per-directory Server status bundles (≤10 directories) with recent/activity-time fallback. Added list_server_sessions_global, server_status_bundle, _fetch_server_status_bundle, and _apply_server_session_status; _list_server_sessions now prefers the global route.
Validation: py_compile passed; 45 deterministic tests passed, including five new global-discovery regressions covering unknown-directory visibility, desktop enhancement dedup, busy enrichment, recent fallback, and CLI workspace recovery. No config change was required: with sessionDirectories still listing only 第5轮优化 and user home, bridge_health and acceptance-smoke both returned ok=true with total 75 sessions and latest session ses_fe31090bfffecNKTfnlkqkr0mW (title 9, workspace 第6轮优化, status recent). After two async restarts (first to load the new code, second to load the status enrichment fix), controller supervisor PID 27844 and child PID 26936 reported Running=True, Connected=True, HealthOk=True, fresh heartbeat, ProcessIdentityOk=True, Processing=False. One live Feishu /dd ls from the user remains to confirm inbound card rendering with the new list.
```

## 2026-08-18 Screenshot Intent Coverage Fix

```text
Scope: Diagnose why the live Feishu request “把当前屏幕截一张图发给我” generated a valid PNG but returned only an execution-report card with an attachment/local path.
Cause: image_attachment_for_result recognized 截图/截屏/屏幕截图/图片 but did not recognize the equivalent phrase 截一张图. The screenshot was successfully generated under the allowed Windows OpenCode temp subtree, but automatic native-image discovery was never entered. The later successful image was sent by an explicit target-session API call, not by the controller's automatic attachment path.
Change: Expanded explicit image-delivery intent matching to cover 截一张图, 截个图, 发图, and 把图发给我 while preserving the requirement that the user explicitly asks to send an image. Path allowlist, file existence/type/size checks, and native Feishu delivery remain unchanged.
Validation: The exact failed request and “直接发图给我，不要给地址” now resolve the existing PNG through the automatic attachment path. test_image_delivery.py passed native upload/message, OpenCode temp allowlist, rejection visibility, local-link sanitization, and outside-root rejection. All 78 deterministic tests passed. After async restart, controller supervisor PID 21096 and child PID 25640 reported Connected=True, HealthOk=True, fresh heartbeat, and matching process identity; bridge_health.py and acceptance-smoke.py returned ok=true. No new user-originated screenshot request was sent after the fix, so one-message live automatic image delivery remains to be confirmed from Feishu.
```

## 2026-08-10 Security, Reliability, And Skill Consolidation

```text
Scope: Complete the approved deep optimization of dd-bridge code, service management, skill routing, documentation, and obsolete assets.
Change: Removed Windows shell-based execution for user task text; hardened path containment, one-time authorization, preflight continuation, and bounded file copying; standardized Desktop/CLI reports and adapter discovery/control identity; made strict empty-session creation fail closed without the local Server API; restricted Server URLs to loopback by default; added atomic JSON state updates, bounded/idempotent callbacks, Feishu business-code validation, token caching, heartbeat/process-aware health, and real long-lived Windows supervisors. SKILL.md was reduced to a routing-focused entry, command-protocol.md became the command authority, nine duplicate domain documents were consolidated to three domain.md files, and high-confidence obsolete code/templates/caches were removed.
Validation: 74 deterministic tests and the image-delivery regression passed. All Windows PowerShell scripts parsed successfully. The two scheduled tasks were reinstalled and started with long-lived supervisors. DD controller supervisor PID 20780 and child PID 14688 reported a fresh heartbeat and HealthOk=True. OpenCode Server supervisor PID 23900 and child PID 5436 reported HealthOk=True with OpenCode 1.17.20. acceptance-smoke.py returned ok=true without changing the session-list snapshot hash; bridge_health.py and dd_onboarding.py check-services returned ok=true. No Feishu test message or OpenCode task was sent during final validation.
```

## 2026-08-10 OpenCode Temp Screenshot Delivery

```text
Scope: Diagnose a live Feishu request, “把当前的屏幕截图发给我”, that generated a valid screenshot but delivered only the execution-report card.
Cause: The target session wrote current-screen.png under the Windows OpenCode temp directory. Automatic attachment discovery reused `/dd file` safety checks, whose allowed roots covered workspaces, Downloads, Documents, Desktop, and POSIX /tmp but not the Windows OpenCode temp subtree. The rejected candidate was then silently discarded, so no image upload was attempted.
Change: Added only `<system temp>/opencode` as an allowed delivery root rather than allowing the entire temp directory. Automatic image discovery now returns an explicit rejected-candidate result and informs the user when a generated screenshot fails delivery checks instead of silently omitting the attachment.
Validation: The existing 62,197-byte current-screen.png resolves as delivery_kind=image; the no-network image regression covers the OpenCode temp root and visible rejection outside allowed roots; 75 deterministic tests passed. A user-originated Feishu retest generated current-screen-latest.png and returned a combined successful delivery: report card HTTP 200/code 0 plus native image message HTTP 200/code 0, `msg_type=image`, message ID `om_x100b68b8a49704a0b15170f4ea30409`. Restart inspection also found one orphan controller child caused by force-stopping the supervisor; the orphan was removed and the async restart script now uses the full stop path and verifies that no controller processes remain before starting.
```

## 2026-08-10 Session Trust And Control Optimization

```text
Scope: Complete the optimization round after live Feishu tests exposed false context=0, stale success diagnostics, index drift, and unnecessary export fan-out.
Change: Added available/empty/calculating/unavailable context states; only a truly empty transcript can display 0%. Parent session status now aggregates active descendants through parentID and selected runtime status. Every command clears current ACK/progress fields and records its own target session; query success no longer inherits a previous task's finish/context/session. Feishu list buttons carry stable session IDs, while text indexes remain scoped snapshots. Plain /dd ls is a fast discovery-only view; full/risk commands enrich recent candidates. Desktop lists use a two-second memory cache and exports use a bounded five-second memory cache; tail, task reports, compact, creation, and mutation paths force freshness or invalidate caches. Cards show default markers, refresh time, fallback reason, context state, and short session identity where applicable.
Validation: py_compile passed; 16 deterministic session/image regressions passed, covering four context states, nested active child promotion, three-level discovery fallback, scoped index stability, stable-ID card actions, diagnostic reset/target semantics, export cache hit/force refresh/invalidation, and image delivery. Local plain /dd ls measured about 0.46 seconds; /dd ls full measured about 3.75 seconds. After asynchronous restart, controller PID 30768 reported Running=True, Connected=True, and HealthOk=True. acceptance-smoke.py, bridge_health.py, and dd_onboarding.py check-services returned ok=true. Production full-list evidence showed active sessions as context_state=calculating and settled sessions as context_state=available. No OpenCode task or Feishu send-test message was triggered during validation; the next user-originated Feishu command will provide inbound card evidence.
```

## 2026-08-09 Desktop-first Session Discovery

```text
Scope: Align /dd ls with the current Maduoduo/OpenChamber desktop-managed OpenCode runtime and remove redundant three-source discovery from each list request.
Change: Session discovery now selects one source in priority order: healthy Maduoduo Desktop API, fixed OpenCode Server API fallback, then CLI fallback. CLI export remains a parallel enrichment and control-capability probe for the first eight visible candidates; CLI headless remains preferred when export resolves the session, while desktop-only sessions preserve desktop routing. Desktop health/session calls use bounded 2/5-second probe timeouts and desktop execution state comes from /api/session/status or DD active runs. [Superseded timeout note] The then-current statement that HTTP defaults did not force a 3600-second minimum does not define active task/Server/event timeout values. Feishu list cards report one active source instead of repeating server_api, cli, desktop on every row.
Validation: py_compile passed; six deterministic session/image regressions passed, including Desktop primary, Server fallback, CLI fallback, and empty-Desktop fallback. Local /dd ls selected desktop only, returned 20 top-level sessions, displayed 10, and completed in about 2.8 seconds versus the previous 13-second Feishu run. After asynchronous controller restart, PID 19224 reported Running=True, Connected=True, and HealthOk=True. acceptance-smoke.py, bridge_health.py, and dd_onboarding.py check-services all returned ok=true. No OpenCode task or Feishu test message was sent during implementation.
```

Stable Feishu list-index snapshots:

```text
Scope: Keep /dd <index> aligned with the most recent /dd ls card seen by the same Feishu open_id + chat_id.
Issue: /dd ls showed the Creo audit session at index 1, but subsequent activity moved the DD maintenance session to the top before /dd 1 was received. The router recomputed the live list and incorrectly selected the DD maintenance session.
Change: /dd ls now persists a scoped index-to-stable-session-ID snapshot in session_list_snapshots.json. Indexed commands resolve the snapshot first and refresh only after another /dd ls. The incorrectly selected default was restored to the intended Creo audit session.
Validation: seven deterministic session/image regressions passed, including an index-stability test that changes live activity order after the snapshot. Controller restart and runtime health closure are required before final acceptance.
```

## 2026-08-09

Windows fixed Server API recovery:

```text
Scope: Restore the local dd-bridge runtime after the MaduoduoOpenCodeServer scheduled task and fixed http://127.0.0.1:4096 service were missing.
Change: Installed and started MaduoduoOpenCodeServer with the existing Windows scheduled-task helper, then restarted the DD controller through the asynchronous restart helper. Feishu credentials, allowlists, sessions, and controller state files were preserved.
Validation: Server PID 17680 reported Running=True and HealthOk=True with OpenCode 1.17.20; controller PID 29296 reported Running=True, Connected=True, and HealthOk=True. dd_onboarding.py check-services, acceptance-smoke.py, and bridge_health.py all returned ok=true. No OpenCode task or Feishu test message was sent during repair.
```

## 2026-08-03

Automatic native image delivery for screenshot tasks:

```text
Scope: Feishu task replies that explicitly ask the target session to send a screenshot or image.
Issue: the target session created a valid local PNG, but the execution report rendered its Markdown path as a local D:\ link. Feishu received only a card link, which could not open on mobile or another computer, and the native image upload route was never called.
Change: when the user explicitly asks to send a screenshot/image, the controller now extracts existing image paths from the completed run report, applies the existing /dd file path allowlist and size checks, sends the execution report, then uploads the image through Feishu im/v1/images and sends msg_type=image. Local Windows Markdown links in execution reports are rendered as local-file text instead of clickable URLs.
Validation: no-network image regression covers task-result auto-detection, native image upload/message, local-link sanitization, and outside-root rejection; py_compile passed; acceptance-smoke.py and bridge_health.py returned ok=true after controller restart. Existing current-screen.png was resent through the production image route and Feishu returned HTTP 200, msg_type=image, message_id om_x100b6832c7e11ca4b03c5a4296fae71.
```

Unified Server-first session discovery:

```text
Scope: current CLI/TUI session discovery and safe routing.
Issue: standalone `opencode session list` lagged behind the live OpenCode Server session store, so `/dd ls` showed old completed exports and omitted current sessions.
Change: OpenCode Server `/session` is now the authoritative discovery source across configured, active-project, and home directories. Results merge with CLI and optional desktop sources by stable session ID, exclude child sessions, sort by update time, and show the latest 10. DD active runs and `/session/status` are the only execution-state sources; recent activity is labeled `recent`, not `completed` or proof of an open window. Task sends remain CLI headless and reject a reliably busy target.
Diagnostics: bridge health now reports merged/server/CLI counts, latest session age, and source divergence. Acceptance smoke checks Server discovery, unique IDs, and update ordering without sending a task.
```

## 2026-08-02

Dual-source `/dd ls` discovery:

```text
Scope: session discovery and routing on MaDuoDuo/OpenChamber Windows desktop hosts.
Issue: the controller listed only sessions visible to the standalone `opencode session list` CLI database. The desktop application used a separately managed authenticated OpenCode instance, so sessions from the active desktop project were absent even when they shared the same workspace path.
Change: `/dd ls` now returns two groups with continuous indexes: up to 8 recent CLI sessions and up to 8 recent top-level desktop sessions from the active OpenChamber project. Desktop child/subagent sessions are excluded. Desktop discovery and read/control operations use OpenChamber's localhost `/api` proxy, which preserves the desktop server's rotated authentication boundary without reading or printing its password.
Routing: selected/default desktop session IDs resolve through the desktop adapter for current, summary, tail, and task sends; CLI sessions continue through CLI headless. Desktop cumulative billing token counters are not presented as context-window usage.
Validation: desktop health and proxy session endpoints returned the active project; route regression returned CLI 8/100 plus desktop 3/3, including the current `加载 dd 技能` session; desktop index resolution selected adapter=desktop; desktop summary read passed; Feishu card construction passed; py_compile passed. After the final restart, the controller ran as PID 7224 with Running=True, Connected=True, and HealthOk=True. No task message was sent during validation. The separate fixed Server API at 127.0.0.1:4096 remains unavailable, so acceptance-smoke.py and bridge_health.py remain false only on that pre-existing service check.
```

Final Windows runtime closure:

```text
Scope: requested full repair and final `/dd ls` ordering.
List contract: desktop active-project sessions are shown first with a maximum of 6 top-level tasks; distinct CLI sessions follow with a maximum of 4. Session IDs present in the desktop source are removed from the CLI group to prevent duplicate rows. Current active-project availability was desktop 3/3 plus CLI 4/100 after validation artifacts were removed.
Installer repair: both Windows scheduled-task installers incorrectly searched for supervisor/controller Python files under scripts/windows instead of scripts. They now resolve the shared scripts root and use it as the task working directory.
Server repair: installed and started MaduoduoOpenCodeServer on 127.0.0.1:4096 using opencode-1.17.20.exe. Final status: task exists, Running=True, HealthOk=True, version=1.17.20.
Cross-store control: standalone CLI remains the independent CLI source. Sessions created by the 1.17 fixed Server API that return `Session not found` through the older standalone CLI are delegated to the desktop proxy. Native compact can obtain provider/model metadata from the desktop session when CLI export cannot resolve it. Empty-session compact returns a successful no-op because there is no context to summarize.
Execution evidence: strict empty session creation succeeded in the active project; a minimal `只回复 OK` task completed; native summarize completed with maduoduo-custom-gpt-5-6-sol-pao6mi7p/gpt-5.6-sol; delegation from CLI to desktop completed; desktop-backed native compact completed. The two explicitly named validation sessions were deleted afterward. Final list had desktop 3/3 followed by CLI 4/100 with no duplicate session IDs. acceptance-smoke.py ok=true and bridge_health.py ok=true. Final controller PID 16248 reported Running=True, Connected=True, HealthOk=True; fixed Server PID 2548 reported Running=True, HealthOk=True, version=1.17.20.
```

## 2026-07-26

Native Feishu image delivery:

```text
Scope: /dd file delivery for screenshots and local images.
Issue: OpenCode Read image attachments were visible only in the local session UI. The controller rendered the assistant's claim that an image was attached into a Feishu report card, but did not call the Feishu upload API. Explicit /dd file also used a hard-coded %USERPROFILE%\Maduoduo-workspace root, while this Windows host uses D:\Maduoduo-workspace.
Change: /dd file now reuses path_authorization.workspace_roots(), classifies common image extensions, uploads images through POST /im/v1/images, and sends msg_type=image with image_key. Non-image files keep POST /im/v1/files and msg_type=file.
Boundary: ordinary model text and local OpenCode tool attachments are not guessed or auto-forwarded. Native delivery remains an explicit /dd file <path> operation.
Validation: py_compile passed; no-network image endpoint/message regression passed; the real 0.19 MB D:\Maduoduo-workspace screenshot routed as delivery_kind=image; acceptance-smoke.py and bridge_health.py returned ok=true before and after restart; restarted controller PID 13552 reported Running=True, Connected=True, and HealthOk=True. No live Feishu image was sent because this operation did not include explicit send-test authorization.
```

## 2026-07-06

MaDuoDuo desktop-visible `/dd new` sessions:

```text
Scope: OpenCode session creation from dd-bridge on MaDuoDuo/OpenChamber desktop hosts.
Issue: `/dd new` created a strict empty OpenCode session through the background Server API at http://127.0.0.1:4096, but because the request omitted `directory`, the session was stored under `/`. `maduoduo session list` could see the session, while the MaDuoDuo desktop app project view rebuilt `sessions-directories.json` without it.
Change: opencode_control_adapter.py now derives the new-session directory from OpenChamber `settings.json` active project, falling back to last/home directory or `DD_BRIDGE_NEW_SESSION_DIRECTORY`, and passes it as the `directory` query value to `POST /session`. After creation it best-effort syncs `~/.config/openchamber/sessions-directories.json` under the matching `project root` folder.
Repair: Existing session ses_0c94a7f97ffeeIDoC9n5snQdLQ was moved from `/` to `/Users/micheal/Desktop/report` in opencode.db, with backup opencode.db.bak-dd-visible-20260706-172833, and added to the OpenChamber report project root mapping. A validation session ses_0c93dada8ffe6YTHHs125hko9j was created directly in `/Users/micheal/Desktop/report`.
Validation target: py_compile opencode_control_adapter.py, app-directory API query, acceptance-smoke.py, and bridge_health.py.
```

Create-and-run `/dd new <任务>`:

```text
Scope: Feishu remote-control semantics for starting fresh work.
Issue: `/dd new <内容>` treated the content as a session title only. This created an app-visible empty session but did not send any instruction to OpenCode, so the MaDuoDuo desktop app showed no execution process or replies.
Change: `/dd new <任务>` now creates a fresh app-visible session, sets it as the default for the Feishu open_id + chat_id scope, and immediately executes `<任务>` through the existing CLI headless `opencode run --session` path. Bare `/dd new` still creates an empty session. `/dd <index> new <任务>` uses the indexed session only as a workspace/model template, then executes the task in the fresh session.
Change: CLI headless `send_input` now reads the target session directory from opencode.db and passes `--dir <session.directory>` to `opencode run --session`, so execution happens in the same project directory the MaDuoDuo app shows.
Cross-platform update: Windows/Linux/macOS now share this behavior. The adapter discovers OpenChamber config from `OPENCHAMBER_DATA_DIR` or common platform paths, discovers opencode.db from `OPENCODE_DB_PATH`, `$XDG_DATA_HOME`, `~/.local/share`, `%LOCALAPPDATA%`, or `%APPDATA%`, and supports explicit `DD_BRIDGE_NEW_SESSION_DIRECTORY` / `OPENCODE_WORKING_DIR` for headless servers. Windows scheduled-task supervisor, macOS LaunchAgent installer/template, and Linux systemd installer/template now propagate those workspace variables.
Validation target: route-level create-and-run check, live short `/dd new <任务>` task, py_compile, acceptance-smoke.py, bridge_health.py, and dd-controller restart.
```

Desktop package 20260706 selective merge:

```text
Scope: Merge new content from /Users/micheal/Desktop/dd-bridge-20260706.zip into the active skill entry at /Users/micheal/.agents/skills/dd-bridge.
Change: Added references/architecture.md as the stable architecture and capability-contract document.
Change: Added next-step suggestion support to text fallback reports and Feishu execution-report cards. Reports now include 下一步建议 after 最终结论 and use 无 when no suggestion field is present. Accepted source keys are next_step, next_steps, next_suggestion, next_suggestions, suggest, and suggestions.
Change: Updated references/command-protocol.md and SKILL.md references for the new report shape and architecture document.
Cross-platform detail: Did not overwrite SKILL.md, macOS/Linux notes, launchd/systemd helpers, or feishu_long_connection_client.py with package versions that would remove the 2026-06-28 cross-platform and .agents/skills entry fixes.
Validation target: py_compile for Python scripts, shell syntax checks for macOS/Linux helpers, route/card checks for 下一步建议, acceptance-smoke.py, and bridge_health.py.
```

## 2026-06-28

Codex skill-entry consolidation and cross-platform merge:

```text
Scope: Move dd-bridge to the Codex/Agents skill entry at /Users/micheal/.agents/skills/dd-bridge and make it the only active skill copy.
Source: Desktop package /Users/micheal/Desktop/dd-bridge-20260628.zip compared with local /Users/micheal/.config/opencode/skills/dd-bridge.
Change: Loaded 2026-06-26 through 2026-06-28 updates from the desktop package: native Feishu received reaction acknowledgement, DD_BRIDGE_RECEIVED_REACTION_EMOJI override, delayed acknowledgement for slow quick controls, 5 second initial / 180 second interval progress defaults, cur/current routing fixes, /dd file delivery path, Feishu im:resource and optional reactions permission notes, Windows controller status false-negative fix, Feishu client updates, and opencode-control/mock_sessions.json.
Cross-platform detail: Preserved the local Windows scheduled-task, macOS LaunchAgent, and Linux systemd entry points. The desktop package contained newer runtime changes but its SKILL.md and one restart branch were Windows/macOS-biased; the merge keeps Linux references, scripts, templates, systemd service docs, and macOS/Linux async restart helpers active.
Validation target: py_compile for Python scripts, shell syntax checks for macOS/Linux helpers, PowerShell syntax scan where available, acceptance-smoke.py, bridge_health.py, and presence checks for Windows/Mac/Linux script and template sets.
```

Received reaction emoji override:

```text
Scope: Feishu native received acknowledgement runtime configuration.
Change: DD_BRIDGE_RECEIVED_REACTION_EMOJI was set to Get at Windows user scope after live comparison of OnIt, Get, CheckMark, SALUTE, and StatusReading reactions.
Validation: controller restarted through restart-dd-controller-async.ps1; status-dd-controller.ps1 shows Running=True and HealthOk=True; bridge_health.py ok=true; acceptance-smoke.py ok=true.
```

Native received reaction emoji default:

```text
Scope: Feishu native received acknowledgement in feishu_client.py and feishu_long_connection_client.py.
Issue: default emoji_type WAVE displays as a waving hand / goodbye reaction in Feishu, not the intended "收到" acknowledgement.
Change: default received reaction emoji_type changed from WAVE to OK. DD_BRIDGE_RECEIVED_REACTION_EMOJI can still override the value when explicitly configured.
Validation: python -B -m py_compile scripts/feishu_client.py scripts/feishu_long_connection_client.py passed; DD_BRIDGE_RECEIVED_REACTION_EMOJI was unset at process/user/machine scopes; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

## 2026-06-27

One-shot delayed acknowledgement for compact:

```text
Scope: Feishu long-connection progress handling in feishu_long_connection_client.py.
Issue: /dd compact and equivalent compact commands can take more than a few seconds, but they were intentionally classified as no-progress quick controls. During longer native summarize runs, Feishu showed no immediate feedback, making the command look ineffective.
Change: compact commands now start a one-shot delayed acknowledgement path. If the command is still running after DD_BRIDGE_PROGRESS_INITIAL_SECONDS, default 2 seconds, the controller sends one short "已收到，正在执行" reply and records last_ack_* status fields. It does not start periodic progress replies; the normal final compact card remains the completion signal.
Validation: python -B -m py_compile scripts/feishu_long_connection_client.py passed; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

One-shot delayed acknowledgement expanded to slow quick controls:

```text
Scope: Feishu long-connection delayed acknowledgement classifier in feishu_long_connection_client.py.
Issue: sum/summary and similar quick controls do not use periodic progress, but some still call opencode session list/export, model listing, Server API, or CLI headless text requests and can take more than a few seconds. Users could mistake the lack of immediate Feishu feedback for a missed command.
Change: should_send_delayed_ack now also covers likely-slow quick controls such as /dd status, /dd ls, /dd cur, /dd hot/risk, /dd default, /dd new, targeted /dd N selection, sum/summary, tail, models, build/plan, pause, and equivalent Chinese natural forms. Immediate or sensitive controls such as help, pending, stop/cancel, exit, and clear still do not emit delayed acknowledgements.
Validation: targeted classifier check passed for /dd 1 compact, /dd 1 sum, /dd 1 tail 50, /dd status, /dd ls, /dd 1 models, /dd 1 build, /dd 1 stop, /dd pending, /dd help, /dd exit, 码多多1，汇报进展, 码多多1，压缩上下文, and /dd 1 ok; python -B -m py_compile scripts/feishu_long_connection_client.py passed; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Progress timing default adjustment:

```text
Scope: Feishu long-connection delayed acknowledgement and periodic progress timing in feishu_long_connection_client.py.
Change: DD_BRIDGE_PROGRESS_INITIAL_SECONDS default changed from 2 seconds to 5 seconds, so slow quick controls only send the one-shot acknowledgement if they are still running after 5 seconds. DD_BRIDGE_PROGRESS_INTERVAL_SECONDS default changed from 60 seconds to 180 seconds, so periodic long-task progress replies are less frequent. Environment variables can still override both values.
Validation: direct default check returned initial=5 and interval=180; python -B -m py_compile scripts/feishu_long_connection_client.py passed; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Native received reaction acknowledgement:

```text
Scope: Feishu client and long-connection event handling in feishu_client.py and feishu_long_connection_client.py.
Change: added add_message_reaction() for POST /im/v1/messages/:message_id/reactions and call it after allowlist and duplicate checks so accepted commands get an immediate native WAVE reaction acknowledgement. DD_BRIDGE_RECEIVED_REACTION_EMOJI can override the emoji_type. Reaction failures are recorded in status/logs but do not block command execution. Slow quick controls still send one text "正在执行，请稍候..." after 5 seconds if unfinished, and ordinary long tasks still use periodic progress starting after 5 seconds and then every 180 seconds.
Permission note: Feishu official docs allow message reaction creation with existing im:message; im:message.reactions:write_only is optional as a narrower dedicated scope. The bot must be in the target chat.
Validation: python -B -m py_compile scripts/feishu_client.py scripts/feishu_long_connection_client.py passed; helper check returned missing message_id error without API call, initial=5, interval=180, long_task_progress=True for /dd 1 ok, and slow_quick_ack=True for /dd 1 sum; acceptance-smoke.py ok=true; bridge_health.py ok=true. Live reaction delivery requires the next real Feishu message event.
```

## 2026-06-26

`cur` command routing fix:

```text
Scope: dd_command_router.py and feishu_long_connection_client.py handling for cur/current/当前/当前会话.
Issue: /dd cur was a proper quick current-session query, but bare cur/current/当前 and targeted forms such as /dd 1 cur or 码多多1，cur could fall through to _send_to_session and be executed as ordinary model text, causing periodic progress reports and unnecessary opencode run activity.
Change: bare cur/current/当前/当前会话 now route to current(open_id, chat_id); targeted /dd <index> cur/current/当前/当前会话 and 码多多N forms now return that session's detail through the same current_session reply shape; should_report_progress suppresses progress for all cur aliases and targeted cur forms.
Validation: targeted route/progress checks passed with /dd cur, cur, current, 当前, /dd 1 cur, and 码多多1，cur; none produced sent/run_report forwarding keys. python -B -m py_compile scripts/feishu_long_connection_client.py scripts/dd_command_router.py passed; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Quick progress-report suppression expansion:

```text
Scope: Feishu long-connection progress reporter in feishu_long_connection_client.py.
Issue: several quick query/control commands such as /dd 1 models default, /dd 1 tail 50, /dd new <title>, /dd file <path>, and natural Chinese forms like 码多多1，汇报进展 could still start the periodic "已收到，仍在处理" progress reporter before returning a short controller reply.
Change: should_report_progress now classifies explicit /dd commands, 码多多N natural commands, default-session quick commands, model override controls, file send, new session creation, summary/tail queries, build/plan switches, compact, pause, and Chinese quick aliases as no-progress paths. Natural task sends, ok/go/retry, and rollover remain progress-reporting paths.
Validation: targeted should_report_progress cases passed, including /dd 1 models default=False, /dd 1 tail 50=False, 码多多1，汇报进展=False, /dd 1 ok=True, /dd 1 rollover=True, and 用python写脚本=True; python -B -m py_compile scripts/feishu_long_connection_client.py passed; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Windows controller status false-negative fix:

```text
Scope: status-dd-controller.ps1 runtime status reporting.
Issue: the controller could be running and connected through the scheduled-task/direct Python path while dd-controller.pid was missing, causing status-dd-controller.ps1 to report Running=False and HealthOk=False even though bridge_health.py and acceptance-smoke.py detected the controller as online.
Change: status-dd-controller.ps1 now falls back to scanning Win32_Process command lines for feishu_long_connection_client.py when the PID file is missing or stale, exposes ControllerProcesses, and computes HealthOk from controller process presence plus connected=true in status.json.
Validation: status-dd-controller.ps1 now reports Running=True, Pid=21548, HealthOk=True, ControllerProcesses=1; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

## 2026-06-21

Linux support added; also added `im:resource` to Feishu platform checklist for `/dd file` support:

```text
Scope: dd-bridge v20260621v2 skill update from zip.
Change: Full Linux systemd support added (references/linux.md, scripts/linux/*, templates/linux/*). macOS gained restart-dd-controller-async.sh and rotate-bridge-logs.sh.
Change: Python files dd_command_router.py, feishu_client.py, feishu_long_connection_client.py updated.
Change: im:resource permission added to SKILL.md, references/feishu-open-platform.md, references/feishu-troubleshooting.md, references/maintenance-log.md, and scripts/onboarding_profile.py — required for /dd file (upload_file POST /im/v1/files).
Note: Previously used placeholder im:file; corrected to im:resource per Feishu Open Platform docs.
```

## 2026-06-19

`stop` control-message noise reduction:

```text
Scope: Feishu stop/cancel/ESC control messages for dd-bridge hard cancellation.
Change: feishu_long_connection_client.py now treats stop/cancel/esc aliases, including default-session ordinary text and /dd <index> stop forms, as quick control messages so they do not emit the periodic "已收到，仍在处理" progress reply.
Change: successful cancel_run results now carry suppress_reply=True; the controller updates status but does not send a separate "已中断当前执行" control reply. The original cancelled headless task still returns its normal 码多多执行报告.
Boundary: no-active-run, stale-run cleanup, and cancel failure still reply so users are not left without feedback when no task was cancelled.
Validation: py_compile passed; acceptance-smoke.py ok=true; bridge_health.py ok=true; controller restarted and healthy.
```

`/dd <index> stop` hard cancel design implementation:

```text
Scope: Feishu /dd stop behavior for CLI headless OpenCode runs.
Change: opencode_control_adapter.py now tracks active dd-bridge managed opencode run processes in opencode-control/active_runs.json, starts session tasks through cancellable Popen, prevents concurrent headless runs for the same session, and exposes cancel_run() to terminate the recorded process tree.
Change: dd_command_router.py now maps /dd <index> stop/cancel/esc/esc esc and default-session ordinary text such as stop, 停止, 中断当前执行, and 按两次ESC to hard cancel instead of sending a soft stop prompt to the model.
Boundary: cancellation only targets dd-bridge managed opencode run processes recorded in active_runs.json; it does not inject ESC into a local TUI and does not kill arbitrary opencode processes.
Validation target: py_compile, acceptance-smoke.py, bridge_health.py, no-active-run /dd 1 stop reply, and live Feishu long-run cancellation.
```

macOS universal package compatibility merge (package/static evidence only; live LaunchAgent validation remained outstanding):

```text
Scope: selective merge from F:\000-码多多\002-技能配置\20260518v4\dd-bridge-universal.zip into the current dd-bridge skill.
Change: macOS LaunchAgent helpers then preferred a private venv Python when present, wrote DD_BRIDGE_LOG_DIR and the then-current timeout values into generated plists, included $HOME/.local/bin in PATH, and booted out already-loaded LaunchAgents before bootstrap so refreshed environment variables took effect. Those timeout values are superseded by the active runtime contract.
Change: macOS plist templates now include DD_BRIDGE_LOG_DIR, timeout values for the controller, and the user-local bin path.
Change: references/macos.md and SKILL.md now document the adapted macOS LaunchAgent runtime without converting this Windows-validated environment into a macOS-only skill.
Change: feishu_long_connection_client.py now recursively extracts nested Feishu message text, and opencode_control_adapter.py defaults OPENCODE_SERVER_URL to http://127.0.0.1:4096 when unset.
Validation: Python py_compile passed for changed runtime scripts; macOS plist templates parse as XML; acceptance-smoke.py ok=true; bridge_health.py ok=true. Live macOS LaunchAgent validation still requires the target Mac.
```

## 2026-06-17

dd Feishu replacement operation optimization:

```text
Scope: assistant-run replacement of the dd Feishu bot after the user writes FEISHU_APP_ID and FEISHU_APP_SECRET to Windows user environment variables.
Issue: during live replacement, using templates/feishu-env-values.example.json is unsafe because it contains placeholder cli_xxx, ou_xxx, and oc_xxx values. The right replacement flow is to preserve real App ID/Secret, clear stale verification/encrypt/allowlist variables, clear private-config Feishu values, restart the controller, wait for a fresh hi event, and write the discovered open_id/chat_id.
Change: SKILL.md now explicitly forbids using example/template JSON as live replacement input unless the user has edited and confirmed real values. It documents the optimized replacement sequence and distinguishes tenant_access_token success from inbound Feishu long-connection success.
Validation from live run: env validate ok=true after wait-hi --write; check-services ok=true; acceptance-smoke.py ok=true; bridge_health.py ok=true; /dd ls inbound and reply succeeded with the new bot.
```

dd onboarding checklist UX improvement:

```text
Scope: assistant-side Feishu Open Platform readiness confirmation during dd onboarding.
Issue: asking users to tick every platform checklist item is unnecessarily cumbersome when they have already completed the entire Open Platform setup.
Change: SKILL.md now instructs assistants to prefer one-click confirmation for "all required items complete" while showing the detailed checklist as reference, and to use per-item selection only for partial-completion reporting.
```

Feishu config cleanup restart issue:

```text
Scope: dd Feishu configuration cleanup and controller restart behavior.
Issue: after clearing dd Feishu values, restart-dd-controller-async.ps1 still appeared stuck/not fixed from the user's perspective, so restart must not be treated as a reliable success condition for this cleanup flow yet.
Observation: env clear-feishu --confirm-clear-feishu --write removed allowlist keys from the private config file, but effective env show still reported Feishu values when the child process inherited stale process_env from the current OpenCode session.
Action: persistent Windows user environment variables for FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_VERIFICATION_TOKEN, FEISHU_ENCRYPT_KEY, FEISHU_EVENT_ENCRYPTION_ENABLED, FEISHU_VERIFY_SIGNATURE, FEISHU_ALLOWED_OPEN_IDS, FEISHU_ALLOWED_CHAT_IDS, and FEISHU_CARD_ACTIONS_ENABLED were cleared. Follow-up verification must clear Process env in the same shell before running dd_onboarding.py env show.
Follow-up: investigate why controller restart can still look stuck after the no-wait fixes, and make cleanup reporting distinguish persistent config from inherited process_env.
```

dd controller startup no-wait and env defaults fix:

```text
Scope: Windows dd controller start/install scripts during new Feishu bot onboarding.
Issue: start-dd-controller.ps1 defaulted Adapter to mock and AllowSend to false unless explicit switches were passed, so manual stop/start could launch a connected controller that was not able to send real CLI headless tasks. The default 20 second readiness wait also made successful startup look stuck when status.json was stale or briefly processing.
Change: start-dd-controller.ps1 now defaults Adapter and AllowSend from Windows user/process env, falls back to adapter=cli, and defaults ReadyTimeoutSeconds to 0 so service startup returns immediately. Explicit -ReadyTimeoutSeconds can still be used for synchronous readiness checks.
Change: install-dd-controller-scheduled-task.ps1 now uses the same env-aware Adapter and AllowSend defaults, so reinstall/login startup keeps adapter=cli and allow_send=true when configured.
Validation: updated PowerShell scripts parse successfully; scheduled task reinstalled with adapter=cli allow_send=True; status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True, Processing=False, RuntimeAdapter=cli, RuntimeAllowSend=True; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Windows startup/restart script blocking audit:

```text
Scope: Windows start/restart/install/stop scripts that can make dd-bridge service operations appear stuck.
Issue: after fixing start-dd-controller.ps1, similar scripts still had direct Stop-ScheduledTask calls or explicit foreground waits that could make terminal calls appear blocked.
Change: stop-opencode-server.ps1 now performs Stop-ScheduledTask through a hidden child PowerShell with a 3 second WaitForExit cap, then continues local pid/process cleanup even if Task Scheduler is slow.
Change: install-opencode-server-scheduled-task.ps1 uses the same short-capped Stop-ScheduledTask wrapper before unregistering an existing task.
Change: uninstall-dd-controller-scheduled-task.ps1 uses the same short-capped Stop-ScheduledTask wrapper before unregistering.
Change: start-opencode-server.ps1 now prints an explicit foreground-mode warning before Wait-Process when -Foreground is intentionally used; default startup remains background/non-blocking.
Audit result: start-dd-controller.ps1 and restart-dd-controller-async.ps1 are non-blocking by default; restart_dd_controller_monitor.py launches the new controller and returns without waiting for ready; controller/server supervisors use Popen and exit without waiting.
Validation: all updated PowerShell scripts parse successfully; start-dd-controller.ps1 returns immediately when already running; start-opencode-server.ps1 returns immediately when already running; bridge_health.py ok=true; acceptance-smoke.py ok=true.
```

Feishu replacement cleanup and inherited process env issue:

```text
Scope: replacing the dd Feishu bot App ID/App Secret and cleaning a stuck replacement state.
Issue: after replacing FEISHU_APP_ID/FEISHU_APP_SECRET, the controller could still inherit stale FEISHU_ALLOWED_OPEN_IDS and FEISHU_ALLOWED_CHAT_IDS from the current OpenCode parent process, even though Windows user-level env had been cleared. This made new replacement runs look stuck or incorrectly configured.
Change: start-dd-controller.ps1 now rebuilds all managed FEISHU_* variables from Windows user env before launching the controller; if a user-level value is missing, the variable is removed from the child process env to prevent stale inherited process_env.
Action: controller was stopped; FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_VERIFICATION_TOKEN, FEISHU_ENCRYPT_KEY, FEISHU_EVENT_ENCRYPTION_ENABLED, FEISHU_VERIFY_SIGNATURE, FEISHU_ALLOWED_OPEN_IDS, FEISHU_ALLOWED_CHAT_IDS, and FEISHU_CARD_ACTIONS_ENABLED were cleared from Windows user env and current child process env; status.json/events.log/pid state files were removed; env clear-feishu --confirm-clear-feishu --write was run.
Validation: status-dd-controller.ps1 shows Running=False and no ConfigPath/runtime values; clean-process dd_onboarding.py status reports state=not_configured; user-level FEISHU_* presence check reports false for every managed Feishu variable; events.log* search returns no files, so discover-identity cannot reuse historical Feishu open_id/chat_id events; check-services shows controller_process_count=0 while OpenCode Server API remains healthy.
Note: an existing OpenCode parent process may still contain stale process_env that child shells inherit unless each verification command explicitly clears Process env first; this does not mean Windows user env or persistent dd config still contain Feishu credentials.
```

DD controller foreground lock fix:

```text
Scope: start-dd-controller.ps1 foreground return behavior when launched from OpenCode/PowerShell.
Issue: even with ReadyTimeoutSeconds=0, direct Start-Process python -B feishu_long_connection_client.py could leave the long-running controller in the OpenCode-launched process tree or inherited console/job context, making the OpenCode foreground command appear stuck in executing state after printing "dd-controller started".
Change: start-dd-controller.ps1 now defaults to delegating startup to the Windows scheduled task MaduoduoDDController via Start-ScheduledTask, then exits immediately. Direct Python startup remains available only with the explicit -Direct switch or when the scheduled task is missing.
Action: MaduoduoDDController was reinstalled with adapter=cli, allow_send=True, context_window=256000, and the private config path. The direct-start controller was stopped and restarted through the scheduled task path.
Validation: start-dd-controller.ps1 prints "dd-controller scheduled task start requested" and returns; status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True, Processing=False, RuntimeAdapter=cli, RuntimeAllowSend=True, fresh StatusAgeSeconds, and one controller process; check-services shows controller_process_count=1 and supervisor_process_count=0.
```

Service start foreground-lock audit follow-up:

```text
Scope: dd-bridge task start/stop/restart scripts that may leave OpenCode foreground commands in executing state.
Audit: Windows controller start/restart/stop/install scripts, OpenCode Server start/stop/install scripts, Windows supervisors, restart_dd_controller_monitor.py, and macOS launchd start/stop/install scripts were reviewed for direct long-running process startup, waits, and scheduler calls.
Finding: start-opencode-server.ps1 still directly started a long-running `opencode serve` path through cmd.exe by default. This had the same foreground-lock risk as the old direct controller startup path.
Change: start-opencode-server.ps1 now defaults to delegating startup to the Windows scheduled task MaduoduoOpenCodeServer via Start-ScheduledTask, then exits immediately. Direct startup remains available only with explicit -Direct or -Foreground, or when the scheduled task is missing.
Non-issues: restart-dd-controller-async.ps1 now inherits the scheduled-task delegated start path through start-dd-controller.ps1; restart_dd_controller_monitor.py uses DETACHED_PROCESS/CREATE_NEW_PROCESS_GROUP; Windows supervisors use Popen and exit; macOS scripts use launchctl kickstart/kill/bootstrap/bootout and do not direct-start the long-running controller/server from the shell.
Validation: PowerShell parser passed for service scripts; start-dd-controller.ps1 and start-opencode-server.ps1 return immediately in already-running state; bridge_health.py ok=true; acceptance-smoke.py ok=true; status scripts show controller and OpenCode Server healthy. Note: MaduoduoOpenCodeServer task lastTaskResult may retain an old nonzero value while the server process and health endpoint are healthy.
```

dd Feishu onboarding platform checklist:

```text
Scope: Feishu Open Platform readiness checks before App ID/App Secret collection.
Change: onboarding_profile.py now defines platform_checklist for all Feishu onboarding profiles, covering Bot capability, permissions im:message / im:message.p2p_msg:readonly / im:message.group_at_msg:readonly / im:message:send_as_bot / im:resource, long-connection event im.message.receive_v1, long-connection callback card.action.trigger, and published/admin-approved app version.
Change: onboarding_plan.py now includes platform_checklist in plan output so assistants can present a multi-select confirmation before credential setup.
Change: SKILL.md now requires the platform checklist before asking for App ID/App Secret when the user says 配置飞书机器人.
Change: references/feishu-open-platform.md and references/feishu-troubleshooting.md now distinguish tenant_access_token success from inbound event and card callback readiness.
Validation: py_compile passed; dd_onboarding.py plan --profile new_feishu_bot, existing_feishu_bot, and replace_feishu_bot all include the checklist.
```

Windows restart task no-wait fix:

```text
Scope: DD Controller and OpenCode Server Windows scheduled-task launchers and restart behavior.
Root cause: dd_controller_supervisor.py and opencode_server_supervisor.py used process.wait(), so Task Scheduler kept the launcher task running for the lifetime of the long-running child process. This looked like restart/task execution was stuck.
Change: both supervisors now launch the child process, write the pid file, log that the launcher exits without waiting, and return immediately.
Change: restart-dd-controller-async.ps1 now uses a fast pid-file stop/start path and no longer calls stop-dd-controller.ps1, Stop-ScheduledTask, global process scans, or readiness waits.
Change: restart_dd_controller_monitor.py now starts the new controller and returns without wait_ready(), so Feishu restart commands do not block while waiting for ready confirmation.
Change: dd_command_router.py treats hi/hello as onboarding identity messages and does not forward them to a default OpenCode session.
Change: feishu_long_connection_client.py suppresses progress reporting for hi/restart and uses a 2 second initial progress notification for real long tasks.
Follow-up: dd_controller_supervisor.py and opencode_server_supervisor.py now check existing pid files and exit without launching duplicates when the scheduled task is started again while the service child process is already running.
Validation: no remaining process.wait() in *supervisor.py; MaduoduoDDController and MaduoduoOpenCodeServer return to TaskState=Ready while services remain healthy; status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True with a single controller process.
Validation follow-up: py_compile passed; acceptance-smoke.py ok=true; bridge_health.py ok=true; duplicate scheduled-task starts did not create duplicate controller/server processes; both scheduled tasks report lastTaskResult=0.
```

## 2026-06-16

dd Feishu onboarding implementation started:

```text
Scope: dd-only Feishu onboarding and configuration management.
Change: added dd_onboarding.py plus dd_feishu_env.py, dd_feishu_state.py, onboarding_profile.py, onboarding_plan.py, identity_discovery.py, and onboarding_report.py.
Change: bridge_config.py now has a default config path, Feishu managed env name list, and load_config_with_sources() for source-aware diagnostics.
Change: DD Controller startup scripts and supervisor now support a default DD_BRIDGE_CONFIG path for the controller process.
Change: doctor.py, feishu_app_check.py, bridge_health.py, and acceptance-smoke.py now include onboarding state or no-side-effect onboarding checks.
Change: env.example now uses DD_BRIDGE_* names instead of stale OPENCLAW_BRIDGE_* names; config.onboarding.example.json added.
Boundary: onboarding is a dd-bridge subfunction only. It does not call feishu-bot-installer and does not manage OpenCode Server Feishu credentials.
Validation: initial dd_onboarding.py status command ran successfully and reported configured_unverified on the current machine.
```

dd Feishu onboarding documentation and guards follow-up:

```text
Scope: onboarding documentation, connection-state classification, and replacement safety.
Change: SKILL.md now documents dd_onboarding.py, profile names, state names, managed Feishu values, and safety boundaries.
Change: references/feishu-open-platform.md, references/windows.md, and references/feishu-troubleshooting.md now point setup, migration, and troubleshooting through dd onboarding.
Change: dd_feishu_state.py now treats connected status plus a live feishu_long_connection_client.py process as connected, instead of failing to configured_unverified solely because status.json is old.
Change: env set now requires --confirm-replace-feishu-bot when changing the effective FEISHU_APP_ID, including values currently coming from Windows user environment variables.
Validation: py_compile passed for changed onboarding modules; dd_onboarding.py status now reports connected; replacement guard blocks FEISHU_APP_ID change without confirmation; check-services, check-feishu, bridge_health.py, and acceptance-smoke.py are ok=true.
```

Controller scheduled task updated for onboarding config:

```text
Scope: Windows MaduoduoDDController scheduled task and runtime status visibility.
Change: feishu_long_connection_client.py now writes runtime_config.config_path from DD_BRIDGE_CONFIG into status.json.
Change: status-dd-controller.ps1 now displays ConfigPath from status.json.
Action: stopped the existing controller, reinstalled MaduoduoDDController with -ConfigPath C:\Users\zjywa\.config\opencode\dd-bridge\config.json, and started the scheduled task.
Validation: status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True, ConfigPath populated, and StatusAgeSeconds fresh; dd_onboarding.py status reports connected; bridge_health.py ok=true; acceptance-smoke.py ok=true.
```

dd onboarding product polish:

```text
Scope: onboarding CLI usability and restart acceptance.
Change: env set now supports --json-file for batch Feishu values and returns structured JSON errors for invalid inline --json instead of a Python traceback.
Change: templates/feishu-env-values.example.json added as the batch input example.
Change: discover-identity now supports --source events and --source status, and can parse both line-delimited event logs and whole JSON files.
Change: report now supports --output-dir and writes timestamped Markdown reports.
Change: restart-acceptance.md now includes dd_onboarding.py status/env validate/check-services and requires ConfigPath verification.
Validation: py_compile passed; --json-file dry-run triggers replacement guard as expected; invalid inline --json returns structured error; discover-identity --source events/status works; report --output-dir writes a Markdown file; acceptance-smoke.py ok=true.
```

dd onboarding service observability and config skeleton:

```text
Scope: onboarding check-services and private config initialization.
Change: dd_onboarding.py check-services now reports controller_runtime.status_path, controller_runtime.config_path, supervisor_process_count, controller_process_count, and supervisor_has_config_arg.
Change: dd_onboarding.py env init-config added. It is dry-run by default and can create the private config skeleton with --write; existing files require --force to overwrite.
Change: SKILL.md, references/feishu-open-platform.md, and references/windows.md now mention env init-config.
Validation: py_compile passed; env init-config dry-run returned the expected private config template; check-services reports config_path=C:\Users\zjywa\.config\opencode\dd-bridge\config.json and supervisor_has_config_arg=true; acceptance-smoke.py ok=true.
```

dd onboarding bootstrap and report runtime details:

```text
Scope: onboarding migration import and reporting.
Change: onboarding_report.py now includes Service Runtime with check-services status, controller task state, controller config path, supervisor --config visibility, and OpenCode Server API availability.
Change: dd_onboarding.py env bootstrap added. It combines env init-config and env set --json-file into one dry-run/write flow, preserving --force and --confirm-replace-feishu-bot protections.
Change: SKILL.md, references/feishu-open-platform.md, and references/windows.md now document env bootstrap.
Validation: py_compile passed; env bootstrap --json-file templates/feishu-env-values.example.json dry-run preserved FEISHU_APP_ID replacement guard; report --profile migrated_dd_feishu_bot includes Service Runtime; check-services ok=true; acceptance-smoke.py ok=true.
```

dd configure-bot shortcut and hi-based identity fill:

```text
Scope: direct dd Feishu bot configuration flow.
Change: dd_onboarding.py env commands --app-id added to print Windows PowerShell and macOS launchctl commands for App ID/App Secret setup without exposing the real secret.
Change: dd_onboarding.py env configure-bot --app-id --app-secret --write added. It writes App ID/App Secret, clears stale Feishu verification/encryption/allowlist variables, and updates the dd config file.
Change: dd_onboarding.py env wait-hi --write added. It waits for the user to send hi in Feishu, reads the long-connection event log, extracts open_id/chat_id, and fills allowlist values.
Change: SKILL.md and references/feishu-open-platform.md now define the behavior when the user says 配置飞书机器人.
Validation: py_compile passed; env commands outputs Windows/macOS commands; wait-hi timeout path returns structured JSON.
```

dd Feishu bot configuration UX and long-connection publishing lesson:

```text
Scope: skill instructions and troubleshooting docs.
Issue: the phrase 配置飞书机器人 led directly to command execution guidance, which was not friendly enough and skipped the user's setup context. During replacement, App ID/App Secret, token acquisition, local send-test, allowlist, and controller health were all valid, but inbound messages still did not arrive until Feishu Open Platform long connection was revalidated and a new app version was published.
Change: SKILL.md now requires asking a short diagnostic question first: first-time bot, existing bot, migrated dd bot, or replacement bot; whether App ID/App Secret already exist; and whether long connection has been validated and published. It also requires inbound verification through events.log, not send-test alone.
Change: references/feishu-open-platform.md now documents the question-first flow and distinguishes outbound send-test from inbound im.message.receive_v1 delivery.
Change: references/feishu-troubleshooting.md now records the long-connection revalidation plus new-version publishing fix for the send-test-ok-but-no-inbound-events case.
Validation: documentation-only update; no runtime code changed.
```

dd Feishu bot credential input UX follow-up:

```text
Scope: skill instructions and onboarding documentation.
Issue: after identifying the scenario as replacing a Feishu bot, the assistant still asked the user to paste App ID/App Secret directly. This was not friendly enough because some users prefer not to put App Secret in chat.
Change: SKILL.md now requires asking whether the user wants to provide credentials in plaintext for assistant-side configuration or use a local Shell/PowerShell command. It also requires showing the command template before asking for the secret.
Change: references/feishu-open-platform.md now includes the two credential input methods and the copy-ready configure-bot command template.
Validation: documentation-only update; no runtime code changed.
```

dd Feishu bot PowerShell credential template correction:

```text
Scope: skill instructions and onboarding documentation.
Issue: the Shell/PowerShell option incorrectly showed the dd_onboarding.py configure-bot command. The intended command-line mode is for the user to set Windows user-level Feishu environment variables directly in PowerShell without pasting App Secret into chat.
Change: SKILL.md and references/feishu-open-platform.md now show [Environment]::SetEnvironmentVariable templates for FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_EVENT_ENCRYPTION_ENABLED, FEISHU_VERIFY_SIGNATURE, and clearing stale FEISHU_VERIFICATION_TOKEN, FEISHU_ENCRYPT_KEY, FEISHU_ALLOWED_OPEN_IDS, FEISHU_ALLOWED_CHAT_IDS.
Validation: documentation-only update; no runtime code changed.
```

dd Feishu bot minimal PowerShell credential template:

```text
Scope: skill instructions and onboarding documentation.
Issue: the PowerShell option still exposed too many Feishu variables to the user. The desired UX is that the user only sets FEISHU_APP_ID and FEISHU_APP_SECRET; all other Feishu fields are cleared or filled by dd onboarding.
Change: SKILL.md and references/feishu-open-platform.md now show only two PowerShell commands for FEISHU_APP_ID and FEISHU_APP_SECRET. Verification token, encrypt key, allowlists, event encryption, and signature verification are no longer part of the user-facing PowerShell template.
Validation: documentation-only update; no runtime code changed.
```

## 2026-06-15

Feishu direct connection hardening:

```text
Scope: DD Controller startup and Feishu long-connection runtime.
Issue: Windows user proxy was enabled as 127.0.0.1:7897; when that local proxy was not running, the controller failed to connect to open.feishu.cn with ProxyError / WinError 10061, so mobile Feishu commands received no reply.
Change: dd_controller_supervisor.py, start-dd-controller.ps1, and feishu_long_connection_client.py now clear proxy environment variables for the controller process and set NO_PROXY/no_proxy for open.feishu.cn, .feishu.cn, open.larksuite.com, and .larksuite.com.
Validation: py_compile passed for modified Python files; controller restarted through MaduoduoDDController scheduled task; status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True, RuntimeAllowSend=True; bridge_health.py ok=true; acceptance-smoke.py ok=true; no new ProxyError/127.0.0.1:7897/WinError 10061 entries after restart.
```

Legacy entrypoint cleanup:

```text
Scope: documentation and runtime cache cleanup only.
Removed stale gateway current-service references.
Removed non-current callback entrypoint as active product architecture.
Kept OpenCode Server API http://127.0.0.1:4096 because it is the active local API for strict /dd new and native /dd compact.
Deleted scripts/__pycache__ runtime cache.
Validation: gateway/callback residual searches clean; acceptance-smoke.py ok=true; bridge_health.py ok=true; status-dd-controller.ps1 HealthOk=True; status-opencode-server.ps1 HealthOk=True.
```

Requirements document convergence:

```text
File: E:\009-创意之家\DD-Bridge\dd-bridge-requirements.md
Removed non-current entrypoint, transition, and planning descriptions.
Kept only the current Feishu long-connection route, /dd command protocol, OpenCode CLI headless control route, OpenCode Server API compact/new behavior, Windows always-online requirements, risks, decisions, and acceptance criteria.
Validation: no matches for non-current callback/networking keywords or planning terms in the requirements document.
```

Skill documentation convergence:

```text
File: SKILL.md and references/*.md
Removed non-current adapter candidates, planning references, inactive entrypoint terminology, and non-actionable notes.
Deleted the separate planning checklist file.
Kept current Feishu long-connection route, /dd command protocol, OpenCode CLI headless control, OpenCode Server API new/compact behavior, Windows controller/server services, troubleshooting, security, and acceptance references.
Validation: dd-bridge skill docs have no matches for inactive callback/networking keywords, planning terms, inactive adapter candidates, or incorrect service-count wording; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Compatibility wording convergence:

```text
Files: SKILL.md, references/windows.md, references/restart-acceptance.md, references/troubleshooting-runtime.md, references/security-notes.md, references/feishu-open-platform.md, templates/service-setup.md
[Superseded compatibility evidence] Validated compatibility then stated Windows 10/11 x64, Windows PowerShell 5.1+, Python 3.12, OpenCode 1.14.48, Feishu long connection, OpenCode CLI headless, and local OpenCode Server API. Current Windows evidence is OpenCode 1.17.20; this entry does not define a minimum.
Service compatibility checks now use Running=True and HealthOk=True instead of requiring scheduled-task state Running or a visible supervisor process.
Security wording now says Feishu controls OpenCode sessions, not a direct shell bridge.
Validation: compatibility wording search clean; acceptance-smoke.py ok=true; bridge_health.py ok=true.
```

Installation notes update:

```text
File: SKILL.md
Added Installation Notes For A New Windows Computer under Platform Compatibility.
The section instructs assistants to install the skill as a Windows local-controller deployment, configure Feishu/OpenCode variables, install the two scheduled tasks, verify local health, verify Feishu commands, avoid migrating caches, and treat Running=True plus HealthOk=True as service health.
```

macOS compatibility implementation:

```text
Added platform_runtime.py for platform-aware state directory, status script selection, process checks, and service status.
Added scripts/macos launchd helpers for controller and OpenCode Server API install/start/stop/status/uninstall.
Added templates/macos LaunchAgent plist examples.
Updated acceptance-smoke.py, bridge_health.py, and dd_command_router.py to avoid Windows-only status checks on macOS.
Updated path_authorization.py to recognize POSIX paths and macOS-sensitive locations.
Added references/macos.md and references/macos-acceptance.md.
Updated SKILL.md with macOS installation notes and compatibility status.
Note: final macOS validation still requires running on a real Mac.

macOS compatibility follow-up:

Updated acceptance-smoke.py so fresh installs pass when optional default session/model state files do not exist yet. Updated macOS LaunchAgent install support to include DD_BRIDGE_CONFIG in the controller plist, defaulting to ~/.config/opencode/dd-bridge/config.json, and documented that macOS launchd should use a private config file with literal Feishu credentials or explicit LaunchAgent environment variables.
```

## 2026-06-14

Runtime milestone: two background services completed.

Current services:

```text
MaduoduoDDController
-> pythonw.exe dd_controller_supervisor.py
-> python.exe -B feishu_long_connection_client.py

MaduoduoOpenCodeServer
-> pythonw.exe opencode_server_supervisor.py
-> opencode.exe serve --port 4096 --hostname 127.0.0.1
```

Validated state:

```text
/dd status: Controller / Server API online, task=Running
acceptance-smoke.py: ok=true
bridge_health.py: ok=true
[Historical version evidence, superseded] OpenCode Server API: http://127.0.0.1:4096, version 1.14.48
opencode models: 10 models available
foreground cmd windows: no longer required for current runtime
```

Operational output fixes:

```text
status-dd-controller.ps1: default output now shows status.json summary fields without dumping full JSON.
status-dd-controller.ps1 -RawStatus: still prints full status.json when explicitly requested.
Verified with acceptance-smoke.py ok=true and bridge_health.py ok=true.
```

Skill documentation update:

```text
SKILL.md: added platform compatibility, validated runtime baseline, operational status-script guardrails, and smoke/health validation workflow.
command-protocol.md: active command list now includes /dd compact and /dd <index> compact forms.
runtime references: kept current command protocol, troubleshooting, restart acceptance, security notes, and maintenance log.
```

Legacy cleanup:

```text
Removed non-current inbound transport materials, send-only bot test, generic command router shim, and probe scripts.
Removed non-current process absence checks from acceptance-smoke.py and bridge_health.py.
Trimmed config and doctor checks to current Feishu long-connection, OpenCode CLI, Server API, and supervisor runtime.
```

Functional milestones:

```text
/dd new: strict empty session through Server API
/dd 1 compact: native Server API summarize
/dd 1 models <model>: scoped CLI headless model override
/dd status: Feishu status card
compact result: Feishu compact card
bridge_health.py: supervisor/process/pid/log/state/model checks
acceptance-smoke.py: no-side-effect runtime smoke check
```

Backup milestone:

```text
Backup path: D:\Maduoduo-workspace\skill-backup-manager\20260614v1
Main skills: 15
Agents skills: 4
Total skills: 19
opencode.json: verified
AGENTS.md: verified
Runtime cache files excluded: 1747
```

Known remaining work:

```text
1. Perform real Windows restart acceptance using references/restart-acceptance.md.
2. Keep /dd pending fail-closed until OpenCode exposes a reliable pending/approval source.
3. Continue Feishu card visual refinements if needed.
4. Keep the skill lean; do not reintroduce non-long-connection inbound transport materials unless started as a separate project.
```

Restart acceptance update:

```text
2026-06-14: Windows reboot completed and local acceptance passed.
acceptance-smoke.py: ok=true
bridge_health.py: ok=true
MaduoduoDDController: Running, HealthOk=True, connected=True
[Historical version evidence, superseded] MaduoduoOpenCodeServer: Running, HealthOk=True, Server API http://127.0.0.1:4096, version 1.14.48
Remaining: Feishu-side /dd status, /dd ls, /dd new 重启验收, /dd 1 compact checks from user client.
```

Compact timeout update (superseded; historical values below are non-normative):

```text
Observed Feishu command: /dd 1 compact
Observed result: timed out
Observed elapsed_seconds: 134
Likely timeout source: Server API summarize request, not Feishu whole-event hard timeout
Previous timeout baseline: OPENCODE_SERVER_TIMEOUT_SECONDS=120, DD_BRIDGE_EVENT_TIMEOUT_SECONDS=300
Updated recommended local baseline: OPENCODE_SERVER_TIMEOUT_SECONDS=360, DD_BRIDGE_EVENT_TIMEOUT_SECONDS=540
Rationale: compact performs pre-export, Server API summarize, post-export, and Feishu reply delivery; the event timeout should be higher than the Server API timeout.
Runtime change applied: user-level environment variables set and MaduoduoDDController restarted with RuntimeAllowSend=True.
```

CLI task timeout update (superseded; historical values below are non-normative):

```text
Observed Feishu task: 整体检查 bridge 技能目标，还有哪些功能需要补充完善
Observed result: Command 'opencode run --session ...' timed out after 120 seconds
Likely timeout source: CLI headless adapter timeout, not Server API compact timeout
Previous CLI adapter timeout baseline: unset, default 120 seconds
Updated recommended local baseline: OPENCODE_ADAPTER_TIMEOUT_SECONDS=360, DD_BRIDGE_EVENT_TIMEOUT_SECONDS=540
Compact baseline: OPENCODE_SERVER_TIMEOUT_SECONDS=360
Rationale: ordinary `/dd <index> <task>` calls `opencode run --session`; long read/check tasks need up to 6 minutes, and the Feishu event hard timeout needs extra headroom for export and reply delivery.
Runtime change applied: user-level environment variables set and MaduoduoDDController restarted with RuntimeAllowSend=True.
```

Compact 6-minute timeout update (superseded; current defaults are adapter 3600/minimum 3600, Server 3600, event 3600/minimum 900):

```text
Requested change: set compact Server API summarize timeout to 6 minutes.
Updated compact baseline: OPENCODE_SERVER_TIMEOUT_SECONDS=360
Current ordinary CLI task baseline: OPENCODE_ADAPTER_TIMEOUT_SECONDS=360
Updated Feishu event hard timeout: DD_BRIDGE_EVENT_TIMEOUT_SECONDS=540
Rationale: compact and ordinary tasks may each run for up to 6 minutes; Feishu event hard timeout needs extra headroom for export, report generation, and reply delivery.
Runtime change applied: user-level environment variables set and MaduoduoDDController restarted with RuntimeAllowSend=True.
```

Controller restart command fix:

```text
Observed Feishu text: 重启控制器
Root cause: ordinary non-slash text was routed to the current default Session, so the controller executed `opencode run --session ... 重启控制器` instead of handling it as a local controller operation.
Fix: feishu_long_connection_client.py now intercepts restart-controller text before default-session routing.
Completion condition: restart_dd_controller_monitor.py stops the old controller PID, starts a detached controller process, polls pid/status.json, and only reports success when PID changed and Running=True, HealthOk=True, Connected=True with fresh status.
State cleanup: controller startup sets processing=False so stale in-flight events do not survive a restart.
Validation: direct monitor restart succeeded; status-dd-controller.ps1 shows Running=True, HealthOk=True, Connected=True, Processing=False; acceptance-smoke.py ok=true; bridge_health.py ok=true.
Timeout policy: no runtime time-limit increase was required for this fix; current status shows RuntimeEventTimeoutSeconds=900 and RuntimeAdapterTimeoutSeconds=3600.
```

Path authorization card-action bridge:

```text
Implemented headless path authorization preflight for Feishu-controlled OpenCode runs.
New module: scripts/path_authorization.py
Client changes: feishu_long_connection_client.py now registers card.action.trigger through register_p2_card_action_trigger and intercepts Windows paths before route()/opencode run.
Card changes: feishu_cards.py now renders a 码多多路径授权 card with allow_read_once, copy_to_workspace, deny_access, and show_path_status buttons.
Behavior: tasks referencing Windows paths outside MADUODUO_WORKSPACE or allowed roots are paused and surfaced to Feishu instead of being silently sent to headless OpenCode.
Action callbacks: authorized card clicks update path_authorizations.json and continue the task asynchronously so the card callback can return quickly.
Safety: sensitive paths such as .ssh, AppData, .env, credentials, and token paths are not authorized or copied.
Runtime fix: feishu_long_connection_client.py writes dd-controller.pid on startup so status-dd-controller.ps1 can identify direct, scheduled, or monitor-started controller processes consistently.
Validation: py_compile passed for feishu_long_connection_client.py, feishu_cards.py, path_authorization.py, and restart_dd_controller_monitor.py; local path preflight/card generation passed; restart monitor loaded new code; acceptance-smoke.py ok=true; bridge_health.py ok=true.
Remaining live check: Feishu card.action.trigger requires an actual button click from Feishu to confirm platform callback delivery end-to-end.
```

Rollover operation optimization:

```text
Date: 2026-07-06
Validated live route: /dd 1 rollover rollover-smoke-router-20260706
Source session: ses_0c91cfb74ffeI1igdRodLJwBVo
New session: ses_0c91b192cffetPemQiui4ED1A7
Marker: ROLLOVER_CHECK_20260706
Result: ok=true, action=rollover_session, handoff_attempt.ok=true, seed_attempt.ok=true, set_default_session=true
Directory: /Users/micheal/Desktop/report
DB path: /Users/micheal/.local/share/opencode/opencode.db
DB validation: old session part marker hits=3; new session part marker hits=2; new session export contains marker=true
Operational lesson: validate normal rollover through the /dd command router so live runtime_config enables CLI headless sending. Direct OpenCodeCliAdapter() calls without allow_send/runtime config can fail with "CLI send is disabled" and should not be treated as production rollover failure.
Documentation updated: SKILL.md rollover SOP and references/command-protocol.md acceptance criteria.
```

Workspace root portability and authorization consistency:

```text
Date: 2026-09-08
Issue: the Windows workspace fallback and image-delivery regression used a host-specific D:\HK\Maduoduo-workspace path. DD_BRIDGE_ALLOWED_PATH_ROOTS also split on both semicolon and colon, which broke Windows drive-letter paths, while /dd file cached allowed roots at module import.
Change: MADUODUO_WORKSPACE remains the explicit workspace setting and must be absolute; the no-config Windows/macOS fallback is now the user's Maduoduo-workspace directory. Extra allowed roots use os.pathsep and must be absolute. /dd file now computes roots for each request. The image-delivery regression uses an isolated temporary workspace.
Runtime compatibility: the current Windows host keeps D:\HK\Maduoduo-workspace through its existing user-level MADUODUO_WORKSPACE value; no host path remains in production code or current platform documentation.
Validation: path authorization regression, image delivery regression, py_compile, git diff --check, acceptance-smoke.py, and controller health/restart checks.
```

Managed model scope:

```text
Date: 2026-09-08
Issue: short model fragments were matched against every model returned by opencode models, so a user-managed deepseek model conflicted with unrelated provider catalogs.
Change: bridge.managed_model_prefixes / DD_BRIDGE_MANAGED_MODEL_PREFIXES limits model listing and fragment/full-ID selection. A configured prefix set that matches no available models fails closed, and an explicit model outside that scope is rejected.
Validation: managed model selection regression covers scoped fragment selection, out-of-scope explicit rejection, invalid-scope fail-closed behavior, and unscoped explicit compatibility.
```
