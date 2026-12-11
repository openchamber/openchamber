# Upstreams

## Ownership

What the host does the same way for every other server it forwards a client to: an isolated space, or another machine (`nodes/`). A kind of upstream brings its own transport, its own credential and its own route policy; this module owns what must not differ between them.

- `forwarder.ts`: HTTP and SSE forwarding, the host's own requests to an upstream (`requestInside`), the request header rules, the response rules, the renewal of a refused credential, and the failure answers. It also reads the directories a request names (`requestedDirectories`), since routing to any upstream starts there. It sends either through an `http.Agent` per upstream (`UpstreamConnections`, a space) or through a request function (`UpstreamRequester`, a machine, whose route may be a relay tunnel with no socket of its own); the response rules are one code path for both.
- `sockets.ts`: the user-side checks of an upgrade bound for an upstream: authentication as the host's own twin of that socket, the refusal answer, and the per-upstream count of open sockets. How the two sockets are joined belongs to each kind: bytes for a space (`spaces/websocket.ts`).
- `session-index.ts`: which session records and events an upstream may speak for, and the list of each upstream with its `complete`, `partial`, `stale` or `unknown` mark. The rules are the ones `spaces/space-sessions.ts` had; a kind supplies the directory rule, its drop codes and whether a claim outlives a list.
- `event-sources.ts`: one event connection and, optionally, one control-stream connection per upstream, the backoff, the stall timers and the status seed. A kind supplies what an event becomes; `spaces/space-events.ts` and `nodes/events.ts` are the two.
- `notice-pacer.ts`: the pace of a notice an upstream can repeat without end, such as a terminal change: the first goes out at once, the rest of a burst wait for the end of one second and go out as one, so the last change is never lost. A notice goes out only while the space's connection is followed, or while the host lists the machine, it is online and not being removed (`isListed` and `isRemoving` of `../nodes/host.ts`), since a browser that still shows a removed one would list a server that is gone and retry. That covers a removal the event sources learn of late, a space paused before it was removed, a machine waiting to be removed, a connect that completes after its source stopped, and a request that brings a machine back online while its registry entry is still being deleted. A sender that returns `false` opens no window, so a late change for a removed machine leaves nothing behind. `forget` drops a key's window and its trailing notice; the machines' sources call it once the host stops listing a machine. A space's pending window simply runs out; a reconnect keeps it.
- `own-origin.ts`: whether a request or a control-stream client asked for this server's own state only (`origin=own`, or a request a hub's token made), and `withoutOwnOriginQuery` so OpenCode never sees the parameter.
- `contracts.ts`: `UpstreamConnections` (an agent per upstream and the `Host` it presents), `UpstreamRequester` (a request function per upstream), `UpstreamAuth` (the credential headers and their renewal), `UpstreamPolicy` (codes, messages, log tag, which ids exist).
- `remote-directory.ts`: the `/spaces` directory spellings the server reads in more than one place.

The route lists, the directory rules and the transport of a space stay in `spaces/dispatcher.ts`; those of a machine in `nodes/dispatcher.ts` and `nodes/policy.ts`.

## Invariants

- The user's `cookie`, `authorization`, `proxy-authorization`, `oc_url_token` and `oc_client_token` never reach an upstream. The upstream's own credential replaces them, and `Host` is the upstream's, never the client's.
- An upstream's answer is data. Only the allowlisted response headers come back, a 3xx other than 304 is the upstream's `redirected` failure, every answer carries `nosniff`, a page content type or none is served as `text/plain`, and `/api/fs/raw` passes only images a browser draws, audio and video. This holds on both transports.
- A request body streams to the upstream untouched, unless the kind's dispatcher hands over a replacement body (a machine's translated JSON body, `ForwardOptions.body`), which goes with its own `content-length`. A body a parser on the host already read is the `bodyConsumed` failure.
- A JSON answer is parsed only when the kind asks for it (`ForwardOptions.adaptJson`), at most 8 MiB (`tooLarge` beyond), and only a 2xx JSON answer. A kind that needs to rewrite an answer of any size hands a stream transform instead (`ForwardOptions.rewriteAnswer`), applied to a 2xx JSON or NDJSON answer as it streams. Every other answer streams untouched.
- A machine can return 401 for its own GitHub or tracker account. On a 401 the hub checks the same credential against the machine status endpoint. If accepted, the original response reaches the client unchanged. A space renews its own credential once; only a request without a body is replayed.
- No credential appears in an answer, an error text or a log line: logs carry the policy's name of the upstream and a code.
- An upstream's session record passes the ownership rules first, then the kind's adapter, then the proxy's field allowlist (`sanitizeSessionListItem`). A record of a host session id, one outside the upstream's directories, or one whose id another upstream holds is dropped and counted by code; the claimed drops are the list's `conflicts`. Learning a host id (`observeHostId`, a host list page or a host `session.created`) also takes it from the upstream that held it and drops that upstream's cached record.
- An event an upstream sends enters the host's global hub only through `injectEvent` with the upstream's id (`spaceId` or `nodeId`), and only subscribers that asked with `{ remotes: true }` see it. A request or control-stream client that asked for its own origin gets none of them: the proxy's `/api/event` writes no injected block to it, the list is not merged, `/api/sessions/status` leaves out the sessions whose status, pending request or context reading came from an upstream (provenance is recorded when the first of them is written), and a broadcast marked `remote` skips it. Provenance is the connection an event arrived on, never a field in it.
- A failed status seed gets two retries on the same event connection, since that stream can stay healthy while the snapshot is unavailable. An incomplete snapshot can't seed pending requests and is retried too. Once the connection ends, its reads can't publish a seed.

## Decisions

### Why a terminal notice is paced on the host and not in the browser

A browser lists an upstream's terminals again for each notice, so the number of listings follows the number of notices. Pacing on the host bounds every browser at once, and the relay, before the fan-out; a pace in the browser would leave the host broadcasting every notice and each client to keep its own count. A trailing notice keeps the last change of a burst, so an action that ends during one still clears.

### Why the policy supplies the errors and not the forwarder

A space answers `space_redirected`, `space_login_failed` and the rest, and the UI and the tests read those codes. The forwarder raises whatever the policy gives it and answers with the policy's `describeFailure`, so moving the code here changed no code a client sees, and a machine gets codes of its own without a branch in the forwarder.

### Why a request function next to the agents and not agents for machines too

A machine's route may be the relay, where a request is a frame on an end-to-end encrypted tunnel and there is no socket an `http.Agent` could own. The route connections of `nodes/transport.ts` already expose `request()` with a streaming body both ways; the forwarder takes that shape and keeps the agent path of a space as it was, so the spaces suites ran unchanged against the shared code.

### Why claims of a machine outlive its list and a space's do not

A space's list is the only truth about it and a space is short-lived, so a replaced list releases its claims (`space-sessions.ts` always did). An export and import can put one id on two machines that both live for months; if a list replacement or a stale mark released the claim, the holder would flip between them on every read. A machine keeps its claims until it is removed from the registry or the machine confirms the id is gone (`keepClaimsUntilForgotten`): a list, complete or not, releases nothing; `claimedIdsOf` gives the machines the ids to look up, `release` releases one, and a holder's `session.deleted` goes to `onDeleted`, so the caller can make the release durable first. `onClaimsChange` (with `added` or `released`), `claimEntries` and `restoreClaims` let the machines persist the claims across a hub restart (`../nodes/claims-store.ts`); a restored claim never overrides one already made or an id the hub holds.
