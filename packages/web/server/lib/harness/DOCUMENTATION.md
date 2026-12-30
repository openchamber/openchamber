# Harness runtime

The harness layer runs non-OpenCode agents beside the existing OpenCode proxy and routes. It exposes the canonical catalog and session API under `/api/harnesses` and `/api/harness/sessions`.

## Composition

- `contracts.ts` defines the canonical types, request schemas, capability flags, adapter interfaces, and error codes.
- `providers.ts` defines the built-in provider catalog: Pi, Claude, Codex, Antigravity, Copilot, Mistral Vibe, fx, Hoplite, Oh My Pi, Muse Code, and the Paseo ACP catalog entries. Each entry records its adapter kind, default command, documentation link, and fallback modes. Catalog entries based on `npx`/`uvx` probe only after the user saves a configuration for them.
- `registry.ts` resolves built-in and configured instances from `settings.agentHarnesses`, merges configuration overrides with built-in defaults, caches catalogs, and reports availability and diagnostics. Saved configurations replace built-in commands, environment, labels, models, order, and enablement. Disabled providers are not probed.
- `session-create.ts` and `session-manager.ts` own persisted session records, lazy runtime resume, turn serialization, interrupt gating, question and permission routing, timeline updates, and archive/delete.
- `store.ts` persists `meta.json`, `timeline.jsonl`, and `owner.json` under `<dataDir>/harness/sessions/<sessionId>/` with schema checks and atomic metadata writes.
- `routes.ts` registers the canonical API before the generic OpenCode proxy.

## Adapters

- `adapters/pi/` runs Pi through `pi --mode rpc` JSONL. `catalog.ts` maps models, thinking levels, and commands; `rpc.ts` handles request correlation and process cleanup; `adapter.ts` maps Pi events to canonical timeline items and extension UI requests to canonical questions.
- `adapters/claude/` runs the official `claude` CLI with bidirectional stream-json messages and control requests. `catalog.ts` maps initialize models, commands, modes, and effort levels; `process.ts` owns the child process and control request correlation; `session.ts` maps message deltas, tool use and results, permission requests, `AskUserQuestion`, mode/model/effort changes, and interrupts.
- `adapters/codex/` runs `codex app-server` over its line-delimited JSON-RPC protocol. `protocol.ts` maps modes, sandbox policies, and thread items; `session.ts` maps streaming deltas, command/file/MCP tool calls, approvals, user-input questions, steering, and turn completion; the adapter maps model discovery, thread start, and thread resume.
- `adapters/acp/` implements the Agent Client Protocol for Antigravity (`agy acp`), Copilot (`copilot --acp`), Mistral Vibe (`vibe-acp`), fx, Hoplite, and the ACP catalog. `protocol.ts` parses session config options, models, modes, thinking levels, commands, tool updates, and usage; `session.ts` handles session updates, permission requests, filesystem requests, cancel, and live model/mode/thinking configuration; the adapter owns catalog discovery, `session/new`, `session/load` resume with new-session fallback, and diagnostics.
- `adapters/omp/` runs Oh My Pi through its Pi-compatible RPC mode with approval-mode launch flags. `catalog.ts` maps models and commands; the adapter maps OMP extension UI requests to permissions and questions and supports tool streaming and interrupts.
- `adapters/muse/` runs `muse serve` over the Muse Session Protocol. `catalog.ts` maps models and items; `session.ts` maps approvals, user input, item deltas, turns, steering, and interrupts; the adapter owns session start/resume and catalog discovery.
- `adapters/shared/` contains the line-delimited JSON-RPC transport, prompt parsing, model ID splitting, diagnostic probing, and version reporting shared by the native adapters.

## Runtime behavior

- OpenCode keeps its existing routes and lifecycle. Other providers register as harness providers, appear in the existing model picker, and use the standard chat composer, transcript, sidebar, archive view, questions, and permissions.
- A session lazily starts its runtime on the first prompt and resumes through the stored persistence handle after a server restart. Claude and Codex keep their native thread/session IDs; ACP uses `session/load` where advertised and falls back to a new native session with a notice; OMP stores its session file path; Muse stores its session ID.
- Normal prompts during an active turn return `SESSION_BUSY`; steering sends input to the active turn on adapters that support it (Pi, OMP, Codex, Muse). Interrupt cancels the active turn and waits for the provider to settle.
- Events are published through the global event hub as `openchamber:harness-session-event` with `contractVersion: 1`.
- The Settings General page includes harness configuration, availability, diagnostics, command prefills for unconfigured catalog providers, and documentation links. Harness providers also appear in the Providers settings page, where their models can be listed, filtered, shown, or hidden with the same model visibility controls as other providers.
- Harness model catalogs carry context window and max output token limits plus input modalities when the provider exposes them. Pi and OMP read `contextWindow`, `maxTokens`, and `input`; Claude supplies known limits and image support; Codex merges `model/list` metadata with local `codex debug models` context windows; Muse reads `contextLimit`, `outputLimit`, and `description`. When a catalog omits a token limit, Providers settings resolves missing values from models.dev by model ID without overriding provider-reported values.
- Session creation accepts an optional caller-minted `hses_` id so draft flows can reuse the normal session lifecycle. Configuration can also rename a session and change model, mode, and thinking option while idle.
- Session metadata and timelines survive service restarts. Snapshot entries include the effective command for settings editing.

## Testing

- `bun run --cwd packages/web test server/lib/harness` runs the fake Pi integration suite and the provider integration suite.
- `packages/web/server/lib/harness/test-fixtures/` contains fake Pi, Claude, Codex, ACP, OMP, and Muse runtimes covering catalogs, streaming, tools, permissions, questions, live configuration, steering, interrupts, and resume.
- Live checks against installed `pi-acp` and `claude` validate catalog discovery and protocol compatibility; missing CLIs report `HARNESS_UNAVAILABLE` with diagnostics.
