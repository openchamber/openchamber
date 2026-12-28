# Relay client

## Ownership

This folder is the client half of the OpenChamber private relay. The host half, the relay worker, and the normative description of the three protocol layers live in `packages/web/server/lib/relay/DOCUMENTATION.md`; this folder follows that document and does not restate its wire format.

- `protocol.ts` is the shared contract: constants, frame types, message shapes, close codes. The host's plain-JS modules mirror it, so a wire change updates both sides and keeps `cross-compat.test.js` green.
- `crypto.ts` and `handshake.ts` own the E2EE primitives and both handshake state machines.
- `tunnel-codec.ts` owns Layer 3 framing, fragmentation, the batch envelope, outbound batching, and stream-id allocation.
- `tunnel-client.ts` owns the client tunnel: the relay socket, the initiator handshake, muxed HTTP/SSE/WS streams, keepalive, status, and reconnect policy.
- `tunnel-wake.ts` owns the browser and native wake listeners; the tunnel supplies its own reconnect and terminal retry actions.
- `tunnel-payloads.ts` normalizes a fetch-style request into tunnel payloads.
- `response-store.ts` keeps JSON responses that arrived through a tunnel, per server, `reusable-fetch.ts` runs a `GET` against them, and `response-reuse.ts` decides which can be kept and turns them into the chunks the host may refer to. `body-chunks.ts` mirrors the host's chunk codec and `stream-inflate.ts` undoes its event stream compression. The wire side is under *Compact channel* in the host document.
- `request-heads.ts` encodes request heads and numbers the header sets of one channel.
- `runtime-tunnel.ts` holds the active tunnel for the running page; `runtime-socket.ts` is the one entry every runtime WebSocket consumer uses, and `native-websocket.ts` is the Capacitor bridge behind it.
- `transport-error.ts` owns the ambiguous-versus-definite transport failure tag.
- The tunnel is transport only. The server authenticates every tunneled request exactly as it authenticates a direct one; nothing here grants access.

## Invariants

- These modules are WebCrypto-only and isomorphic: a browser, Node, WKWebView, and a Worker load them unchanged.
- Each direction of a session has its own AES-256-GCM key; the client encrypts with `clientToHost`, the host with `hostToClient`.
- An encrypted frame's IV is a 4-byte random per-direction prefix followed by an 8-byte big-endian counter that starts at 1. The decryptor requires strictly consecutive counters: a repeat or regression means tampering, a gap means a lost frame, and both fail the channel with 1011.
- The host's encryption public key reaches the client only through the pairing offer, never through the relay. It is the trust anchor: only the real host derives the same session keys.
- A repeated identical `hello` re-sends `ready`. A `hello` with a different client key after establishment is a rekey attempt: close 1008 and never rekey in place. After establishment only a duplicate `ready` is legal plaintext; anything else closes 1011. Before establishment, unknown plaintext is ignored so a recoverable connection is not torn down.
- `replyText` is delivered to the peer before any encrypted frame.
- The `hello` nonce is 16 random bytes encoded as base64url; `deriveSessionKeys` rejects any other length.
- `batch` and `flowControl` are negotiated capabilities: enabled only when both peers advertise them, and a missing flag means legacy one-frame-per-message behavior.
- At most 64 KiB of plaintext travels in one encrypted frame. `MAX_TUNNEL_PAYLOAD_BYTES` subtracts the tunnel header and the worst-case batch envelope so a payload at its limit still fits once wrapped, and a reassembled fragmented message is capped at 16 MiB.
- Client-initiated streams use odd ids from 1; even ids are reserved.
- Encrypt and send are serialized so IV counters reach the wire in encryption order; decrypt is serialized so the counter check sees wire order. One `encrypt()` call is one encrypted message and one counter tick, whether it carries a batch or a lone frame.
- A request with any body source sets `hasBody`, and a body source that yields no bytes still sends one empty body frame so the host can tell it from body frames lost in transit.
- Blob and File requests read the browser stream one chunk at a time. Before each body frame, the producer waits for pending encryption and for the socket queue to drain to 512 KiB or less. Other streams can still send control frames. Progress counts body bytes handed to the channel. Only the HTTP response confirms the write.
- Once a request head has been written to the channel, a lost stream is an ambiguous transport failure: the response was lost, not the request. Transports tag that state and callers read the tag; message text is never matched.
- Delivery acknowledgements count cumulative raw frame bytes on nonzero streams, including frames of cancelled streams, and are sent after decoding: once 16 KiB is unacknowledged, or on received data when nothing was sent for 40 seconds. One acknowledgement per small event doubled the relay's message count.
- Only received frames prove peer liveness. Outbound retries never suppress the probe, which goes out after 35 seconds of silence (`silence-watch.ts`), and the pong deadline runs independently of it.
- Relay close codes `4010`, `4002`, and `4029` skip the reconnect backoff: the tunnel parks in `error` with `terminal` and `closeCode`, requests fail at once, and an `online`, foreground, or native resume wake, or `retry()`, makes one fresh attempt. After `4010` and `4002` a visible, online app also makes one attempt a minute. `4029` gets no timed attempt.
- A kept response is never used without asking the server. Every `GET` still goes out; the client adds `If-None-Match` and hands out its copy only on a `304`, with the new response's headers over the kept ones. A caller that sent its own validator, range or cache header gets the raw exchange.
- Only a `200` with a JSON type and without `no-store` is kept. The key is the path, query and every request header but `Authorization`, whose value never reaches the store.
- A rebuilt body must match the SHA-256 the host sent. A mismatch, a chunk the client no longer holds or a missing kept body repeats the `GET` without reuse; nothing partial reaches the caller.
- On disk (IndexedDB `openchamber-relay-responses`) go only the paths in `PERSISTED_PATHS`: large lists and catalogs, no more private than the transcripts the app already keeps on the device. Conversation pages, configuration, provider settings, files and diffs stay in memory. Limits: 16 MB and 400 responses on disk for all servers, dropped after 14 days without use; 6 MB in memory per server; 2 MB per response as received.
- Entries are keyed by the relay server ID, so servers never see each other's. Removing a saved server deletes its entries (`forgetRelayResponses`), and an answer that arrives later is not stored. An entry the disk refuses to delete still expires with the age limit. Signing out of an account keeps them, because its saved servers stay connected.
- Requests wait for the disk at most 2 s. WebKit can leave an IndexedDB open request unanswered, and without the limit no GET would ever leave the phone.
- Every runtime WebSocket is opened through `openRuntimeWebSocket`. A raw `new WebSocket` to a relay-mode URL fails, because the resolver yields a tunnel-virtual URL the platform rejects.
- A WebSocket stream killed by a tunnel reset closes with 1012, which callers' reconnect machinery treats as "host went away, retry".
- `subscribeActiveRelayTunnelStatus` follows whichever tunnel is the runtime's at the time and delivers changes only; the current value comes from `getActiveRelayTunnel()?.getStatus()`.
- Views handed to `DecompressionStream` or `WebSocket.send` are backed by a plain `ArrayBuffer`; a view over shared memory is copied first.
- Status and stream listeners are isolated: a listener or teardown handler that throws cannot break the tunnel or the remaining streams.

### Side relay

- `side-relay.ts` sends one request over the relay while the window stays on its direct route. A typed secret uses it when the server says the window's connection may not carry one (plain HTTP from another computer). It owns the send and every check on it; a surface only says which saved connection the window is on and how to open its relay (`provideSideRelay`): `apps/mobileSideRelay.ts` on the phone, `lib/desktopSideRelay.ts` in the desktop app's main and mini-chat windows, each through the probe it connects with. The desktop app ends up on plain HTTP on purpose, like the phone: it probes the direct address first, and a window that started on the relay moves to the LAN address the server reports. `findSideRelay` answers `none` when the saved connection has no relay or the policy turned it off (`relayBlocked`), and null for a window on no saved connection, a plain browser tab included. It reads the policy itself before offering a relay, so a card that opens before the window has loaded its policy cannot unlock on a relay an administrator turned off. A server without the policy route (404) has none. A read that fails falls back to the policy the window already knows, else answers `unknown`: nothing is offered, and the card (`useSecretConnection`) and Settings (`useSettledSideRelay`) ask again every 2 seconds.
- A failed side relay send is a `SideRelayError` with a `reason`, worded by `side-relay-text.ts`: `unsent` when nothing was handed to the tunnel, `unconfirmed` once it was (the server may have taken it), and `pair-again` when the server refused the device's token (401 or 403, or a session it reports as signed out). A changed host key reads as `unsent`: the host's `ready` is plaintext and does not depend on the key, and a host that cannot decrypt closes with the same 1011 as for a lost or invalid frame.
- `fetchThroughTunnel` is handed a tunnel and has no other way out, so no failure, retry or route change can put the request on the direct route. It carries the client token and none of the proxy headers of the direct address.
- Each send opens its own tunnel to the pinned host key (the phone borrows the window's when it just moved to the same relay), asks `/auth/session` with the client token as every relay connect does, sends the request once and closes the tunnel. A window that moved to another server since the route was found sends nothing. A send that got no answer throws `SideRelayError` and may still have arrived, so it is never repeated on its own.

## Decisions

### Why kept responses live in the tunnel client and not in the callers

A browser does the same for direct connections: the server sends ETags and the page never sees a `304`. Through the tunnel `fetch` is ours, so until this existed every reconnect and relaunch downloaded every list again. Callers stay unaware, and a feature needs no code of its own.

### Why chunks are computed after the response was delivered

The caller gets the stream as it arrives. Unzipping and cutting the body again for the store happens afterwards, 256 KB per task, so a large list does not block the page that is about to render it.

### Why a typed secret uses a side relay instead of moving the window to the relay

Switching the whole window would reconnect every stream for one request, keep the app on the slower route, and be undone by the next reprobe, which prefers the direct address. A single request needs none of that. The tunnel opens on Save rather than when the card shows, so a card nobody answers costs no relay connection; the price is that an unreachable relay is reported only after Save.

### Why the exported public JWK is narrowed to four fields

`exportPublicKeyJwk` keeps only `kty`, `crv`, `x`, and `y`. Other fields (`key_ops`, `ext`) differ between implementations and runs, and the fingerprint that detects a rekey attempt must compare stable serializations.

### Why the active tunnel singleton lives in its own module

`runtime-switch`, `runtime-fetch`, `runtime-url`, and the event pipeline all need to read it, and `runtime-switch` and `runtime-url` already import each other. A separate module lets every caller read the tunnel without closing that cycle.

### Why an equal descriptor reuses the running tunnel instead of reconnecting

A redundant runtime switch would otherwise tear down a live tunnel and pay a new connect plus handshake for the same server.

### Why the connect flow adopts its probe tunnel

The probe has already paid for a WebSocket connect and the E2EE handshake, so the immediately following activation adopts it. Re-adopting the live runtime tunnel (a pairing redeemed through it) only records the new descriptor so the next activation matches.

### Why status is a plain listener set and not a shared store

The tunnel is imported by runtime plumbing that stores import; routing status through a store would add the dependency and an import cycle. Listener exceptions are swallowed for the same reason: status delivery must not break the connection.

### Why a terminal relay rejection waits a minute instead of backing off or parking for good

Auth failures, a duplicate-client eviction, and the limit refusal also occur transiently in the field (relay-side stale state, a same-identity probe dial). Parking with listeners armed lets the next foreground or `online` event start one fresh attempt, where the usual backoff would hammer the limits. An app that stays open gets neither event, so a desktop restart left it disconnected until someone reconnected by hand; one attempt a minute, the pace the hub's own tunnels keep, covers it. The limit refusal is left out because a retry counts against the same limits and its notice tells the user what to do.

### Why offline or hidden reconnects back off to a long cap

While the page is offline or hidden, recovery arrives through `online`, `visibilitychange`, or a native resume, so probing a dead network on the normal schedule only burns attempts. The native app's active state wins when WebKit's visibility lags it. The longer cap holds the timed retry until that wake.

### Why reopening the app starts the backoff over

Failures from the background say little about the network the user came back to, and Android blocks a backgrounded app's network, so they pile up on every longer absence. Resetting only on a healthy channel left the first failed attempt after a return waiting up to 30 s. The wake listeners stay on until a channel is established, so a return in the middle of an attempt counts too. Capacitor's resume wakes immediately when the native app is already active. iOS emits `resume` before it reports active, so the native activity change also wakes the tunnel, even if WebKit still reports hidden. An offline device still waits for `online`. The wait still grows back to the cap, so a relay or host that is down is not hammered; an `online` wake keeps the count, because a flapping network fires it repeatedly.

### Why the pong deadline is a separate one-shot timer

A pong wait that shares the ping interval is only noticed on the next cycle. A dedicated deadline catches a dead socket roughly `pingTimeoutMs` after an unanswered ping, and any received frame clears it.

### Why the tunnel tags dispatched failures instead of matching message text

A renamed abort reason would silently reclassify a send. `prompt_async` is the case that matters: treating an ambiguous failure as definite rolls back the user message, and the queue then re-sends a prompt the engine is already answering, producing two responses. `fail()` creates a fresh tagged error so the tag cannot leak to waiters whose request never reached the wire.

### Why outbound encryption is serialized

The per-direction IV counter must hit the wire in encryption order or the receiver fails closed, so `sendEncryptedPlaintext` chains every encrypt-and-send, batched or single.

### Why batching is leading-edge with a 150 ms window

Only consecutive HTTP body frames from the same stream wait in the 150 ms window. The first body frame of a stream and every WebSocket or control frame flush in the next task, including older buffered data in wire order. The task boundary puts a request's head, body and end, and everything else sent in the same task, into one message.

### Why only body and WebSocket frames are batched

Setup, teardown, and keepalive frames decide latency and liveness, so they ship in the next task and never wait for the window; buffering them would delay time-to-first-token, terminal echo, and dead-peer detection for no bandwidth gain.

### Why the next task comes from a message channel and not a timer

Browsers align the timers of a hidden page to one second, and nested timers take at least 4 ms. A message on a `MessageChannel` (`after-task.ts`) runs right after the current task in both cases.

### Why only relayed connections ask for held deltas

The server can keep back streamed text the chat would not show yet (`packages/web/server/lib/event-stream/DOCUMENTATION.md`, *Held deltas*). `held-deltas.ts` asks for it on the event socket and the SSE stream, only inside the tunnel, where every event is a billed message; a direct connection keeps its stream. A server that does not know the request ignores it.

### Why the tunnel's WebSocket open payload carries no Origin

The host sets the Origin itself to the loopback origin it dials. The client's `window.location.origin` is unreliable in WKWebView, so sending it would replace a correct host-side value with a wrong one.

### Why Blob, FormData, and URLSearchParams bodies go through `Response`

Serializing them with `Response` produces exactly the bytes and content type a native fetch would, including the multipart boundary FormData derives.

### Why relative URLs are parsed against `http://tunnel.invalid`

Runtime paths arrive origin-relative, and only `pathname` and `search` are read; the host is discarded. One shared constant keeps the relay modules from each inventing their own parse base, and the `.invalid` base is never fetched.

### Why the native bridge base64-encodes in 8 KiB slices and copies exact byte ranges

The bridge carries binary frames as base64 and consumers expect the same `ArrayBuffer` shape the relay delivers. Slicing keeps `String.fromCharCode` spread arguments bounded, and a view is copied by `byteOffset`/`byteLength` so it never reads its neighbours.

### Why the native bridge chains open before close and sends

The plugin bridge can resolve slowly. Seeding `writes` with the open promise keeps open, then close and sends, in that order on the bridge.

### Why a phone's relay WebSocket connects through the native bridge

Capacitor's WebSocket cannot carry the proxy headers the runtime needs, so `openRuntimeWebSocket` picks the bridge only for same-origin URLs and falls back to a browser socket otherwise.
