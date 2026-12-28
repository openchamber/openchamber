# Harness runtime

The harness layer runs non-OpenCode agents beside the existing OpenCode proxy and routes. It exposes the canonical catalog and session API under `/api/harnesses` and `/api/harness/sessions`.

## Composition

- `contracts.ts` defines the canonical types, request schemas, capability flags, adapter interfaces, and error codes.
- `registry.ts` resolves built-in and configured instances from `settings.agentHarnesses`, caches catalogs, and reports availability and diagnostics.
- `session-create.ts` and `session-manager.ts` own persisted session records, lazy runtime resume, turn serialization, interrupt gating, question and permission routing, timeline updates, and archive/delete.
- `store.ts` persists `meta.json`, `timeline.jsonl`, and `owner.json` under `<dataDir>/harness/sessions/<sessionId>/` with schema checks and atomic metadata writes.
- `routes.ts` registers the canonical API before the generic OpenCode proxy.
- `adapters/pi/` implements Pi through `pi --mode rpc` JSONL. `catalog.ts` maps models, thinking levels, and commands; `rpc.ts` handles request correlation and process cleanup; `adapter.ts` maps Pi events to canonical timeline items and extension UI requests to canonical questions.

## Runtime behavior

- OpenCode keeps its existing routes and lifecycle. Sessions created through the harness API currently require a registered non-OpenCode adapter; Pi is the built-in adapter.
- A session lazily starts its runtime on the first prompt and resumes through the stored persistence handle after a server restart.
- Normal prompts during an active turn return `SESSION_BUSY`; steering sends input to the active turn when the adapter supports it.
- Events are published through the global event hub as `openchamber:harness-session-event` with `contractVersion: 1`.
- The Settings General page includes harness configuration, availability, diagnostics, and documentation links. Harnesses appear as providers in the existing model picker, and their sessions use the standard chat composer, transcript, sidebar, archive view, questions, and permissions.
- Session creation accepts an optional caller-minted `hses_` id so draft flows can reuse the normal session lifecycle. Configuration can also rename a session.
- Session metadata and timelines survive service restarts; the Pi adapter stores its native session file path in the persistence handle.

## Testing

- `bun run --cwd packages/web test server/lib/harness` runs the fake Pi integration suite.
- `packages/web/server/lib/harness/test-fixtures/fake-pi.mjs` implements the Pi RPC commands used by the suite.
- Live Pi checks create a session, send prompts, restart the service on the same data directory, and resume the native Pi session file.
