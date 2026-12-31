# Outgoing Relay: Go operations for out-routes

Final signatures. Replaces the port in out-routes/CONTRACT.md: a 127.0.0.1 port is open to every local
process, and once it closes another process can bind the same number and receive the hub's token and bodies.

## machine-dial

    relay_call(-1,"machine-dial",{
      "serverId": expected serverId in /health, "content": policy revision, "message": app version,
      "body": {"route": {relayUrl, serverId, hostEncPubJwk}, "timeoutMs": 15000}
    }) -> {"fd": N, "id": "..."}   or {"error": "relay_not_allowed" | "invalid_route" | "node_unreachable"}

`fd` is one end of an unnamed AF_UNIX stream pair, close-on-exec, blocking, owned by Blood (close it once).
Use it as a connected TCP socket to that machine's HTTP server. One request or one WebSocket per fd; dial again
for the next one. Dialling is free: all fds of one machine share one encrypted tunnel. The call never waits.

- Send a plain HTTP/1.1 request: any method, path, query, headers; body by Content-Length or chunked.
  Put `Authorization` in it as for a direct machine. It leaves only after /health inside the encrypted
  channel named the expected serverId. No route list, no body limit.
- Read a plain HTTP/1.1 answer (`Connection: close`). Bodies stream; reading slowly slows only your fd until
  16 MiB wait unread, then the answer is cut, as in main.
- WebSocket: send a normal Upgrade request with `Authorization`. Go gets /auth/url-token inside the tunnel and
  adds oc_url_token, as main does, then answers 101 and speaks normal RFC 6455 frames.
- Closing the fd aborts the request on the machine. Do not shut down only the write side: that is a close.
- `timeoutMs` covers the whole request with its body, counted once the tunnel is ready. 0 means no limit
  (events, sockets, transfers, forwarded chat requests). Omitted means 15000. Reaching the machine has its own
  limit of 15 s. main: probe, projects, pairing and bounded reads 15000; forwarded requests without a mark 0.
- Failure: the fd closes with no HTTP answer, or before the promised end of a body. Never an empty 200.
  Treat it as an unreachable direct machine (503).
- Hop-by-hop, Host, x-openchamber-relay-* and x-openchamber-tunnel-* request headers are dropped.

A std.sys.Net layer whose connect/connect_start returns this fd lets http.Client, the reactor and WsConn work
unchanged. Never pool by address: take a new fd per connection. TCP socket options do not apply to it.

## machine-result

    relay_call(-1,"machine-result",{"key": id}) -> {"done": bool, "error": code or "", "sent": bool}

Optional, for the reason after a failure; kept 60 s. `sent: true` with an error means the machine may have
acted: report it and never repeat a write or a pairing code. Codes: node_unreachable, server_mismatch,
relay_not_allowed, node_socket_refused, node_answer_too_large.

## machine-hangup, machine-wake

    {"serverId": S} -> {}      hangup: closes the tunnel and every open fd of S now (unpaired, token replaced)
    {"serverId": S} -> {}      wake: retry now after the relay refused us (Retry button), without the 60 s hold

## Until you have moved

`machine` and `machine-events-*` keep their form and run on the same tunnel, without route lists.
`machine` also takes `timeoutMs`. Without it: 15 s for GET and pairing, 60 s for other writes.
