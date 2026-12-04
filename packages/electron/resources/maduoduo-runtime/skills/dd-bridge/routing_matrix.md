# Routing Matrix / 路由矩阵

在根 `SKILL.md` 已选择 dd-bridge 作为入口后使用本矩阵。命令语义唯一以 `references/command-protocol.md` 为准；本矩阵只选择领域和 closure。优先选择已验证的自动路线，明确标注 experimental/manual/planned fallback，且绝不暴露 secrets 或直接修改生产配置。

## Core Routes

| User intent | Domain | Route | Execution boundary | Closure check |
|---|---|---|---|---|
| Full skill orchestration | DD-Controller | DD-Controller → DD-Feishu → DD-Platform | automatic when inputs and route exist; otherwise human-assisted/planned | `acceptance-smoke.py` + `bridge_health.py` |
| `/dd` command dispatch | DD-Controller | DD-Feishu receives → DD-Controller routes → adapter executes | automatic for recognized commands | Command result returned to Feishu |
| Natural-language control | DD-Controller | DD-Feishu receives → DD-Controller resolves default session → adapter executes | automatic when default session exists | Task result or help text returned |
| Session listing/status | DD-Controller | Controlled workspaces → parallel metadata discovery → stable-ID dedupe → updated-time sort → scoped snapshot → DD-Feishu | automatic | `/dd ls` or `/dd status` card reply |
| Task send to session | DD-Controller | `OpenCodeCliAdapter` → `auto` 优先 `POST /session/:id/prompt_async`（Server 健康时），否则降级 `opencode run --session` → `opencode export` | automatic | Export shows finish status and token usage |
| Permission approval | DD-Controller → DD-Feishu | Server 执行触发权限请求 → `server_permission.py` 审批状态 → 飞书审批卡片 → `POST /permission/:requestID/reply` | automatic when `card.action.trigger` 已验证；否则 fail-closed 拒绝 | 卡片回调在 `events.log` 出现；任务继续或 blocked |
| Empty session creation | DD-Controller | `POST /session` via fixed OpenCode Server API | automatic when Server and directory checks pass; otherwise fail-closed | Stable session ID appears in `/dd ls` |
| Session compact | DD-Controller | `POST /session/:id/summarize` via OpenCode Server API | automatic when Server API available | Before/after token comparison |
| Session rollover | DD-Controller | Send handoff prompt → create new session → seed with summary | automatic for execution; human-assisted for review | Handoff non-empty; new session seeded and default |
| Model override | DD-Controller | Match model → store override → `opencode run --model` | automatic | Model appears in `/dd cur` and `/dd ls full` |
| Context risk check | DD-Controller | Read `opencode export` token usage → label risk | automatic | `/dd hot` or `/dd risk` reply |
| File delivery | DD-Controller | Path allowlist check → Feishu upload via `im:resource` | automatic when path allowed | File delivered to Feishu chat |
| Feishu message ingestion | DD-Feishu | Long connection → auth check → command extraction | automatic | Event in `events.log` |
| Feishu card rendering | DD-Feishu | Structured result → card template → send API | automatic | Card delivered to Feishu chat |
| Reaction acknowledgement | DD-Feishu | Native reaction API call on `message_id` | automatic; failures logged but non-blocking | Reaction appears on Feishu message |
| Onboarding: credential config | DD-Feishu | `dd_onboarding.py env configure-bot --write` | human-assisted | `tenant_access_token` success |
| Onboarding: identity discovery | DD-Feishu | `dd_onboarding.py env wait-hi --write` | human-assisted | `open_id` and `chat_id` populated |
| Service installation | DD-Platform | Platform-specific install script | human-assisted (requires root/sudo/admin) | Service starts at boot/login |
| Service health check | DD-Platform | Platform-specific status script + `bridge_health.py` | automatic | Process running and health OK |
| Service restart | DD-Platform | Platform-specific restart script | automatic; async by default | Health check after restart |
| Log rotation | DD-Platform | Platform-specific rotation script | automatic | Logs rotated, service unaffected |
| Runtime smoke test | DD-Platform | `acceptance-smoke.py` (no-side-effect) | automatic | `ok=true` |

## Decision Rules

- Route all Feishu message intake through DD-Feishu long connection; do not use webhook-only or polling-based alternatives.
- Route all session operations through DD-Controller adapters; do not call `opencode` CLI directly from message handlers.
- Route all service lifecycle operations through DD-Platform scripts; do not manually manage processes.
- Use the fixed OpenCode Server API as the preferred task-send route (`auto`); it does not require the target session to be open in TUI, and enables permission approval. Fall back to CLI headless (`opencode run --session`) when Server health check fails or `DD_BRIDGE_SERVER_EXECUTION=cli`.
- Use the fixed OpenCode Server API for strict empty session creation and native compact. `/dd new` fails closed when unavailable; compact may return rollover or local TUI guidance.
- Permission approval is request-bound and single-use; sensitive paths and TTL expiry fail closed. Card actions are declared available only after live `card.action.trigger` callback evidence.
- Do not auto-forward naked `/compact`, `/module`, or other non-`/dd` slash commands.
- Do not claim text injection as TUI internal command execution.
- Keep replies concise and mobile-friendly.
- `/dd ls` queries only configured workspaces, performs no export, deduplicates by stable session ID, sorts once by `updated_at_ms`, and returns the latest 10.
- Redact secrets in all output: App Secret, Verification Token, Encrypt Key, tenant access tokens, OpenCode Server passwords, long-connection tickets.

## Platform-Specific Routes

| Platform | Service install | Service status | Service restart |
|---|---|---|---|
| Windows | `scripts/windows/install-dd-controller-scheduled-task.ps1` / `scripts/windows/install-opencode-server-scheduled-task.ps1` | `scripts/windows/status-dd-controller.ps1` / `scripts/windows/status-opencode-server.ps1` | `scripts/windows/restart-dd-controller-async.ps1` |
| macOS | `scripts/macos/install-dd-controller-launchagent.sh` / `scripts/macos/install-opencode-server-launchagent.sh` | `scripts/macos/status-dd-controller.sh` / `scripts/macos/status-opencode-server.sh` | `scripts/macos/restart-dd-controller-async.sh` |
| Linux | `scripts/linux/install-dd-controller-systemd.sh` / `scripts/linux/install-opencode-server-systemd.sh` | `scripts/linux/status-dd-controller.sh` / `scripts/linux/status-opencode-server.sh` | `scripts/linux/restart-dd-controller-async.sh` |

## Closure Checks

| Route family | Closure checks |
|---|---|
| Controller health | `python3 -B scripts/acceptance-smoke.py` + `python3 -B scripts/bridge_health.py` + fresh heartbeat/status timestamp |
| Service status | Platform-specific status script + process check + health endpoint |
| Feishu delivery | User confirms receiving `/dd ls` or `/dd status` reply in Feishu |
| Onboarding complete | `dd_onboarding.py status` shows `connected` state |
| Command protocol change | Review against `references/command-protocol.md` |
| Runtime change | `acceptance-smoke.py` + `bridge_health.py` before declaring healthy |
| Maintenance | Update `references/maintenance-log.md` after validated changes |

For detailed rules, read `references/architecture.md`, `references/command-protocol.md`, `references/security-notes.md`, `references/troubleshooting-runtime.md`, and platform-specific references.
