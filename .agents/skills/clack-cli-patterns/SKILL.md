---
name: clack-cli-patterns
description: Use when creating or modifying OpenChamber CLI commands, prompts, terminal output, non-TTY behavior, `--quiet`, or `--json` behavior.
license: MIT
compatibility: opencode
---

# Terminal CLI

Use `@clack/prompts` for interactive presentation in `packages/web/bin/`. Keep policy in the command.

## Mode Contract

Prompts can collect missing values. Validate resolved inputs and enforce policy before acting in every mode, including scripts that bypass prompts.

| Mode | Prompt | Output | Failure |
|---|---|---|---|
| Interactive TTY | Allowed when input is missing | Framed human output | Concise human error, non-zero exit |
| Fully specified flags | None required | Human output | Same policy and exit semantics |
| Non-TTY/piped | Never | Deterministic script-safe output | Non-zero without hanging |
| `--quiet` | Never | Essential result only | Concise error, non-zero exit |
| `--json` | Never | JSON only, including warnings/errors | JSON failure payload, non-zero exit |

Handle prompt cancellation with `isCancel` + `cancel(...)` and SIGINT with consistent exit semantics.

## Clack Primitive Standard

Frame a human flow with `intro`, `outro` or `cancel`. Use `log` for status and `note` for longer guidance. Reserve `box` for severe warnings so routine tips don't look urgent. Use `select`, `confirm`, `text` or `password` for missing input. For visible waits choose `spinner`, `progress` for known totals or `tasks` for multiple stages.

## Preferred Pattern

Presentation goes through `packages/web/bin/cli-output.ts`; validation never moves into it.

## Output Contracts by Mode

### `--quiet` contract

Keep script output compact and complete. List all active items including unhealthy ones, using stable fields such as `port 3000 pass:yes`. For actions show the essential result or error.

### `--json` contract (strict)

- Warnings/info should be represented in JSON fields (for example `status`, `messages`).

## Human UX Consistency

### Framing completeness

- If human flow uses `intro`, close with `outro` (or `outro('')` when you want structure without text).
- Avoid orphan frame/spinner artifacts (prefer `spinner.clear()` when a trailing spinner line is not wanted).
- If a structured summary section immediately follows a spinner, prefer `spinner.clear()` to avoid duplicate success lines.

### Progress feedback for visible operations

- For operations users wait on (start/stop/restart/tunnel lifecycle), show in-progress spinner in interactive mode.
- Resolve each spinner explicitly to done/error so users can see completion state at the same visual location.
- Keep quiet/json modes non-animated.

### Prompt flow design

- Ask required inputs in dependency order (for example hostname before token when token depends on chosen host/mode context).
- When offering save-vs-run flows, ask intent before collecting optional metadata (for example profile name only if user chooses save).
- Prefill editable values with `initialValue` (not only `placeholder`) so users can accept or edit quickly.
- Reuse latest relevant values when safe (for example last managed-local config path, last managed-remote hostname).

### Readability on narrow terminals

Split long instructions where a narrow terminal would hide the command.

### Guidance tone

Label optional follow-up as `Optional Tips` so it cannot be mistaken for a required step.

### Guidance rendering style (preferred)

For recurring guidance use a stable code, for example `logStatus('info', '[PORT_MISMATCH]', '<command>')`.

## Verification

Exercise affected modes and their failures. A shared prompt or output change can hang pipes or corrupt JSON, so cover the full table for shared behavior. See *Verification* in `packages/web/bin/lib/DOCUMENTATION.md`.

## Reusable Snippets

[Examples](references/snippets.md) show prompt guards, non-interactive fallback, spinner cleanup and JSON branching.
