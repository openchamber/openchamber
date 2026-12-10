# Route generation

Run `sh packages/nsh/tools/routes/check.sh` from the repository after `bun install --frozen-lockfile`. It runs the pinned TypeScript compiler's Node API, checks the inventory against `scripts/verify/requests.json`, and compares the manifest and the Rust output byte for byte.

To regenerate from the repository root:

```sh
calls=$(mktemp)
node packages/nsh/tools/routes/extract.mts > "$calls" &&
  node packages/nsh/tools/routes/manifest.mts "$calls" --write &&
  node packages/nsh/tools/routes/rust.mjs
rm -f "$calls"
```

The manifest combines source call sites, explicit entries for dynamic paths the extractor cannot follow, and the pinned OpenCode API. A coverage pass means that each behavior-net method/path has an entry; it does not prove the entry is a complete wire contract. In particular, the behavioral request list contains prefix patterns and does not include response bodies.

The Rust output is a candidate client pending differential replay. It uses kit's buffered JSON and byte APIs and leaves non-inferred shapes as `serde_json::Value`. TypeScript parser outputs can differ from wire bodies; review those types against actual responses before using them as authoritative wire schemas.

The native stores subscribe to the hub's control stream. Each ready frame
re-reads the settings and the session and Git scopes already loaded. The
kit's cancellable transport ends each connection after at most 120 seconds.
Fresh snapshots keep the last successful values when an individual read fails.

The headless NSH app recovered its selected project's session list after an
isolated server closed the control stream. The server changed the list while
disconnected and sent only a ready frame on the second connection. The app
read the list again, displayed the new session and removed the old one. This
exercise used kit Basic authentication on the fixture server.

`POST /api/fs/upload`, `WS /api/global/event/ws` and `WS /api/terminal/ws`
are unsupported on a paired hub in this client. The upload prototype uses
NSH's HTTP service. The route worktree has no capability declaration, which
NSH treats as unrestricted; the integrated app declares capabilities with
no network grant. Neither policy binds those requests to the paired hub.

With a protected OpenChamber server auth handler, kit Basic credentials
received 401 for both URL-token minting and upload. A paired-client Bearer
credential passed the upload check and minted a URL token accepted by both
WebSocket upgrade auth checks. These checks did not transfer bytes or open
sockets. NSH 0.9.0 exposes `websocket.connect` to JS; its native Rust entry
point is crate-private. Exposing that entry point alone would not supply
paired-client credentials or an origin-bound network grant.

The differential runner expects JSON Lines with `route` (method plus route template), `wire` (the server's JSON), and `react` (the React client's parsed value, preserving the JSON types). Run from `packages/nsh/ext/openchamber-native`:

```sh
OPENCHAMBER_NSH_ROUTE_RECORDING=/absolute/path/to/recording.jsonl \
  CARGO_TARGET_DIR="$HOME/.openchamber-nsh/target" \
  cargo test replay_react_decoders -- --ignored --nocapture
```

It rejects missing routes as well as decoder errors and differences. The behavior net's `requests.json` cannot be used as that recording: it stores route names only. Binary, plain-text and streaming responses need their own replay checks.

For a partial replay, run the sanitized contract fixtures from the repository
root. The script feeds each body into its React parser and prints the route
inventory it did not exercise to stderr. No server traffic is recorded by
this command, so all 188 routes still lack captured responses.

```sh
bun --tsconfig-override packages/ui/tsconfig.json packages/nsh/tools/routes/replay-react.mts > /path/to/fixtures.jsonl
cd packages/nsh/ext/openchamber-native
OPENCHAMBER_NSH_ROUTE_RECORDING=/path/to/fixtures.jsonl \
  OPENCHAMBER_NSH_ROUTE_PARTIAL=1 \
  CARGO_TARGET_DIR="$HOME/.openchamber-nsh/target" \
  cargo test replay_react_decoders -- --ignored --nocapture
```

The transcript fixture is independent of the route inventory. It uses the
910-message React-projected history and its recorded text deltas. The test
adapts those events into the kit transcript model and checks suffix work
with and without a simulated drop. The 925-row synthetic regression also
checks the terminal event's history reread.

```sh
OPENCHAMBER_NSH_TRANSCRIPT_FIXTURE="$HOME/.openchamber-nsh/fixtures/transcript" \
  CARGO_TARGET_DIR="$HOME/.openchamber-nsh/target" \
  cargo test projects_the_live_suffix_of_the_recorded_transcript -- --ignored --nocapture
```
