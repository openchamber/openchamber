# Upstreams

## Ownership

What the host does the same way for every other server it forwards a client to: an isolated space today, another machine since `nodes/`. A kind of upstream brings its own transport, its own credential and its own route policy; this module owns what must not differ between them.

- `forwarder.ts`: HTTP and SSE forwarding, the host's own requests to an upstream (`requestInside`), the request header rules, the response rules, the renewal of a refused credential, and the failure answers. It also reads the directories a request names (`requestedDirectories`), since routing to any upstream starts there.
- `sockets.ts`: the user-side checks of an upgrade bound for an upstream: authentication as the host's own twin of that socket, the refusal answer, and the per-upstream count of open sockets. How the two sockets are joined belongs to each kind: bytes for a space (`spaces/websocket.ts`).
- `contracts.ts`: `UpstreamConnections` (an agent per upstream and the `Host` it presents), `UpstreamAuth` (the credential headers and their renewal), `UpstreamPolicy` (codes, messages, log tag, which ids exist).

The route lists, the directory rules and the transport of a space stay in `spaces/dispatcher.ts`; the rules themselves are described under *Dispatcher* in `spaces/DOCUMENTATION.md`.

## Invariants

- The user's `cookie`, `authorization`, `proxy-authorization`, `oc_url_token` and `oc_client_token` never reach an upstream. The upstream's own credential replaces them, and `Host` is the upstream's, never the client's.
- An upstream's answer is data. Only the allowlisted response headers come back, a 3xx other than 304 is the upstream's `redirected` failure, every answer carries `nosniff`, a page content type or none is served as `text/plain`, and `/api/fs/raw` passes only images a browser draws, audio and video.
- A request body streams to the upstream untouched. A body a parser on the host already read is the `bodyConsumed` failure.
- A 401 renews the credential once. A request without a body is sent again; one with a body is answered with the policy's `sessionExpired`.
- No credential appears in an answer, an error text or a log line: logs carry the policy's name of the upstream and a code.

## Decisions

### Why the policy supplies the errors and not the forwarder

A space answers `space_redirected`, `space_login_failed` and the rest, and the UI and the tests read those codes. The forwarder raises whatever the policy gives it and answers with the policy's `describeFailure`, so moving the code here changed no code a client sees, and a machine gets codes of its own without a branch in the forwarder.
