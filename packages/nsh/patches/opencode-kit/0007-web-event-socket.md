# kit: resume the event stream where it broke, on the web

Not for upstream: `/api/global/event/ws` is OpenChamber's bridge, not an OpenCode route.

OpenCode's `/api/event` has no replay, and a message page holds a part's text only once the part has ended. After a drop in the middle of a reply the kit therefore stops showing the part's later deltas (they would join onto text with a hole in it) until the part ends. React reads the server's WebSocket bridge, which keeps the recent events and sends the missed ones to a client that names the last one it saw, so its answer keeps growing.

`Server::with_openchamber_websocket` (web builds only) makes the event task open that socket first:

- A frame's `eventId` becomes the cursor once its event is handed over. A reconnect sends it as `lastEventId`.
- `ready` with `replayed` and no `replayReset`, after a cursor was sent, is delivered as `Incoming::Replayed`: nothing is missing, so the app reads no history again. Any other `ready` after the first is `Incoming::Reconnected`, as after an SSE drop.
- Three failed opens in a row also try `/api/event`, so a server or proxy without the socket still works. The socket's cursor stays until SSE opens: after that its events are old, and a replay from it would repeat text.
- A server with an authorization header gets a URL token from `/auth/url-token` first, because a browser cannot set headers on a WebSocket.

The SSE reader also sends `Last-Event-ID`, and drops it when a cross-origin server refuses the request. An event's `durable` envelope reaches the app as `eventDurable`, which `stale_boundary` in `src/sync/mod.rs` uses to ignore replayed turn boundaries.

Tests: `cargo test -p opencode-kit ws_event` and `resume_cursor` in the patched checkout.
