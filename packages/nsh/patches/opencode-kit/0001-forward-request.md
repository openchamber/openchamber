# kit: forward another client's request through a Server

Upstream pull request text for anomalyco/opencode-rune (not opened).

## Title

kit: add Server::forward for clients that send their own requests through a connection

## Body

An app that embeds opencode-kit next to code of its own (here, OpenChamber's
shared web modules running in Native Shell) needs to send that code's HTTP
requests to the same server, with the connection's agent, trust and
credential, and get the answer back as it came. `Server::get`, `write` and
`get_bytes` parse and refuse non-2xx answers, set `Content-Type` themselves
and take no headers, and `exchange`, which takes headers, is crate-private.

`Server::forward(method, path, headers, body, timeout, limit)` sends one
request to a path of the server (never a URL), with the caller's headers
minus any `Authorization`, so the connection's credential is the only one
sent, and the body as given. It follows no redirect and returns the status,
every response header and the body up to `limit` bytes whatever the status;
its errors are the transport's and an over-limit body. It reuses `agent()`
and `dress()`, so proxies, trust and the idle reuse stay as for every other
request.

The caller is responsible for which of its client's headers may go; the
OpenChamber caller forwards only `x-opencode-*`, `x-openchamber-*`,
`accept`, `content-type`, the conditional headers and `last-event-id`.
