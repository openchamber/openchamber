# Machines (hub side)

## Ownership

The hub side of other machines: the registry of machines this server knows, the routes it reaches them by, adding and removing a machine, and their live state (reach, slots, projects). A machine is another OpenChamber server; it answers about itself through `../node-self/` and issues the hub's token through `../client-auth/`. In code a machine is a `node`; in the UI it is a "machine".

- `registry.ts`: `<dataDir>/nodes/nodes.json` (the records) and `<dataDir>/nodes/credentials.json` (one `oc_client_` token per machine), both mode 0600, written through a temporary file and a rename, one mutation at a time.
- `transport.ts`: a route connection per machine: an `http`/`https` keep-alive agent for a direct route, the same agent over `ssh -W 127.0.0.1:<port>` for an SSH route, and a request through the relay tunnel for a relay route; `sendToNode` for the hub's own requests.
- `routes/relay.ts`: the hub's relay tunnels, one per machine, opened on use and retired when idle (the relay cost rule below). The tunnel itself is `../relay/tunnel-client.ts`.
- `route-choice.ts`: which of a machine's routes a probe uses.
- `enroll.ts`: the three ways a machine is added (pairing link, address and password, SSH), and the relay route a machine offers next to the one it was added by.
- `host.ts`: the live state and the probe schedule, add, rename, Use for Auto, retry and remove.
- `http.ts`: `/api/openchamber/nodes`. `wiring.ts` builds all of it and the machine-side routes for `runtime.ts`, and exports the three module-level hooks `runtime.ts` hands to code built before it (`mergeMachineSessions`, `openMachineFetch`, `gateMachinePush`).
- `paths.ts`: directory keys `/nodes/<nodeId><machine path>` and back, `adaptSessionRecord` and `adaptEventPayload`, and the host's refusal of a key (`refuseNodeDirectory`).
- `path-fields.ts`: `QUERY_PATH_FIELDS` and the `BODY_PATH_FIELDS` route table, and their translation.
- `policy.ts`: the hub-only, read-only and refused route lists.
- `dispatcher.ts`: routing a request to a machine, translation in, the forwarder, adaptation out.
- `sessions.ts`: each machine's session list, the session index of machines and the `nodes` mark.
- `events.ts`: the event and control-stream connections of each machine.
- `no-transit.ts`: the machine-side refusal of a hub that reaches past this server.
- `push-rule.ts`: who sends a turn's push, and the `via` mark that decides it.
- `turn-messages.ts`: which user message a turn answers and which message a command created, read from OpenCode's inbox events.
- `answer-rewriter.ts`: the streaming rewrite of directory fields in a machine's answers.

## Invariants

- The hub's token is in no answer, log line or error text, and never in `nodes.json`.
- One row per machine: a machine is identified by its `serverId`, and adding a machine whose `serverId` is registered updates that row's routes, client id and token. The token issued last replaced the earlier one on the machine (the machine's dedupe key for a hub is `hub:<hub serverId>`).
- Before anything is saved, `/health` on the route gives the `serverId` the pairing link named, if it named one, and the client record the machine issued says `clientKind: 'hub'`. A machine that answers its own `serverId` is refused as "this computer".
- A password or a pairing secret goes over plain `http` only to a loopback or private address (`assertSafeToSendSecret`); anything else needs `https`.
- SSH runs with `BatchMode=yes` and `StrictHostKeyChecking=accept-new`, as the desktop's SSH instances do: keys or an agent only, a login that would ask a question fails, and a host key that changed fails.
- "Install OpenChamber there if needed" uses `../ssh/remote-openchamber.ts`, the same install and start steps the desktop's SSH instances run: it installs `@openchamber/web` at the hub's own version with bun or npm when no OpenChamber of that version is there, starts it on the given port bound to loopback when nothing answers there, and then pairs through `connect-url` as without install. `OPENCHAMBER_NODE_INSTALL_SPEC` replaces the package to install, for testing a build that is not published.
- With no machine registered nothing runs: no probe, no connection, no SSH process, no relay tunnel.
- A relay route is `{ relayUrl, serverId, hostEncPubJwk }` with a P-256 public key (`kty: 'EC'`, `crv: 'P-256'`, `x`, `y`); the registry drops any other shape. That key is the trust anchor of the tunnel, as on a phone: only the machine holding its private key completes the handshake. A machine has at most one relay route, and relay routes sort after the others.
- The hub holds one relay tunnel per machine at a time. Enrollment, probing, Retry and removal all go through the same `RelayTunnels`, because the relay keeps one client leg per device and server and a second dial would replace the first (`4002`).
- The bearer travels inside the tunnel as an ordinary `authorization` header; the relay sees only ciphertext.
- With the policy's `remoteMachines` off, `/api/openchamber/nodes` answers 403 `enterprise_mode`, no machine is probed or added or removed (each probe and each queued change checks the policy when it runs, and a blocked probe looks again after 5 minutes, so turning the policy back on resumes probing), and on the machine side a hub cannot pair and an existing hub token authenticates nothing.
- Removing a machine asks it to revoke the hub's client record with the hub's own token, then forgets the record and the token. The answer says `revoked: false` when the machine could not be reached, so the UI can say the token stays valid there.

## Probing

A probe of one route is `GET /health` with a `serverId` match, then `GET /api/openchamber/node/status` with the hub's bearer (5 seconds each, 15 through the relay, whose first request also pays for the tunnel and its handshake). A machine without `/api/openchamber/node/status` is `needs_update`. Projects are read at most once a minute.

Route choice (`route-choice.ts`) is the phone's rule. The non-relay routes are probed at once, and the winner is the first in stored order that answers, so a later route that answers sooner waits for the earlier ones to fail. The relay is probed once the others had a 1.5-second head start, or at once when they all failed sooner; whichever answers first then wins. A route that answers with another `serverId` is dropped for that round. When nothing answers, a refused token or a `serverId` mismatch on any route makes the machine `refused`, anything else `unreachable`. `NodeView.route` names the winner's kind.

A machine online on a direct or SSH route is probed again every 10 seconds while its control stream is not connected, and every 60 seconds while it is: the stream brings slots and models as `openchamber:node.status` (`acceptStatus` takes a status only with the `serverId` the record pinned), and the slow probe keeps reachability and the projects fresh. When the control stream drops, the hub probes at once and returns to 10 seconds. A failure waits 15 seconds, doubling to 5 minutes.

## Relay cost rule

A relay tunnel keeps the relay's Durable Object for that machine awake, and the hub pays for it in relay load, so a machine reached through the relay holds no permanent tunnel:

- The relay is probed only on demand: listing the machines (the Machines page polls the list; a probe runs when the last check is 10 seconds old), Retry, and adding the machine. The one exception is a machine that was just online on a direct or SSH route: when that route stops answering, the next scheduled probe may fall back to the relay, so a blocked route shows up as a route change and not as an outage.
- Scheduled probes of a machine on the relay ask only its other routes, every 5 minutes, and switch back when one answers. A machine with only a relay route has no scheduled probe at all.
- A scheduled probe that finds the other routes still down leaves the relay state as it was: the last reach, route and check time stay. A machine turns `unreachable` only after a probe that tried the relay failed.
- A client wants a machine's tunnel when it reads the global session list (every registered machine), or sends a request the dispatcher routes to that machine (`want`). A want lasts 5 minutes. The event and control-stream connections of a relay-only machine are open only while it is wanted and online; each holds a request open on the tunnel, so the tunnel retires 5 minutes after the last want ended and the streams closed. Direct and SSH machines keep both connections for as long as they are registered and online.
- `routes/relay.ts` counts the requests in flight on each tunnel, an open answer body (an event stream) included, and retires the tunnel 5 minutes after the last one ended. Retiring closes the hub's socket to the relay with a normal close (1000); the relay then retires the machine's data socket with its own retire frame. Removing a machine retires its tunnel at once.
- A tunnel the relay refused for good (`4010` auth failed, `4002` replaced by another client, `4029` limit reached) is parked, and requests fail at once for a minute; the first request after that minute makes one fresh attempt. Retry makes it at once.
- A timed request through the relay (a probe, Retry, enrollment) keeps its deadline until its answer body ends; at the deadline the hub cancels that stream and the tunnel loses that user. An untimed request (an event stream) has no deadline and ends when its reader cancels it.
- Removing a machine invalidates its probe in flight: a route attempt that starts after the removal, such as the relay after its head start, is refused before it dials.
- In enterprise mode the hub uses only the relay the policy pins (`relayUrl` or `OPENCHAMBER_RELAY_URL`, read through `../relay/service.ts`), and none without a pin: a tunnel to any other relay is not opened, an open one is retired at its next use, and its reconnects never dial. The relay route then fails with `relay_not_allowed` and the machine's other routes still answer. Enrollment saves no relay route the pin refuses.

## Adding through the relay

A pairing link carries its relay as `{ relayUrl, serverId, hostEncPubJwk }`; a v3 link carries the key compressed (`pairing-link.ts` decompresses it, ported from the UI's `p256Point.ts`) and leaves out the relay URL when it is the hosted one. The hub redeems the link over its direct addresses first, in priority order, and over the relay when none of them answered (an address that needs https, or one where another OpenChamber answers, counts as not answering; the pairing secret is sent only after `/health` named the right server). When nothing answered and some address named another server, the error is `server_mismatch`. A link with only a relay redeems through the relay.

After any enrollment, by link, password or SSH, the hub reads the machine's `GET /api/client-auth/connection/candidates` with its new bearer and saves the listed relay candidate, or the link's own relay when the list has none, as a second route behind the one it was added by. Before saving it sends one status request through the relay with the bearer: a bearer that arrives through the relay marks the hub's client record `usesRelay` on the machine, and that record is the demand that keeps the machine's relay host running. A machine whose relay host is down at that moment still gets the route; it answers once something else (a phone, a pairing link) brings its host up.

## Routing

A request under `/api/` goes to machine `N` when its `directory` or `location[directory]` query or its `x-opencode-directory` header names a key under `/nodes/<N>` (decoded once, the spaces way; a repeated header is `invalid_directory_header`), or when it names no directory at all, its path is `/api/session/<id>` or `/api/openchamber/sessions/<id>` or below, and the session index says `N` holds that id. Before such an id-only request leaves, the hub asks its own OpenCode for the id (`GET /session/<id>`; a request waits at most 1.5 seconds, while the lookup itself runs until it settles and every request for that id in the meantime shares it; after the wait the request goes to whoever owns the id then, which may be the hub or another machine than the first guess): when the hub holds it, the request stays on the hub and the index gives the id to the hub, dropping the machine's copy from its cached list; when the hub does not, the answer is remembered (the last 10,000 ids) and the machine gets the request; when the hub's OpenCode cannot answer in time or has no port yet, the index decides. Every named directory must then be a key of that same machine, else 400 `directory_outside_node`, so a mix of a machine and the host, two machines, or a machine and a space never forwards. An id the index of machines holds that a space also claims is 409 `session_id_conflict`. An unknown machine is 404 `node_not_found`; one whose last probe found it unreachable, refused or in need of an update is 503 `node_unreachable` at once, with nothing sent. The dispatcher runs in `routeRemotes` right after the spaces dispatcher and before feature routes and the OpenCode proxy, and passes on when the policy turned machines off; the body parser skips every request it routes.

## Translation

**In.** The routing fields and the declared path parameters (`QUERY_PATH_FIELDS`: `directory`, `location[directory]`, `path`, `cwd`, `root`, `file`, `worktree`, `target`) lose the key prefix. A value that is not a key stays as it is (a relative path, or a machine path the UI already had); a key of another machine, a malformed `/nodes/...` value or a `/spaces/...` value is 400 `directory_outside_node`. The directory header goes out URI-encoded with `x-opencode-directory-encoding: uri`. For the routes of `BODY_PATH_FIELDS` only (session create, fork and move, OpenChamber's session send and fork, the queue's enqueue, terminal create, every `/api/fs` and `/api/git` route that names a path in its body (the status, project and worktree batches' `directories` included), and the prompt and command routes with no field at all), the hub reads the JSON body (at most 50 MiB, the limit the hub's own parser gives `/api/fs` and `/api/git`, so no route loses room by going to a machine; else 413 `body_too_large`; not JSON is 400 `invalid_body`), translates the listed fields by the same rule, an array of paths entry by entry, and sends the new body with its own `content-length`. A relative path is not a key and passes unchanged, so a field that holds a relative path on some routes is declared too. A field that is not listed, such as a file's `content` or a prompt's text, is never rewritten, and every other body streams untouched, so a file whose text holds its own key arrives byte for byte.

**Out.** The JSON answers of the session family (list, get, create, fork, update, children; at most 8 MiB; a bare record, `{ data: record }` or `{ data: [...] }`) pass through `adaptSessionRecord`: `location.directory` and `location.project.directory` become keys, and `location.project.id` becomes the id the UI's `createProjectIdFromPath` gives the project key. A few answers name directories the client matches against the keys it sent; they stream through `answer-rewriter.ts`, which rewrites only the string values at declared JSON paths, line by line for NDJSON, with no size cap and nothing held back (an NDJSON answer line by line, each line parsed on its own, so a malformed line passes unchanged with one warning per answer and the lines after it are still rewritten): the queue (`session.directory`, `sessions[].directory`, so a take answer that carries the taken items' attachments is never refused after the machine removed them), `/api/git/status/batch` (each NDJSON line's `directory`), and `/api/git/projects` and `/api/git/project-worktrees` (`projects[].directory`, `projects[].root`, `projects[].worktrees[].path`). Nothing else in an answer is rewritten. A machine path becomes a key only through `nodeKeyOf`: a POSIX path is appended to `/nodes/<id>`, a Windows drive path gets one slash before the drive, and the way back drops it.

The host's directory gate refuses a key under `/nodes/` before it looks at the disk, so a request that slipped past the dispatcher (machines turned off, a body field) never reads a folder of that name on the hub.

## Policy

`policy.ts`, the counterpart of the spaces lists. Hub only, 403 `host_only_route`: auth, client auth, settings, themes, push, notifications, guests, system, voice, TTS, dictation, credentials, integrations, the tunnel, and the hub's own machines and spaces routes. Read only, 403 `node_read_only_route` for anything but GET and HEAD: providers and projects, which change in the machine's own window. Refused, 403 `refused_across_boundary`: `/api/fs/preview`, `/api/fs/serve`, `/api/preview/proxy`, so a machine's file never renders as a page under the hub's origin. Everything else is forwarded, the machine's own sign-ins for GitHub, Linear and trackers included.

## Sessions

`sessions.ts` reads each machine's `GET /api/session?origin=own` in pages of 100, at most 10 pages, 10 seconds and 8 MiB a page, at most once per 2 seconds per machine, when a client reads the first page of the global list. A machine that is not online keeps its last list marked `stale` (or `unknown` if there never was one) and is not asked. Records pass the ownership rules of `../upstreams/session-index.ts` (a machine path, never under `/nodes/` or `/spaces/`), then `adaptSessionRecord`, then the proxy's allowlist. The hub's own id always wins: the index learns the hub's ids from every first page, every `session.created` of the hub and every id-only request the hub's OpenCode answered for (see Routing), and a machine's record with one of them is dropped, also from the list already cached. Among machines the first to list an id holds it until it is removed from the registry; another machine's record with that id is left out and counted in its mark's `conflicts`. The merge runs after the spaces' merge, so a space's ids count as the hub's.

The first page carries `nodes: [{ id, name, state, conflicts, reach, route, slots, projects }]`, one entry per registered machine, and `nodes: []` when none is registered, so the UI can tell an empty list from a server that does not merge machines; only a server where the policy turned machines off leaves `nodes` out. `reach` is `checking` reported as `unreachable` until the first probe answers. Each project carries its key, its machine path, its name and identity, and `hubProjectDirectory`: the hub project whose `origin` remote gives the same repository identity, read from the hub's own registered projects at most once a minute, or null.

## Events

`events.ts` opens, per machine, one connection to `/api/event?origin=own` and one to `/api/openchamber/events?origin=own`, with the backoff and stall timers of `../upstreams/event-sources.ts`. An event passes the index's rules for that machine, then `adaptEventPayload` (the event's and the carried session's locations become keys), and enters the hub's global hub with `nodeId` and the key of its directory, so only subscribers that asked with `{ remotes: true }` see it: the WS bridge, the watcher (status, unread, notifications) and the SSE proxy. The session assist, goals, the message queue, permission auto-accept and the other hub features that act on the hub's OpenCode by directory never see a machine's events. On connect the hub seeds statuses from the machine's `/api/sessions/status?origin=own`, which leaves out the sessions of that machine's own machines and spaces, and injects `openchamber:node-stream` with `{ nodeId, state: 'connected' | 'disconnected', wasReady }`, so a client re-reads that machine. On the control stream, `openchamber:message-queue.updated` and `openchamber:auto-review.updated` pass for sessions the machine speaks for, with the directory turned into a key and `nodeId` added, broadcast as remote events; `openchamber:node.status` updates the machine's live state; `openchamber:dispatch.outbox` is the hint for the outbox reader of step 6. Every other control event is dropped. The set of connections follows the registry and the live state on every change and every 15 seconds.

## Push notifications

One side sends a turn's phone and web push (`push-rule.ts`). A prompt or command a hub carries makes the machine record a mark for the user message it creates, `metadata.openchamber.via[<messageId>] = { hub, notified: null, at }`; the hub is the server id of the hub's client record, never a body field. The message id comes from OpenCode's own records, never a guess (`turn-messages.ts`, fed by the wire events on both sides):

- a prompt carries its id (`id` in the body); the hub's dispatcher reads it and sends it in `x-openchamber-via-message`, which the machine trusts only on a hub's request;
- a command carries none (OpenCode 2.4.5's `session.command` takes no id and answers 204), so the machine watches the session's `session.inbox.enqueued` events with a user item from the moment the command arrives, waiting up to 2 seconds after the answer for the event, and records the mark when exactly one user message was enqueued; none (a command that prompts a subagent's session or nothing) or two (a prompt sent at the same moment) leave no mark, and the machine pushes for that turn as for its own.

A turn's message is the user message OpenCode last delivered into that session (`session.inbox.delivered` of an item that was enqueued as a user message); the turn-end record of OpenCode 2 names no parent message, so this is the only link. Marks are kept per message, the newest 20 of a session, pruned inside the same serialized metadata update that adds one, so a second hub prompt never replaces the mark a waiting turn reads. A `notified` write happens only over the same mark still undelivered: the machine's in its serialized update, the hub's through the machine's `metadata/compare-and-set` route (read, compare, write; again on a conflict, at most three times), so a late write never recreates a pruned mark or marks one that changed meanwhile. At a turn's end:

- the hub, for a machine's session, reads the turn's mark through the machine's metadata route and sends only when there is one, its `hub` is the hub's own server id and `notified` is still null; after a push that went out it writes `notified: 'hub'` under that message;
- the machine, for its own session, sends at once when the turn has no mark (a prompt sent on the machine, or a turn whose message is unknown), and otherwise waits 30 seconds, reads again, and sends unless the hub's `notified` is there by then (a mark pruned during the wait counts as not delivered), writing `notified: 'machine'` under that message after a push that went out.

A push "went out" when at least one web-push subscription, APNs device or push-relay device result (`ok: true`) accepted it; a fan-out that every gate suppressed or every send failed leaves `notified` null, so the other side's fallback still fires. So a turn gets one push, late by up to 30 seconds when the hub is away, and two only if the hub's write is lost after its push went out. A window that is open shows its own in-app notice as before; the rule gates only the push fan-out. A message the hub adds to the machine's queue leaves no mark: its message id exists only once the queue sends it, so the machine pushes for that turn. The hub reads a machine session's title and last reply through the machine's session routes, the way a space's are read.

## No transit

A machine answers a hub from its own state only; see `../node-self/DOCUMENTATION.md`. `no-transit.ts` authenticates a client bearer only on the routes where it matters (a directory under `/nodes/` or `/spaces/`, the spaces prefix, the session list and the status snapshot, the event and control streams, and every route by session id), marks a hub's request so neither the spaces' dispatcher nor the machines' one ever forwards it (an id this machine's index places on another machine or a space is answered from here), and sets the hook `own-origin.ts` `wantsOwnState` asks, so a route registered before the dispatchers, such as `/api/sessions/status`, answers a hub bearer from this machine's own state too; it remembers which tokens were a hub's, and refuses an upgrade from one of those that names another machine or a space before the spaces' upgrade handler runs. A relay socket authenticates with a URL token instead of the bearer and is not covered by that check; sockets to machines are step 4.

## Decisions

### Why OpenSSH's own multiplexing and not the spaces' SSH connections

`spaces/places/ssh-connections.ts` is built around a Docker host string and leases per space. A machine needs one destination and a `-W` stream per pooled socket, which `ControlMaster=auto` with a 60-second `ControlPersist` gives directly. The control socket lives in `<dataDir>/nodes/ssh` (mode 0700); when that path would exceed the socket path limit, SSH runs without multiplexing rather than failing.

### Why direct requests name the host and port and not only the agent

The SSH agent opens its own stream in `createConnection`, so a request through it needs no target. A plain `http.Agent` does need one: without `hostname` and `port` Node (and Bun) dial `localhost:80`. `RouteConnection` carries both for every route.

### Why scheduled probes leave the relay alone and not probe every route

Probing the relay every 10 seconds would keep every relay machine's tunnel, and its Durable Object, awake for as long as the hub runs, whether anyone looks at the machine or not. Asking on demand costs a first probe of up to a few seconds when the page opens, and the page shows the last state meanwhile.

### Why a refused tunnel waits a minute and not reconnects on its own

The UI's tunnel waits for an `online` or foreground event after `4010`, `4002` or `4029`; a server has neither, and a timed loop on `4029` only counts against the same limit. The hub's own probe and Retry are the wake events, held to one attempt a minute.

### Why direct and SSH connections stay in `transport.ts`

Both share the agent request code and the private-address lookup there; moving them to `routes/` would split one small file in three without a boundary of its own. The relay route has its own lifetime and lives apart.

### Why the token and the record live in two files

The record is read for every list and probe and may be copied into a bug report; the token is read only to make a request. Keeping the token out of `nodes.json` means the record can be shown, logged or exported without carrying a credential.
