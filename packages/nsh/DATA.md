# Data in the NSH app

How the app gets OpenCode's data: what runs in Rust, what in TSX, how TSX hears Rust, which server routes still need a client of ours, what builds for the web, and which `packages/ui` logic runs in QuickJS as it is. Measured on the data gate (branch `gate/data`), M5, NSH 0.9.0, OpenCode 2.4.6 behind the OpenChamber server of this checkout.

## The boundary

QuickJS has no JIT here: the same `markdownToPlainText` over a 4000-character reply takes 1.75 ms in QuickJS against 0.11 ms in Bun (`tests/quickjs`, 16 times slower). So nothing that runs per streamed token runs in TSX.

| Rust (`ext/openchamber-native`) | TSX (`App.tsx`, `src/`) |
|---|---|
| opencode-kit's threads: HTTP reads and writes, the `/api/event` stream, JSON parsing, reconnects | Screens, layout, what a press does |
| `src/sync`: one engine task applies events to opencode-kit's `Transcript` and writes signals, once per wake | Reads coarse signals: the connection, a project's sessions, the open session's rows |
| `MessageText`: a message's Markdown in a `TextView`, bound to a signal only Rust reads | Places `<MessageText id={row.id} />` per row and never sees the text |

The path of one token:

1. opencode-kit's event thread reads the SSE frame, parses it, sends `Incoming::Event` into its inbox and calls our waker, which notes the time and wakes a `tokio::sync::Notify`.
2. The engine task (`pump`, `src/sync/mod.rs`) wakes, drains the whole inbox (every event that arrived meanwhile), applies them to the transcript, and in one `batch` writes the text signal of each message that changed. The rows signal TSX reads is written only when a row differs: a new message, a tool call, a step that ended.
3. The `TextView` inside `MessageText` re-reads its Markdown in the same commit. Its Markdown parser is incremental: a text that grew at its end re-reads only the last block.

No JS runs on that path: no JSON crosses to QuickJS, no TSX component renders. `Diagnostics` in the session screen counts `MessageRow` renders, and the proof run below shows the count staying at the number of new messages while hundreds of deltas stream.

### How TSX subscribes, and what each costs

| Mechanism | Use it for | Cost per update |
|---|---|---|
| `Signal<T>` returned from a `cx` module function (`Data.status()`): TSX gets `Accessor<T>` | State that changes per user action or per message: connection, session lists, rows | `T` converted to a JS value (`JsObject` derive, field by field), one JS turn, then the TSX bindings that read it. A list's value is converted whole: `rows` of a 1000-message session is 1000 objects on each structural change |
| Rust component reading a Rust signal (`MessageText`) | Anything per token: message text, a running tool's output, a progress number | Rust only: the component's binding runs in the commit, no JS turn |
| Synchronous module function (`Data.timing()`) | Reads on demand, not reactive | ~28 ns plus conversion of the result (NSH's `bench_calls`) |
| `AnimatedValue` from Rust | Numbers that change every frame | Set on the core, no JS turn |

Rules that follow:

- A signal TSX reads is written only when its value changes: compare first (`with_untracked`), since `global::<T>()` notifies on every write.
- Per-token data lives in a Rust component, keyed by an id TSX passes.
- The rows list goes Rust-side (a Rust `list` with Rust rows, TSX only for row chrome) before transcripts of thousands of messages, so a new message does not convert the whole list. Not needed at the gate's sizes.

## Routes opencode-kit does not cover

The route foundation's generator, contract inventory and replay commands are documented in [tools/routes/README.md](tools/routes/README.md). Inventory coverage is checked separately from response parity.

`scripts/verify/requests.json` names 213 routes (method and path) that the behavior net's scenarios called. Matched against OpenCode 2.4.6's OpenAPI (`packages/protocol/openapi.json`) and against the paths opencode-kit's code names:

| Group | Routes | Client |
|---|---|---|
| OpenCode routes opencode-kit calls with a typed method | 25 | opencode-kit |
| OpenCode routes opencode-kit has no method for: `GET /api/agent`, `/api/model`, `/api/provider`, `/api/provider/disabled`, `/api/debug/location`, `/api/session/:id/message/:messageID`, `/api/shell` | 7 | opencode-kit's transport (`Server::get`) plus our parsing; opencode-rune parses these in its app crates, not in opencode-kit |
| OpenChamber's own routes (`/api/git/*` 36, `/api/config/*` 35, `/api/fs/*` 19, `/api/openchamber/*` 16, quota, terminal, drafts, folders, queue, ...) | 181 | ours |

So 188 routes need code of ours, 181 of them a whole client. opencode-kit's transport carries them all (authentication, timeouts, the window's wake), so ours is typed methods and models on top of `Server::get` / `Server::write`, not a second HTTP stack.
A prompt attachment the model cannot read goes the other way: `GET /api/info` and `POST /api/experimental/fs/write` both carry the session directory and the same hub authorization. The selected machine supplies its temporary directory and receives the bytes. The requests share a 30-second deadline per file; an expired upload never admits the prompt. Only a successful write receipt supplies the path in the `text/plain` note. `Data.prompt` never sends a `file:` path for bytes the app read, and a drop's path is read once by the native `FileDropZone`.

Desktop uses the native HTTP transport. In the NSH wasm build, both requests go through the browser's own `fetch` (`src/sync/page_fetch.rs`), with the connection's credential and only to the connected hub, as the event stream does; the app's network grants do not cover them, and the hub's routes are the connection's, not the app's. A failed request returns an error to the composer, which retains the text and attachment for retry; no prompt is sent.

 `/api/openchamber/events` is a second SSE stream; opencode-kit's SSE reader is private (`client::sse`), so either we upstream making it public or write ours (~300 lines).

How to generate it: the server's routes are Express handlers with no schema, but `packages/ui` already calls each route through a typed wrapper. The generator walks those wrappers with the repository's TypeScript compiler API (no new dependency): method, path, query and body from the call, the response type from the wrapper's return type, written as JSON Schema, then emitted as Rust `serde` structs and one method per route on an `OpenChamberClient` that wraps opencode-kit's `Server`. A check compares the generated list with `requests.json` and with `scripts/verify/server-routes.mjs`' table, so a new route the UI calls without a client fails CI. Routes where the server folds its own fields into OpenCode's records (sessions: folders, archive) get a wrapper type around opencode-kit's model.

## The web target

Tried with `cargo check --target wasm32-unknown-unknown` in a target of its own (`~/.openchamber-nsh/target-wasm-gate`):

- **opencode-kit** supplies models and the streamed `fetch` event transport on the web. Its blocking `ureq-web` transport issues synchronous XHR, which holds the renderer while the hub answers.
- **openchamber-native** uses asynchronous `page_fetch` for hub requests on wasm32. `off_thread` is a native blocking pool adapter; in a browser it rejects without calling the closure. Git status and worktrees load concurrently through `page_fetch`; a directory's snapshot updates once both responses succeed.
- **History in a page**: a session's message page never goes through opencode-kit's request worker there. rune-core serves that queue only when pumped, and without JSPI fibers its work cannot wait, so ureq-web refuses `/api/session/<id>/message` as needing a streamed read. `request_history` (`src/sync/mod.rs`) reads it with the browser's own `fetch` (`src/sync/page_fetch.rs`), decodes it with `model::parse_wire_page` and hands it to the same drain as `Incoming::Messages`. Natively the worker reads it as before.
- **Which server**: a page has no environment, so `App.tsx` passes `Data.connect` the server and the project from the page's address (`?server=<origin>&project=<dir>`); empty values count as absent, and the server defaults to the origin that served the page.
- Not usable on the web: `opencode-runtime` depends on `rune`, Rune's whole UI framework (renderer, wgpu), which we do not want in the app on any target. The gate needed neither it nor `opencode-servers`.

## packages/ui modules in QuickJS

`tests/quickjs/ui-modules.test.tsx` imports four modules from `packages/ui/src/lib` unchanged and checks them against what Bun gives for the same calls (`ui-modules.cases.ts`, expectations in `ui-modules.expected.json`): `path-utils`, `theme/color`, `markdownText`, `modelDisplay`. All four give the same results. Modules that pass the same way: those without DOM, `window`, storage or React imports. `opencode/projection.ts` imports only types from `@opencode/client` (erased) and pure siblings, so it is the next candidate, with a captured message page as input.

Speed is the limit, not compatibility: 16 times slower than Bun for string-heavy code, so such modules run on user actions and loads, never per token.

## What embedding opencode-kit costs

- **Build**: opencode-kit brings rune-core and rune-text (text shaping: parley, skrifa, ICU segmenters) for one helper, `rune_text::compare_names`, plus tungstenite and ureq. After adding it, the first `nsh test` rebuilt our crate and the headless runner in 3 min 46 s and the first `--target macos` the development host in 3 min 23 s (shared target, other heavy runs queued behind); after that a worktree relinks in seconds again. A release build of the crate for `wasm32-unknown-unknown` took 127 s in a target of its own. `serde_json`'s `preserve_order` and `raw_value`, which opencode-kit turns on, now apply to NSH's crates too (feature unification), so their objects keep insertion order.
- **Patches**: Rune's `parley_engine` (a feature crates.io's lacks) is pinned in `patches/nsh/cargo-config.toml`. The wrapper copies it into `.cargo/config.toml` with the local NSH overrides, because the generated workspaces do not inherit a crate's `[patch]`. Moving the opencode-kit pin means moving that rev to the Rune rev opencode-rune pins.
- **Versions**: ureq is held at 3.5.2 in the crate's lock, as NSH's; ureq 3.6 switches its rustls to aws-lc, which brought a C build (aws-lc-sys) and broke net-trust's ring provider.

## Proof

Run from `packages/nsh` in this worktree, each queued through the machine's heavy-run helper:

```sh
OPENCHAMBER_NSH_SERVER_REPO=~/projects/openchamber-nsh node scripts/data-stand.mjs --root <dir> --port 4851
# prints OPENCHAMBER_NSH_SERVER=http://127.0.0.1:4851 and OPENCHAMBER_NSH_PROJECT=<dir>/project
# seed one session: POST /api/session {"location":{"directory":...}}, then POST /api/session/<id>/prompt
OPENCHAMBER_NSH_SERVER=... OPENCHAMBER_NSH_PROJECT=... scripts/data-proof.sh --trace
OPENCHAMBER_NSH_SERVER=... OPENCHAMBER_NSH_PROJECT=... scripts/data-proof.sh --target macos units/session/macos.png
```

`scripts/data-stand.mjs` runs the server from the repository that holds `node_modules`: this checkout, or `OPENCHAMBER_NSH_SERVER_REPO` (a worktree without `node_modules` points it at the clone). The opencode-go key comes from `OPENCHAMBER_NSH_STAND_KEY`, else from the user's OpenCode database (the OpenCode Console credential), and is only passed to the child's environment. It prints the server's address, the project directory and the server's PID, and runs until SIGINT or SIGTERM, then stops the server's process group. No UI password; a git project to list sessions of; nothing shared with the user's own OpenChamber.

The stand is this checkout's OpenChamber server from source with the OpenCode 2.4.6 server the desktop app bundles, in its own HOME, data and XDG directories, every model `opencode-go/deepseek-v4.1-flash`. The app connects to the OpenChamber server, never to OpenCode. `data-proof.sh` opens the project's newest session in the live chat screen, sends a prompt to it with `curl` while the app runs (the test host has no network of its own), and waits for the reply to grow in the transcript.

What the app showed: the project's session in the sidebar, its messages, and the new reply growing as it streamed, headless and in a window. The timing below was read with the diagnostic session screen's Timing button while it was the desktop entry; `Data.timing()` still records the same path.

**One streamed token, from opencode-kit's event thread to the views rendered** (`Data.timing()`, µs, p50/p95; every wake carried one delta, since the provider sends a few dozen characters per delta):

| Run | Wakes | Thread hand-over to the engine task | Apply and write signals | Signals to views rendered |
|---|---|---|---|---|
| Headless | 18 | 23 / 87 | 193 / 661 | 45 / 168 |
| macOS window | 19 | 29 / 2121 | 243 / 331 | 57 / 331 |

So about 0.26 ms per token at the median before the batch goes to the main thread. The apply step is most of it, and most of that is `publish` rebuilding every row to compare them; it can start from the changed message instead when transcripts get long. The 2.1 ms p95 hand-over in the window is the engine thread busy with a frame when the event lands.

**No JS per token** (`units/session/headless.trace.txt`, the headless `--trace` from the prompt on): 18 of the 22 commits while the reply streamed carry 0 JS ops, their JS time is the list's own bookkeeping (2–4 µs), and a whole turn takes 317 µs at the median. The 4 commits with ops are the new prompt and reply rows (24 ops), the step ending (12 ops) and the diagnostic Timing press. `MessageRow` rendered 4 times headless and 8 in the window, once per row the list made, not per delta.

Not run here: a dropped stream mid-answer (the catching-up barrier is opencode-kit's, wired in `src/sync`, and has no test of ours yet), and a long session with tool calls.
