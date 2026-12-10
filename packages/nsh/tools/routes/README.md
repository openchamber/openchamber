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

`Pairing.redeem(origin, pairingId, secret)` exchanges the mobile pairing for
a native handle. The NSH app or its host must name the exact host, port and
scheme in a `POST /api/client-auth/pairing/redeem` rule. A wildcard rule
alone cannot authorize the origin. The other requests still require their
own NSH grants. No operation takes a destination URL or exposes the Bearer
to JS. Disconnect releases the credential and its sockets.

The native headless app redeemed a one-time pairing against an isolated,
password-protected OpenChamber server. `upload` wrote the five bytes
`00 7f ff 00 80` unchanged. `events` received the global ready frame on
two connections, and `terminal` exchanged a ping and pong on each of two
connections. The app dropped each first socket before reopening it. The
server refused anonymous upload and both anonymous upgrades with 401.
A different hostname could not redeem the pairing, and a disconnected
handle could not overwrite the file.

This proof used an explicit origin grant in the fixture app. The mobile
shell still needs to provide the approved origin to its network policy and
use the returned handle. The checked-in app supplies no production grant.
The native connector uses NSH's socket checks and quota and refuses to open
a credentialed socket while the backend is tracing complete handshake
requests. Browser and relay transports are outside this native proof.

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
