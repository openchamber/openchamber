# Hooks

## Ownership

This folder owns OpenChamber's user-defined hooks: definitions, fingerprint approvals, the event catalogue, the server-side command runner, the OpenCode plugin source and the authenticated callback route. `packages/ui/src/components/sections/hooks/HooksPage.tsx` is the Settings page and `packages/ui/src/lib/hooks.ts` its API client.

- `events.ts` owns the hook shape, event catalogue, validation, fingerprints and matcher targets.
- `runtime.ts` owns definitions in `<data dir>/hooks.json` and `.openchamber/project.json` (`hooks` key, written through `../projects`), approval records in `<data dir>/hook-approvals.json`, and resolving the effective approved hooks for a session directory.
- `runner.ts` runs matching commands with the event JSON on stdin and merges their exit codes and JSON decisions.
- `result-notice.ts` validates the optional public outcome at command, callback and plugin boundaries. `plugin-prompt-context.ts` matches Stop to the submitted user message and emits timeline notices.
- `read-scope.ts` checks whether a single, unchanged tool call qualifies for a session read grant. `plugin-consent.ts` owns the form and the in-memory grants for both plugin installations.
- `plugin.ts` materializes the managed OpenCode plugin (`hooks/openchamber-hooks`) and exports the setup code embedded in the external local plugin bridge (`../opencode/external-plugin-bridge.ts`); `plugin-helpers.ts` holds the embedded runtime helpers and `plugin-contract.ts` the shared id/route/timeout constants.
- `server.ts` shares one runtime between the authenticated agent callback during bootstrap and the Settings endpoints behind the UI access checks.
- `routes.ts` serves `GET/PUT /api/hooks` for Settings and `POST /api/openchamber/hooks/event` for plugins.

## Invariants

- **Only approved, enabled hooks can spawn.** `resolveEffectiveHooks` includes a hook only when `enabled` is true and the approval record for its scope stores the current fingerprint. It never treats a missing, unreadable or invalid approvals file as approval.
- **Approval is per scope and per fingerprint.** The fingerprint is SHA-256 over a versioned JSON array of `id`, `name`, `event`, `matcher`, `command`, `timeoutMs` and `enabled`, so changing any field — including toggling `enabled` — requires new approval. Global approvals live under `global`; project approvals live under `projects[<canonical project directory>]` (`realpath`, falling back to `resolve`), never inside the repository. A project hook with the same id and content as a global hook is not approved by the global approval.
- **Settings writes approve only named hooks.** Each valid scope returned by `GET /api/hooks` includes a `revision` derived from its canonical project key (null for User), ordered definitions and approval fingerprints. `PUT /api/hooks` takes `{ revision, hooks, approveIds? }`. The server compares the selected revision inside the mutation queue, inside the project write lock for project entries. A missing or stale revision returns `409 hooks_conflict` without changing either file. Refresh the scope before retrying. The queue serializes clients of the same server. An external editor does not share the lock and can still race the final filesystem replacement. Definitions are replaced as a whole list for the selected scope; approval records are created only for ids listed in `approveIds` (which must exist in the submitted list), and removed for ids no longer in the list. Saving or toggling a hook in Settings sends its id; editing externally does not. Definitions are written before approvals, so a failed definition write leaves approvals untouched; if the approval write fails, the definition can already be saved. Only a stored matching fingerprint counts. Settings reloads the actual state after an error.
- **Read failure is not empty success.** An unreadable or malformed global definitions file, project hooks value, shared project file or approvals file is reported as `status: 'invalid'` by the read routes and refuses writes with `409` without changing the file. Storage errors keep their own codes (`global_hooks_invalid`, `global_hooks_unreadable`, `project_hooks_invalid`, `project_config_invalid`, `project_checkout_missing`, `project_id_unsupported`, `approvals_invalid`, `approvals_unreadable`). Unknown top-level fields of both data files survive rewrites; files are replaced through a temporary sibling under a per-runtime mutation queue.
- **Execution fails closed.** If the approvals file cannot be read, no hook runs. If global definitions are invalid, global hooks are skipped; if a project's file or hooks are invalid, that project's hooks are skipped; the other valid scope still runs. A project lookup exception or an unexpected callback failure answers `500` rather than `{ ran: 0 }`, and the plugin fails closed for blocking events when a configured callback times out, cannot be reached or answers non-2xx.
- **Definitions stay prototype-safe.** Hook lists, approval maps and serialized maps rebuild entries with `Object.defineProperty`, so ids such as `__proto__` remain ordinary keys (ids must match `^[A-Za-z0-9._-]{1,80}$`).
- **Validation lives at the boundary.** A scope holds at most 100 hooks; ids are unique; names are 1–120 trimmed characters; commands are 1–20,000 trimmed characters; matchers are at most 500 characters and, when non-empty, compile as a JavaScript `RegExp`; timeouts are integers from 1000 to 300,000 ms (default 60,000); events must be in the catalogue. Stored definitions may omit `matcher`, `timeoutMs` and `enabled` (defaults `""`, 60,000 and true); a wrong present type or value is invalid.
- **Matchers test one target per event.** An empty matcher matches everything; otherwise the regex is tested without flags against: the agent id (`UserPromptSubmit`, `SessionStart`, `SubagentStart`), tool name (`PreToolUse`, `PostToolUse`), permission action (`PermissionRequest`), `providerID/modelID` (`PreCompact`, `ModelRequest`, `ModelResolve`), interrupt reason (`Interrupt`), or the empty string (`SessionEnd`, `Stop`). Invalid stored regexes never match.
- **Commands run one at a time in scope order** (global hooks, then project hooks of the owning project), with the project root as cwd. A session inside a registered subproject uses that project's root, a linked worktree whose hooks come from its primary project runs in the worktree's top-level checkout (including a worktree nested inside the primary checkout), and a session no registered project owns uses its own directory. Project ownership and the working directory use one strict Git probe. An unreadable repository or project registry fails the callback. A real non-Git directory still uses its direct owner. If there are no project approvals and no enabled, approved user hooks, dispatch skips project and repository lookups. The shell inherits the server environment plus `OPENCHAMBER_HOOK_EVENT`, `OPENCHAMBER_HOOK_ID` and `OPENCHAMBER_HOOK_NAME`, spawns detached on POSIX so timeouts can signal the whole process group, and on Windows uses `ComSpec` or `cmd.exe` with `/d /s /c` and `taskkill /T /F`. Server shutdown closes command admission and terminates active hook process trees. Output is capped at 64 KiB across stdout and stderr; overflow sets `outputTruncated` and is treated as a hook error, so blocking events fail closed instead of accepting a truncated decision. A timeout answers from the timer after killing the tree instead of waiting for `close`. A run has an overall budget of 840,000 ms (`HOOKS_RUN_BUDGET_MS`); each hook's timeout is clamped to the remaining budget. If the budget runs out before matching blocking hooks finish, `PreToolUse` and `UserPromptSubmit` return a block reason and `PermissionRequest` returns `deny`; observe-only events simply stop.
- **Blocking hooks fail closed.** Stdin is one JSON object with `hook_event_name`, `hook_id`, `hook_name`, `hook_scope`, `cwd`, `directory`, optional `session_id`, optional `input_incomplete: true`, and the event fields. Exit `0` continues; empty or whitespace-only stdout is valid and returns no decision. A JSON object on stdout may return decisions. For `UserPromptSubmit`, `PreToolUse` and `PermissionRequest`, exit `2` uses trimmed stderr, then a JSON reason, then `Blocked by hook "<name>"`. Other nonzero exits, spawn failures, timeouts, output overflow and invalid output also block or deny those events and stop later hooks. Observe-only events record errors and cannot block the action.
- **A command can report a non-blocking warning with exit `0` and `hookSpecificOutput.warning` (a non-empty string).** The runner records the diagnostic as an error outcome with `warning: true`; it still evaluates the ordinary decision, continues to later hooks when permitted, and never injects the warning into model context. A hard block or deny retains its ordinary behavior, and malformed output, timeout, spawn failure and nonzero exit retain their existing fail-closed behavior for blocking events. The timeline marks warning-only results as a warning (older clients see an error notice), while actual block, deny and unhandled failures keep their normal severity. Command authors should provide a short, safe description without credentials, raw command output or prompt content.
- **Decision shapes are event-specific.** `UserPromptSubmit` reads `decision: "block" | "deny"` + `reason` and `hookSpecificOutput.additionalContext` / `additionalContext`. `PreToolUse` reads `decision: "block" | "deny"` or `hookSpecificOutput.permissionDecision: "deny"` + `permissionDecisionReason`, defers `permissionDecision: "ask"` (and `decision: "ask"`) until the remaining guards finish, reads `hookSpecificOutput.updatedInput` / `updatedInput` (fed to later hooks), and collects `additionalContext` for the tool result. `SessionStart` and `SubagentStart` collect `additionalContext` without blocking. `PermissionRequest` reads `decision`/`hookSpecificOutput.permissionDecision` as `allow`, `ask`, `deny` (or `block` as `deny`) and `message`/`reason`; a message without a decision updates the message and leaves the current effect unchanged (or returns only a message when the caller supplied no `allow`/`ask` effect). Deny stops later hooks. Blocking tool/prompt hooks and blocking failures stop later hooks.
- **The callback route is authorized and never trusts its body.** `POST /api/openchamber/hooks/event` requires `agentToolRuntime.authorizeRequest` (same-machine socket and Bearer token) before any JSON parsing, and validates `{ event, directory, sessionID?, data?, inputIncomplete? }` where `directory` must be a non-empty absolute path; there is no fallback to the server process working directory; the JSON body limit is 2 MiB. When `inputIncomplete` is true, the runner resolves matching hooks first and blocks `UserPromptSubmit`/`PreToolUse` or denies `PermissionRequest` without running hooks only when at least one hook matches the event target; with no matching hook the operation proceeds unchanged. `/api/hooks` body parsing is listed in `../server-frame/common-request-middleware.ts`.
- **Plugins read definitions on every callback and bound their payloads.** The managed plugin and the external bridge setup always register the OpenCode hooks. Inactive instances and hooks without a callback return before reading or bounding event payloads, and inactive/no-callback instances do not consume shared lifecycle dedupe records. Actionable events await the callback and apply documented decisions; blocking events (`UserPromptSubmit`, `PreToolUse`, `PermissionRequest`) fail closed when a configured callback fails or times out, while an inactive callback (no credentials or no bridge connection) is a no-op. OpenCode loads plugins per location, and a subscribed global lifecycle event reaches every loaded instance; the shared `globalThis` event-id set reports each `session.created`, `session.deleted` and `session.execution.interrupted` event once per OpenCode process (two-minute window, bounded map). The callback timeout (900,000 ms) exceeds the server run budget by 60,000 ms so the server's fail-closed budget answer arrives first. The external setup is inactive in a managed OpenCode (`!process.env.OPENCHAMBER_AGENT_TOOL_URL`). No config reload is needed for hook definition or approval changes.
- **Payload limits preserve JSON types.** Large fields (`prompt`, `tool_input`, `resources`, results and metadata) are capped by UTF-8 byte size. A single bounded pass keeps values whose serialized JSON fits intact, including uneven fields, deep nesting and arrays over 1,000 items. Only oversized fields need truncation. Metadata and errors use a 64 KiB cap. Truncation, unserializable or circular values and throwing accessors set `inputIncomplete: true`. Observe-only hooks receive `input_incomplete: true` on stdin. The plugin ignores `updatedInput`, `additionalContext`, `allow` and `ask` from incomplete blocking input.
- **Context belongs to its original session.** UserPromptSubmit `additionalContext` is stored per session and message id in the shared `globalThis` map and injected from `ctx.session.hook("context")` as text parts on the existing user message in the model request only when that message id is the last delivered user message in the session's stored context; it never adds a second consecutive user message and never edits `event.prompt`. The entry stays available so later model steps and retries in the same turn receive the context again. Pending entries for older delivered user messages are discarded, a failed context lookup leaves the entry for the next request, and cancelled inbox entries and deleted sessions discard pending prompt context and reject late callbacks (bounded TTL tombstones). Interrupted or failed executions clear session and tool pending context but keep queued prompt entries, whose callbacks may still arrive. `PreToolUse` context travels with the completed tool call. `SessionStart` and `SubagentStart` share one first-step wait and one 64 KiB allowance per session. Shared context is capped at 512 KiB total with oldest-first eviction and TTL cleanup across plugin instances.

## Event mappings and limits (v1)

| Event | OpenCode integration | Blocking / matcher target | Limits |
| --- | --- | --- | --- |
| `UserPromptSubmit` | `ctx.session.hook("prompt")`; `additionalContext` via `ctx.session.hook("context")` | Experimental; blocking; agent id | Runs once at prompt admission, not before each model call. The prompt event has no typed agent, so the plugin reads it from `ctx.session.get` when present. If the agent is unavailable and an approved, enabled prompt hook needs an agent matcher, admission stops before any prompt command runs. OpenCode exposes no typed prompt-rejection API, so block relies on throwing from the prompt hook. `additionalContext` is queued per session and message id and injected as text parts on the existing user message in the model request only when that message id is the last delivered user message in stored context; later model steps and retries keep receiving it until a newer delivered user message supersedes it, older delivered pending entries are discarded and the persistent prompt is never modified. Resubmission replaces the queued entry for the same message id even when no new context is returned and supersedes older pending attempts; synthetic messages, shell messages, compaction and move controls skip it. |
| `PreToolUse` | `ctx.tool.hook("execute.before")`, `ctx.tool.hook("execute.after")` | Blocking; tool name | Runs immediately before the tool; throws on rejection, missing approval or runner failure. `updatedInput` replaces the whole tool input unless a guard sets `hookSpecificOutput.lockInput: true`. `additionalContext` is appended as text content to the completed tool result in `execute.after`. |
| `PostToolUse` | `ctx.tool.hook("execute.after")` | Observe only; tool name | Cannot change or undo the tool result. |
| `PermissionRequest` | `ctx.permission.hook("evaluate")` | Blocking; permission action | Runs only after configured rules produce `allow` or `ask`; an explicit rule `deny` skips hooks. An administrator limit that requires Ask, disallows the selected mode or is unreadable prevents a hook from granting an original `ask`. The plugin preserves `rule_effect: "ask"` if a mode already changed that rule to `allow`. A denial still wins. |
| `PreCompact` | `ctx.session.hook("compaction")` | Experimental; observe only; `provider/model` | Runs before OpenCode starts a compaction; cannot cancel it and receives only the message count. |
| `SessionStart` | `session.created` and `experimental.step` | Experimental; observe only; agent id | Every session created after subscription, including children. The first step waits up to 1,000 ms for pending context. |
| `SubagentStart` | `session.created` with `parentID`, `experimental.step` and `context` | Experimental; observe only; agent id | A second callback for child sessions. Requires a nonblank `sessionID` and a distinct nonblank `data.parent_id`. Uses the child's directory, approval scope, agent and session id. |
| `Interrupt` | `ctx.event.subscribe` `session.execution.interrupted` | Experimental; observe only; reason | Reasons are OpenCode's (`user`, `shutdown`, `superseded`, `inactivity`); asynchronous. |
| `SessionEnd` | `ctx.event.subscribe` `session.deleted` | Experimental; observe only; none | Fires on deletion, not archiving or other ways a session stops; asynchronous. |
| `Stop` | `ctx.session.hook("experimental.idle")` | Experimental; observe only; none | Skips interruption, failure and control-only work. Can recur after background work. A block request produces a warning. No hook message resumes the model. |
| `ModelRequest` | `ctx.session.hook("model.request")` | Experimental; observe only; `provider/model` | Sees session, agent, kind and model only; request headers and base URL are not sent to hooks and cannot be modified in v1. |
| `ModelResolve` | `ctx.session.hook("experimental.model.resolve")` | Experimental; observe only; `provider/model` | Sees the model before resolution changes; cannot redirect it in v1. |

## Timeline results

An approved command can add `hookSpecificOutput.notice` to its JSON response on
exit 0. A warning, failure, timeout or block takes precedence on that outcome.
Notices describe results only. They cannot grant permission, change a decision,
inject context or wake the session. Successful tool and model callbacks stay
quiet. The plugin writes a short compatibility label and structured outcomes to
`metadata.hookNotice`. Start, Stop and model observer notices enter history on a real step;
other notices use `resume: false`. The plugin filters them out of model requests.
It keeps free-form warning and rejection text, command output, input
and memory contents out of the timeline. The original decision and its reason
still go to the caller that enforces it.

`version` must equal `1`. The allowed `component` and `code` pairs are:

| Event | Component | Codes |
| --- | --- | --- |
| `SessionStart` | `guard`, `graph`, `child`, `hindsight` | `prepared`, `skipped` |
| `SessionStart` | `memory` | `prepared`, `checked`, `skipped` |
| `UserPromptSubmit` | `memory`, `hindsight` | `published`, `skipped` |
| `UserPromptSubmit` | `question` | `checked` |
| `PreToolUse` | `guard` | `checked`, `approval_required` |
| `PreToolUse` | `graph` | `prepared`, `skipped` |
| `PreCompact`, `Interrupt`, `SessionEnd` | `memory` | `checked`, `skipped` |
| `Stop` | `memory` | `no_auto_save` |
| `Stop` | `question` | `question_pending`, `question_clear` |
| `Stop` | `hindsight` | `usage`, `checking`, `unverified`, `skipped` |

Only `usage` carries additional fields. It requires `recall` (`start`, `late`,
`failed`, `missing`), the agent's documentation report `docs` (`updated`,
`current`, `not_applicable`, `missing`), and `memory` (`retained`, `no_change`,
`already_recorded`, `privacy`, `failed`, `missing`). `retained` can include the
latest confirmed public `topic`, at most 64 characters matching
`^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$`. Credential markers, runs of 25 alphanumeric
characters and runs of seven digits disqualify a topic. Keep secrets
out of hook names, IDs and topics. Unknown fields are discarded. An invalid
report leaves the ordinary execution status intact. A successful command alone
provides no evidence of a search, save or pending question.

The plugin tracks at most 1,000 prompt identities across sessions for up to one
hour. A new prompt replaces the candidate. Only an admitted prompt matching the
last stored `user` message can supply `message_id` at Stop. The context lookup
runs outside the idle handler's return path with a one-second deadline. Failure,
expiry, cancellation, interruption or deletion leaves the active ID out. A
queued prompt still awaiting admission belongs to the next execution and
survives failure or interruption of the previous one. A second Stop
can reuse it once when a later `synthetic` message has
`metadata.source: "local.hindsight-checks"` and `metadata.request` matches the
same user ID. This lets the adapter report `checking` and then the final result
without assigning an old request to unrelated background work.

The plugin reserves the pending notice before the lookup. If another step or
Stop takes its place, the old callback still runs the observers. The internal
`skipStopNotice` flag keeps that late result out of session metadata and history.
Eviction from the 64-session archive buffer alone leaves the live update intact.
Commands never receive this flag.

## Decisions

### Why approval follows a fingerprint instead of a hook id

Definitions are files a user, another tool or a sync can change. A stored id alone would let an edited command run without anyone approving the new command. Hashing every executable field makes any edit stale until Settings submits that hook again. Including `enabled` means toggling off then on still requires the Settings action that toggled it, so an external re-enable cannot run a previously disabled hook.

### Why project approvals live outside the repository

A checked-in `.openchamber/project.json` can be edited by anyone with repository write access. Storing its approvals under the machine's data directory keeps approval tied to this user and machine, and keying by canonical project directory keeps a renamed or copied project from inheriting approvals while a linked worktree continues to resolve to its owning project's hooks.

### Why the server runs commands instead of the plugin

The plugin only forwards events. Keeping definitions, approvals, cwd and execution in the server means the UI and plugin share one enforcement point, changes apply to the next callback without rewriting plugins or restarting OpenCode, and timeouts/process-tree kills use the same primitives as `../fs/exec-command.ts`. The plugin cannot accidentally run a hook definition the server considers unapproved or disabled.

### Why UserPromptSubmit context uses the model request hook

`prompt.text` is persisted as the user's message and shown in transcripts, so appending `additionalContext` there would attribute hook text to the user and change durable history. The OpenCode V2 `context` hook receives the model request after the prompt is promoted, and `ctx.session.context` exposes stored message ids, so the plugin can match the exact session and message id and append a text part to the existing user message in that request. Merging into the existing message avoids a second consecutive user message, which some providers reject. The entry is kept while that message id stays the last delivered user message, so later model steps and retries receive the context again; it is discarded when a newer user message is delivered or the session is deleted, and cancelled inbox items are tombstoned. Other sessions, blocked prompts and late responses cannot leak it into another turn; interrupted or failed executions keep queued prompt entries.

### Why blocking prompt submission uses a thrown error

`ctx.session.hook("prompt")` transforms an owned prompt draft and has no typed rejection in the pinned OpenCode release. Throwing is the only way to stop admission, so it is treated as an experimental blocking convention and limited to prompts submitted through `session.prompt`; future OpenCode changes could alter how thrown hook errors surface. If a typed refusal arrives, it should replace the throw without changing the stdin contract.

### Why blocking callback failures fail closed

A blocking hook's purpose is to stop an action. Treating a timeout, non-2xx answer or unreachable callback as "no decision" would let the exact action the hook guards through whenever the server is slow, overloaded or broken. The plugin therefore throws for `UserPromptSubmit` and `PreToolUse` and denies `PermissionRequest` when a configured callback fails; an inactive bridge (no connection file or credentials) stays a no-op so OpenCode without OpenChamber running is unaffected. Server-side, the runner stops at an overall 840,000 ms budget and answers with a block/deny before the plugin's 900,000 ms timeout, so cancellation cannot cut off a pending blocking decision.

### How PreToolUse asks for consent

The runner keeps `ask` inside `blocked` for older clients. Only a complete call with session and tool-call ids can receive `blocked.requiresApproval: true`. A later denial or failure always wins. The first ask supplies the reason. `hookSpecificOutput.lockInput: true` refuses replacement by that hook or any subsequent hook, even if a user could approve the replacement.

The managed and external plugins wait for an explicit decision with no deadline. The form summarizes the operation, target, agent's purpose and any specific guard reason. The session and form ID must match an answered request. A missing API, changed scope, interruption, dismissal, failed lookup or disconnected bridge blocks the call and cancels a pending form. The existing hook command and callback budgets end before the user decision starts.

Each call runs the guards again. A rejection or failure takes precedence. The runner hashes the working directory, matching hook fingerprints and all approval requests, including full reasons, into the policy identifier. The plugin keeps grants in memory per session, bridge owner, directory, actor, execution mode, tool and policy. It checks the target, call and owner again after notice delivery before applying input or remembering consent. A failed recheck blocks the call and drops the matching grant. Deleting the session, replacing the owner or restarting the plugin discards the corresponding grants.

- **Allow once** authorizes only the pending call. **Reject** blocks it.
- **Allow for this session** requires the value actually offered by the form. `session` matches both original and final inputs exactly. It remains available to other tools when the runner cannot verify a read. Unclassified shell commands, including writes and compound commands, get only the first two choices.
- `session-read` matches the verified operation and target. The server adds `blocked.readScope` only after exactly one guard has asked, with no input replacement. The description, command prefix and hook output cannot assign a scope. The plugin still compares the original input of each pending call before it proceeds. A reply using the old `session` value cannot grant a wider scope.

On POSIX, the runner recognizes a limited set of single-line commands. A GitHub PR grant covers explicit `owner/repo` PR reads, including comments and reviews. It can match another PR number or output filter. A GraphQL request must parse as one literal repository and pull request query with allowed fields. Workflow run status is a separate scope.

The `execute.before` event has no effective working directory when the session can switch machines. A registered `cd` tool, an unavailable tool list or a separate workspace disables session grants. A session grant requires a fixed location both when offered and when accepted, including for exact actions without a read binding. A workspace change during approval invalidates the answer even if the directory name stays the same. Project environment commands and target overrides such as `GIT_DIR`, `GIT_WORK_TREE`, `GIT_ICASE_PATHSPECS` and `GH_HOST` disable shell grants.

The plugin registers a shell creation check on first use, after project environment setup. When available, it checks the directory, environment and target again before the shell starts, including for one-time approvals of verified Git reads. The shell must keep the plugin's original `PATH`, `HOME` and `SHELL`. Shell creation has no call ID, so simultaneous calls with identical commands must all agree on the target. A new Git grant becomes available to other calls only after this check. Completion and session teardown release the checks.

A shared file grant covers existing source or documentation files under the real session directory. Searches stay exact because a pattern such as `*.ts` can also match credentials and hidden files. For exact file reads the plugin records the resolved target before asking, so a symlink cannot carry consent to another file. A missing file has no version and gets only a one-time option. If it appears while the form is open, the call fails. The tools still enforce their own access policies.

For local read scopes the runner sends two fingerprints in `readScope.binding`. The directory and checkout identities limit where the grant applies. The file identity and modification times, Git `HEAD` and tip, and relevant index entry identify the pending call. Both generated plugins embed `inspectLocalRead` from `read-scope.ts` to recheck these values after an answer and on reuse. The form omits the fingerprints.

Git status, diff and log each have their own scope. The hook working directory and session directory must match the canonical checkout root reported by `git -C ... rev-parse`, including when starting from a file's parent directory. A linked checkout must point to its own entry in the common Git directory and that entry must point back. A subdirectory that falls through to a parent repository cannot inherit its grant.

A Git path filter must name one eligible file after `--`. Only status can omit the path. Git can treat a file name as a directory prefix in the index or a previous revision. Status and diff check the index and `HEAD` for descendants. Log checks the reachable history for changes below that path. An ambiguous match, failed check, timeout or output overflow leaves the command available for explicit one-time approval only. Each Git probe has a 3 second timeout and a 64 KiB output limit, with optional locks, filesystem monitors and lazy fetching disabled.

The form reports an explicit working directory when supplied. It can fill in the session directory only when the location is fixed. Shell command details use a code block in the fallback description so both Markdown and JSON copies preserve punctuation.

The serialized scope must fit 8,000 characters. Common credential patterns, including access keys and authentication headers, block requests before a form is created. Keep secrets out of arguments and hook reasons. Direct form clients are trusted. Voice and toast text omit arguments and reasons. The shared UI translates the action and choices in forms with the `openchamber.hook-consent` marker and preserves the original draft identity. Shell requests keep the literal command and working directory in a closed disclosure. Older two-choice forms keep their original decision scope. When a bridge cannot supply a valid policy fingerprint, the plugin offers only rejection and a one-time grant and refuses a session reply.

### Why truncated callback fields keep their shape and flag incomplete input

Replacing a whole `tool_input` with `{ truncated: true, preview }` hides fields like `tool_input.command` from Codex-compatible hooks, so guards can fail open or crash when an input is large. Bounding strings and collections in place keeps the JSON types and keys hooks expect while still holding each callback field under the route's size limit. A bounded single-pass size check keeps every value that already fits byte-for-byte intact, including deeply nested objects and arrays over 1,000 items, and only pays for the truncating traversal when a value actually exceeds the budget; large payloads are not serialized repeatedly. Truncation is lossy by design: a hook cannot inspect bytes beyond the per-string cap, so the plugin also sets a top-level `inputIncomplete` flag whenever a field was truncated or could not be serialized, for observe-only events as well as blocking ones. The runner blocks `UserPromptSubmit`/`PreToolUse` and denies `PermissionRequest` from that flag without running matching hooks, but only when a hook actually matches; an unmatched event must not be broken by an oversized payload. Observe-only hooks still run and receive `input_incomplete: true` on stdin so their scripts can avoid trusting truncated data. The plugin also ignores decisions such as `updatedInput` or `allow`/`ask` if incomplete input somehow reaches a callback response.

### Why output overflow and invalid blocking stdout fail closed

A hook that prints a large JSON decision or stderr reason and exits `0` would otherwise look like a clean allow after truncation, bypassing the guard. `createExecOutput` reports `outputTruncated`, and the runner converts it into a hook error that blocks/denies blocking events and stops later hooks. For the same reason, non-empty stdout on exit `0` that is not a JSON object — malformed JSON, diagnostic log lines before a decision, or a JSON array/scalar — is a hook error: blocking events block/deny and stop later hooks instead of silently passing, while observe-only events record the error without blocking. Empty or whitespace-only stdout on exit `0` remains a valid no-decision result.

### Why SessionStart waits only at the first step

`session.created` arrives before the first model step and its hook runs asynchronously. Registering the pending promise in the shared map immediately lets the first `experimental.step` wait up to 1,000 ms for context that is already in flight. Once that step has passed (or the session is deleted/interrupted), a late response is marked abandoned and discarded instead of being delivered to a later turn, where it could be attached to the wrong user request. The first step also records that the session has already stepped even when no SessionStart request is pending, so a `session.created` that arrives afterwards is still observed but its context is discarded rather than queued for the next turn; sessions that existed before the plugin subscribed never wait on later prompts because there is no pending request to await. Shared cleanup and the 512 KiB total cap keep multiple plugin instances from leaking or retaining stale context, and the session-epoch map applies its 2,000-entry cap on every bump instead of waiting for the next prune.

### How child sessions receive context

The plugin requires a directory on the lifecycle event before claiming its ID. It skips dispatch when the location is missing rather than borrowing the directory of a different subscriber. Session cleanup still runs. Only the active installation consumes first-step context. The plugin deduplicates `session.created` before starting either callback. When `parentID` identifies a parent, the plugin sends `SubagentStart` alongside `SessionStart`. Both run concurrently. At the first `experimental.step`, available start notices enter the step directly. The existing `SessionStart` text remains a history message and has priority within the joint 64 KiB limit.

The plugin appends the child's separate `SubagentStart` text to the user message in the first model request only. Putting this text in `experimental.step.messages` would replay it after a tool call and copy it into a fork. The pending entry remains charged until `context` consumes it or the next step discards it. Eviction, deletion, interruption and failure release the text even if one callback is still running. Late responses cannot add notices or context.

### Why observe-only callbacks are fire-and-forget

`PostToolUse`, lifecycle, model and idle events cannot change the outcome, so waiting on a user command would add latency to tool calls or every model request and could stall OpenCode if the server is slow. Only `UserPromptSubmit`, `PreToolUse` and `PermissionRequest` await the callback because their result affects the operation.

### How Stop reports unsupported decisions

OpenCode offers no veto at `experimental.idle`. Exit `2`, `block`, `deny` or `continue: false` produces a fixed warning without the command's reason or stderr. Subsequent hooks still run. Questions that require a decision use `render.page` with `awaitAnswer: true`. `answerLater` remains independent of the current turn.

`resume: false` still puts a synthetic message in the inbox. A running session can promote it into a new model step, and a pending descendant message can hold a joined subagent report. Start events, model observers and `Stop` therefore keep their notices out of the inbox. The server records the latest `Stop` summary under `openchamberHookStop` through the serialized session metadata writer. It contains the session id, callback start time, count, severity, unsupported-decision flag and validated outcomes. Free-form reasons are omitted. When the summary exceeds 8 KiB the outcome list is dropped and the count remains available, as with older summaries. A slower result cannot replace a newer summary. The chat and side conversation show the localized summary only for the matching session's latest completed answer. The timestamp is for display and never indicates running state.

Model observer warnings and failures coalesce by session and event for the next natural step. The plugin retains these notices for at most 64 sessions and 30 minutes, clearing them on interruption, failure or deletion.

The next real first step can record the previous `Stop` details in history. The plugin retains at most one pending notice per session for 64 sessions, eligible for 30 minutes. Oversized notices drop the outcome list and clip the text. A callback that arrives after this step, interruption, eviction or a plugin restart cannot add an old detail row. If metadata storage fails the runtime logs a fixed warning; the plugin can still show the details on the next step. A failed plugin connection can only report the failure on a subsequent step. Model context, title, generation and compaction hooks filter these diagnostic messages.

A `Stop` command that has no work can return `{"hookSpecificOutput":{"skipped":true}}` with exit `0`. The callback counts these commands in `skipped` and excludes them from `ran` and `outcomes`. A skip alone creates no timeline notice. Warnings, vetoes and execution errors take precedence over the marker. Other events ignore the marker. Commands that report question state or memory outcomes can use the [v1 notice format](#timeline-results). OpenChamber does not edit installed commands.

### Why not send model request headers to hooks

`model.request` events carry live provider headers, including credentials. Mirroring the full event would hand secrets to every hook command and its logs; v1 exposes only non-secret routing fields.
