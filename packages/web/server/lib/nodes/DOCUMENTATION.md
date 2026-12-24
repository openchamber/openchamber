# Machines (hub side)

Squad requests in the workflow agent outbox are handled before turn
completion. The hub checks the machine and active claim before serving
them. `workflow-agent.pool-reply` and `workflow-agent.pool-notice` require
agent access like a new prompt.

Squad selection reads the current status before assigning work. A machine
without `node.squad.v1` cannot count as a busy candidate: waiting for a
slot there would never help. Saved placements and repeat prompts can
outlive a version change, so admission checks the capability again.

## Ownership

`result-delivery.ts` offers session results to the receiving hub's Watch
policy after restoring machine provenance. A committed deferred report counts
as delivered. OpenCode answers HTTP 200 on an idempotent retry of the same
synthetic ID, so a lost ACK does not keep a finished delegation open. On HTTP
409, `../opencode/synthetic-conflict.ts` retries the same ID once to reconcile
OpenCode's concurrent promotion race (which then answers 200); a persistent 409
fails delivery so a genuinely conflicting result stays unacknowledged in the
machine's outbox while later results still go through.

The hub side of other machines: the registry of machines this server knows, the routes it reaches them by, adding and removing a machine, and their live state (reach, slots, projects). A machine is another OpenChamber server; it answers about itself through `../node-self/` and issues the hub's token through `../client-auth/`. In code a machine is a `node`; in the UI it is a "machine".

- `claims-store.ts`: `<dataDir>/nodes/claims.json`, which machine holds a session id that more than one machine lists (see *Sessions*).
- `registry.ts`: `<dataDir>/nodes/nodes.json` (the records) and `<dataDir>/nodes/credentials.json` (per machine the hub's `oc_client_` token and the window's secrets), both mode 0600, written through a temporary file and a rename, one mutation at a time across processes (`registry.lock`, the same exclusive lock file the settings use, plus an in-process queue per directory). Adding or updating a machine refuses a route that is not valid (a relay address with a fragment, for one); reading the file leaves out only a saved route that is not valid, with a warning, and keeps the machine and its other routes.
- `windows.ts`: the window half of a record (`windows`, one entry per way a window reaches the machine, each with its own host id), the part the desktop shell reads and writes: what a window needs to switch to the machine or open it in its own window (address, relay, the desktop's SSH instance settings, and in `credentials.json` the window's client token, request headers and stored SSH passwords). The Electron main process reads it synchronously at start and writes it through the same registry writer; `importDesktopSettings` brings the `desktopHosts` and `desktopSshInstances` of `settings.json` over once.
- `transport.ts`: a route connection per machine: an `http`/`https` keep-alive agent for a direct route, the same agent over `ssh -W 127.0.0.1:<port>` for an SSH route, and a request through the relay tunnel for a relay route; `sendToNode` for the hub's own requests.
- `routes/relay.ts`: the hub's relay tunnels, one per machine, opened on use and retired when idle (the relay cost rule below). The tunnel itself is `../relay/tunnel-client.ts`.
- `route-choice.ts`: which of a machine's routes a probe uses.
- `enroll.ts`: the three ways a machine is added (pairing link, address and password, SSH), a fourth for another source of machines (`external`: the source names the routes and server id and obtains the hub's client token over the route itself; the same checks as the others run around it), linking a saved window (`link`: the window's device token is exchanged on the machine for a hub token, or a hub client is created on a machine with no UI password), and the relay route a machine offers next to the one it was added by.
- `host.ts`: the live state and probe schedule, add, rename, inclusion in auto machine selection, the agents switch, retry and remove.
- `http.ts`: `/api/openchamber/nodes`. `wiring.ts` builds all of it and the machine-side routes for `runtime.ts`, takes an optional `extend` (a `MachinesExtension` built from `MachinesHubAccess`: routes registered after the machines routes and a guard that runs first in `routeRemotes`) so features beside the hub, such as `../machine-work/`, use the hub without this module knowing them (the access includes `addNode` for an `external` enrollment and `listNodes`; the extension's optional `beforeRelayDial` runs before a new relay tunnel opens, so a source can wake a machine whose relay host sleeps, and its optional `hiddenSources` keeps machines of a source that is turned off out of `registry.list()` without deleting them), and exports the three module-level hooks `runtime.ts` hands to code built before it (`mergeMachineSessions`, `openMachineFetch`, `gateMachinePush`).
- `paths.ts`: directory keys `/nodes/<nodeId><machine path>` and back, `adaptSessionRecord` and `adaptEventPayload`, and the host's refusal of a key (`refuseNodeDirectory`).
- `path-fields.ts`: `QUERY_PATH_FIELDS` and the `BODY_PATH_FIELDS` route table, and their translation.
- `policy.ts`: the hub-only, read-only and refused route lists.
- `dispatcher.ts`: routing a request to a machine, translation in, the forwarder, adaptation out.
- `sessions.ts`: each machine's session list, the session index of machines and the `nodes` mark.
- `events.ts`: the event and control-stream connections of each machine.
- `no-transit.ts`: the machine-side refusal of a hub that reaches past this server.
- `push-rule.ts`: who sends a turn's push, and the `via` mark that decides it.
- `project-name.ts`: the project a notification about a machine's session names (see *Push notifications*).
- `turn-messages.ts`: the stage of the own event stream that stamps an execution's end with the user message it answered, the window that finds a command's message, and the pending hub admissions a turn's push decision waits for.
- `answer-rewriter.ts`: the streaming rewrite of directory fields in a machine's answers.
- `preview-host.ts`: the preview host name, kept free of imports because `../security/request-security.ts` reads it while loading and `preview-listeners.ts` imports that module through `../upstreams/sockets.ts`.
- `preview-listeners.ts`: the loopback listeners the hub binds for a browser on its own computer to open a machine's dev server.
- `machine-work.ts`: the hub's part of the control service's actions (see *Delegation*): `target` on `session.create` and `models.search`, `machines.list`, auto machine selection, and the session actions by id that reach a machine's session.
- `delegation.ts`: `WorkTarget` parsing, the control call to a machine, finding a project's folder there, and starting a delegated session. `delegations.ts`: `<dataDir>/nodes/delegations.json`. `auto.ts`: candidates and their order for auto machine selection. `outbox-reader.ts` and `result-delivery.ts`: collecting a machine's results and delivering them into the hub's sessions. `projection.ts`: nesting a machine's session under its hub parent.
- `satellites.ts`, `satellites-routes.ts`, `satellites-wiring.ts`: projects a machine keeps ready (see *Satellites*): the binding in the record, the hub's routes for it, and the machine side built next to it.
- `guests.ts`: what the hub's window may read of a machine's extensions: the list, one package file, one call (see *Extensions of a machine*).

## Invariants

- The hub's token is in no answer, log line or error text, and never in `nodes.json`.
- One row per machine: a machine is identified by its `serverId`, and adding a machine whose `serverId` is registered updates that row's routes, client id and token. The token issued last replaced the earlier one on the machine (the machine's dedupe key for a hub is `hub:<hub serverId>`). A record can hold the window half, the hub half, or both. A window whose `serverId` is not known yet (a direct address saved by an older desktop) is its own row until linking learns the `serverId`; then it joins the row with that `serverId`, which keeps its id, so session keys `/nodes/<id>` stay valid. Joining keeps every window of both rows (a direct address and an SSH instance of the same server stay two ways in, each with its token, headers and SSH settings), so no host id a window or the start-up default names ever disappears.
- `registry.list()` gives only records with a hub half (`clientId` and `serverId` set), so probing, sessions, events, the dispatcher and Auto never see a window-only record. `registry.machines()` gives every record, for the Settings list and the desktop shell.
- The hub half and the window half are separate credentials: the hub's token is a `hub` client (no transit, off under the machine's `remoteMachines`), the window's token is the desktop's own client. Removing a machine removes both. When the desktop drops the last window of a record that has a hub half, the record keeps its routes and token, is marked `removal: 'pending'` (no probes, no sessions), and the shell asks the hub to finish (`DELETE /api/openchamber/nodes/<id>?pending=1`). The hub removes it only if it is still pending and windowless and the machine revoked the token; otherwise the row says removing did not finish, and Remove tries again. A window added back clears the mark.
- The desktop's host list is saved as a patch of the hosts it changed (`desktopHostsPatch`), and a list save never drops an SSH window: SSH windows change only through the SSH instance list. A list read before another save therefore cannot undo that save.
- The live state remembers the route a probe verified by its value, not its position. When that route is no longer in the record (an address was edited), the state drops to checking and a probe runs before any request with the token.
- A window whose `/health` names a server the hub already holds (a machine added by a hub link, then reached through an SSH alias) joins that record and keeps its hub credential; no second hub login is asked for. A record whose token the machine refuses is linked again with the window's current device token.
- Editing a window of a linked machine moves the hub's routes that came from that window to the new address and headers. The hub still checks `/health` for the record's `serverId` on every route before it sends its token, so a new address that answers for another server never gets the credential.
- Import accepts what the old writer accepted (no length limit on addresses); an entry that cannot be saved is left out alone and the rest of the list is imported.
- Before anything is saved, `/health` on the route gives the `serverId` the pairing link named, if it named one, and the client record the machine issued says `clientKind: 'hub'`. New hub pairing links include the `serverId` even when they contain only a direct address. A machine that answers its own `serverId` is refused as "this computer".
- A password or a pairing secret goes over plain `http` only to a loopback or private address (`assertSafeToSendSecret`); anything else needs `https`.
- SSH runs with `BatchMode=yes` and `StrictHostKeyChecking=accept-new`, as the desktop's SSH instances do: keys or an agent only, a login that would ask a question fails, and a host key that changed fails.
- "Install OpenChamber there if needed" uses `../ssh/remote-openchamber.ts`, the same install and start steps the desktop's SSH instances run: it installs `@openchamber/web` at the hub's own version with bun or npm when no OpenChamber of that version is there, starts it on the given port bound to loopback when nothing answers there, and then pairs through `connect-url` as without install. `OPENCHAMBER_NODE_INSTALL_SPEC` replaces the package to install, for testing a build that is not published.
- With no machine registered nothing runs: no probe, no connection, no SSH process, no relay tunnel.
- A relay route is `{ relayUrl, serverId, hostEncPubJwk }` with a P-256 public key (`kty: 'EC'`, `crv: 'P-256'`, `x`, `y`); the registry drops any other shape. That key is the trust anchor of the tunnel, as on a phone: only the machine holding its private key completes the handshake. A machine has at most one relay route, and relay routes sort after the others.
- The hub holds one relay tunnel per machine at a time. Enrollment, probing, Retry and removal all go through the same `RelayTunnels`, because the relay keeps one client leg per device and server and a second dial would replace the first (`4002`).
- The bearer travels inside the tunnel as an ordinary `authorization` header; the relay sees only ciphertext.
- With the policy's `remoteMachines` off, `/api/openchamber/nodes` answers 403 `enterprise_mode`, no machine is probed or added or removed (each probe and each queued change checks the policy when it runs, and a blocked probe looks again after 5 minutes, so turning the policy back on resumes probing), and on the machine side a hub cannot pair and an existing hub token authenticates nothing.
- A record's `agents` says whether this hub's agents may use the machine (`PATCH /api/openchamber/nodes/<id> { agents }`, the row's "Agents can use this machine"). A record created by enrollment or by a desktop window starts with `false`; adding the same server again keeps the value; a stored record without the field reads as `true`, and the next write stores it. While it is `false`, nothing an agent calls reaches the machine or names it: `machines.list` leaves it out, an explicit `target: { kind: 'node' }` on `session.create`, `models.search`, the targeted actions and a workflow `agent()` is refused with 403 `agents_off`, and so is every action by session id on a session that machine holds or that was delegated there, including a workflow agent's start or follow-up from a saved placement. Agents' Auto skips it without naming it among the machines passed over, and `session.list mine` shows a child there as refused without asking the machine. The one check is `delegation.resolveNodeForAgents`, which only agent paths call; `autoCandidates` takes `caller: 'agent' | 'person'`. The person's own use stays: the machine's sessions, routes and dispatcher, the composer's Auto (`caller: 'person'`) and satellites ignore the switch.
- Removing a machine asks it to revoke the hub's client record with the hub's own token, then forgets the record and the token. The answer says `revoked: false` when the machine could not be reached, so the UI can say the token stays valid there.

## Saved windows and linking

On a computer that runs the desktop app, the one list of machines is this registry. The desktop shell reads `windows.ts` at start, before any window opens, and writes every change of its host list there; `settings.json` keeps only which machine a window opens at start. Its `desktopHosts` and `desktopSshInstances` are imported once (`importedDesktopHosts` lists the host ids already imported, so a machine removed later does not come back, and a host an older build adds after a downgrade is imported on the next start) and are never written again, so an older build after a downgrade finds the list it had.

The hub links every window that has no hub half: at start, and whenever the desktop writes or imports its list (`POST /api/openchamber/nodes/link`, sent by the main process with its local token). On desktop startup the import runs once the local server address is known, so the request reaches a server that was already running as well. Linking tries the window's routes (its direct address with its request headers, its relay, or for an SSH window the desktop's own forward), reads `/health`, and asks the machine for a hub token with the window's device token (`POST /api/client-auth/clients/hub-exchange`), or creates a hub client directly when the window has no token (a machine with no UI password). A machine that does not know the exchange is marked `hubLink: 'needs_update'`; its row says to update it, and the next start tries again. An unreachable machine stays pending with the failure in its row.

An SSH window reaches the machine through the route `{ kind: 'forward', hostId }`: the hub asks the desktop shell (`desktopSshForward`, a start option in the same process or a `sshForward.open` request over the server service's control channel) for the local port of that SSH instance's forward. The shell answers only the port of a forward that is already up; the hub never starts an SSH connection (install, remote server start, askpass). SSH connects only for the window's start-up default or when the person connects it. Until then the route fails with `ssh_not_connected`, and the machine's row says to connect it to see its sessions. When a forward becomes ready the shell asks the hub to link again, which also re-probes machines waiting on it.

Retry links again when the machine refuses its hub token and still has a saved window. If the target refuses the window's hub exchange with `account_access_revoked`, Retry returns that refusal for the Machines row. A successful exchange replaces the live state, so probes using the old token cannot overwrite the new status. The window keeps its own connection status.

## Probing

A probe checks `GET /health` for the expected `serverId` before sending the hub's bearer to `GET /api/openchamber/node/status`. The status must name the same server. Adding or linking a machine hands its verified connection and status directly to the host. A missing status endpoint on the verified machine means `needs_update`. The hub announces the route immediately. Project discovery runs separately and announces changed projects when available. When the machine's control stream carries `openchamber:worktree-changed`, the hub reads the project report again at once (`rereadProjects`: one reread waits per machine and starts after any read in flight), because the scheduled read is a minute away on a direct route and never comes on the relay, and the sidebar takes a machine's worktree names, branches and pins from that report. An `openchamber:settings-changed` that names a sidebar section setting (`changesNodeSidebar`) does the same. A worktree made outside OpenChamber (an agent's `git worktree add`) sends no such event, so while a machine on the relay is wanted, the event sync reads its report again once it is a minute old (`keepRelayProjectsFresh`); the tunnel is open for the want anyway, so this adds a request a minute, not a tunnel.

Non-relay routes are probed together. A successful route waits up to 150 ms for a higher-priority route that is still pending. The relay enters after 1.5 seconds, or immediately if all other routes failed. When nothing answers, a refused token or a `serverId` mismatch makes the machine `refused`; other failures make it `unreachable`.

Opening an offline machine shares one probe with concurrent requests. Repeated failed opens have a 2-second cooldown. Retry can interrupt the scheduled backoff even after a failed open. Unchanged machine metadata is checkpointed at most once a minute. Registry readers reuse parsed data while both files have the same inode and change time; this detects writes by the desktop process as well as the hub.

A machine online on a direct or SSH route is probed again every 10 seconds while its control stream is not connected, and every 60 seconds while it is: the stream brings slots and models as `openchamber:node.status` (`acceptStatus` takes a status only with the `serverId` the record pinned), and the slow probe keeps reachability and the projects fresh. When the control stream drops, the hub probes at once and returns to 10 seconds. A failure waits 15 seconds, doubling to 5 minutes.

A project marked `worktreesUnread` keeps the worktrees from the last report for the same machine, project ID and directory. The hub holds that report in memory. If the first read after startup fails, the sidebar shows no worktrees for that project until a read succeeds, even if the browser had cached its rows. Other projects and other fields update normally. An older machine sends the same empty array for a failed read and a successful empty read; the hub accepts it so a real removal still takes effect. An older hub ignores the flag and keeps its existing behavior.

## Relay cost rule

A relay tunnel keeps the relay's Durable Object for that machine awake, and the hub pays for it in relay load, so a machine reached through the relay holds no permanent tunnel:

- A relay-only machine gets one startup probe. Adding or retrying it marks its streams wanted. Listing the machines can also request a probe when the last check is 10 seconds old. A machine that was online on a direct or SSH route may fall back to the relay on its next scheduled probe.
- Scheduled probes of a machine on the relay ask only its other routes, every 5 minutes, and switch back when one answers. A machine with only a relay route has no scheduled probe at all.
- A scheduled probe that finds the other routes still down leaves the relay state as it was: the last reach, route and check time stay. A machine turns `unreachable` only after a probe that tried the relay failed.
- A client wants a machine's tunnel when it reads the global session list (every registered machine), or sends a request the dispatcher routes to that machine (`want`). A want lasts 5 minutes. The event and control-stream connections of a relay-only machine are open only while it is wanted and online; each holds a request open on the tunnel, so the tunnel retires 5 minutes after the last want ended and the streams closed. Direct and SSH machines keep both connections for as long as they are registered and online.
- Once a relay-only machine's want expires and its control stream closes, the hub cannot receive terminal notices from it. Window focus or a local terminal change still refreshes watched directories. Fresh demand for the machine can reopen its control stream and trigger a refresh on connect.
- `routes/relay.ts` counts the requests in flight on each tunnel, an open answer body (an event stream) included, and retires the tunnel 5 minutes after the last one ended. Retiring closes the hub's socket to the relay with a normal close (1000); the relay then retires the machine's data socket with its own retire frame. Removing a machine retires its tunnel at once.
- A tunnel the relay refused for good (`4010` auth failed, `4002` replaced by another client, `4029` limit reached) is parked, and requests fail at once for a minute; the first request after that minute makes one fresh attempt. Retry makes it at once.
- A timed machine request uses one deadline across waiting for a usable route, connecting, and reading the last byte. Version and session reads have 30 seconds. Shared route discovery gets at most 25 seconds across the direct head start, health check and status read, leaving time for the requested read. At expiry the hub aborts the request even if bytes are still arriving. A shorter caller deadline can expire while discovery continues for another caller. Untimed event streams end when their reader cancels them.
- Removing a machine invalidates its probe in flight: a route attempt that starts after the removal, such as the relay after its head start, is refused before it dials.
- In enterprise mode the hub uses only the relay the policy pins (`relayUrl` or `OPENCHAMBER_RELAY_URL`, read through `../relay/service.ts`), and none without a pin: a tunnel to any other relay is not opened, an open one is retired at its next use, and its reconnects never dial. The relay route then fails with `relay_not_allowed` and the machine's other routes still answer. Enrollment saves no relay route the pin refuses.

## Adding through the relay

A pairing link carries its relay as `{ relayUrl, serverId, hostEncPubJwk }`; a v3 link carries the key compressed and leaves out the relay URL when it is the hosted one. Candidates race only their identity checks. The hub redeems on one verified connection at a time. A fallback checked before a failed exchange must confirm its identity again. If the relay wins, pending direct addresses remain candidates for a later probe.

After saving a non-relay enrollment, the hub discovers the machine's relay in the background. An allowed relay from the link is usable immediately. A listed fallback is saved even if its tunnel is down. A successful identity check and authenticated status request through it mark the hub client `usesRelay` on the machine, which keeps that machine's relay host running.

## Routing

A request under `/api/` goes to machine `N` when its `directory` or `location[directory]` query or its `x-opencode-directory` header names a key under `/nodes/<N>` (decoded once, the spaces way; a repeated header is `invalid_directory_header`), or when it names no directory at all, its path is `/api/session/<id>` or `/api/openchamber/sessions/<id>` or below, and the session index says `N` holds that id. Before such an id-only request leaves, the hub asks its own OpenCode for the id (`GET /session/<id>`; a request waits at most 1.5 seconds, the lookup itself is aborted after 5 seconds, and every request for that id while it runs shares it; after the wait the request goes to whoever owns the id then, which may be the hub or another machine than the first guess; a lookup that failed or was aborted leaves the id to the index for 30 seconds without asking again, and those results are dropped when the hub's OpenCode event stream connects, since a lookup made before OpenCode was up says nothing; a lookup still running from before that moment does not put its answer back): when the hub holds it, the request stays on the hub and the index gives the id to the hub, dropping the machine's copy from its cached list; when the hub does not, the answer is remembered (the last 10,000 ids) and the machine gets the request; when the hub's OpenCode cannot answer in time or has no port yet, the index decides. An id-only request for an id no list has shown yet (a session created on a machine a moment ago, or one an agent or the CLI names without its folder) is not left to the hub at once: when the hub has machines, it asks its own OpenCode the same way, and when the hub does not hold the id it reads the machines' lists again (at most once a second, shared by every request waiting) and sends the request to the machine that lists it (`findHolder` in `sessions.ts`); an id found nowhere goes to the hub and is not looked up again for five seconds. Every named directory must then be a key of that same machine, else 400 `directory_outside_node`, so a mix of a machine and the host, two machines, or a machine and a space never forwards. An id the index of machines holds that a space also claims is 409 `session_id_conflict`. An unknown machine is 404 `node_not_found`; one whose last probe found it refused or in need of an update is 503 `node_unreachable` at once, with nothing sent. The dispatcher runs in `routeRemotes` right after the spaces dispatcher and before feature routes and the OpenCode proxy, and passes on when the policy turned machines off; the body parser skips every request it routes.

## Translation

`GET /api/openchamber/node/version` with a machine directory forwards to that
machine's `/api/version`. The hub's own version route runs before machine
routing.

`GET /api/openchamber/node/update-check` and `POST /api/openchamber/node/update-install`
with a machine directory forward to that machine's own `/api/openchamber/update-check`
and `/api/openchamber/update-install` (see *Policy*). The hub drops the directory and
the check's `installId` and `currentVersion`, and asks with `reportUsage=false`, so a
check from the hub never counts as a use of the machine. A transcript read can join a demand probe after an unreachable mark;
its 30-second deadline covers the probe and the response. Refused machines
and machines requiring an update still reject the request.

**In.** The routing fields and the declared path parameters (`QUERY_PATH_FIELDS`: `directory`, `location[directory]`, `path`, `cwd`, `root`, `file`, `worktree`, `target`) lose the key prefix. A value that is not a key stays as it is (a relative path, or a machine path the UI already had); a key of another machine, a malformed `/nodes/...` value or a `/spaces/...` value is 400 `directory_outside_node`. The directory header goes out URI-encoded with `x-opencode-directory-encoding: uri`. For the routes of `BODY_PATH_FIELDS` only (session create, fork and move, OpenChamber's session send, fork and markdown image grants, the queue's enqueue, terminal create, restart and force-kill (`cwd`), every `/api/fs` and `/api/git` route that names a path in its body (the status, project and worktree batches' `directories` included), walkthrough `generate` and `cancel` (`directory`), and the prompt and command routes with no field at all), the hub reads the JSON body (at most 50 MiB, the limit the hub's own parser gives `/api/fs` and `/api/git`, so no route loses room by going to a machine; else 413 `body_too_large`; not JSON is 400 `invalid_body`), translates the listed fields by the same rule, an array of paths entry by entry, and sends the new body with its own `content-length`. A relative path is not a key and passes unchanged, so a field that holds a relative path on some routes is declared too. A field that is not listed, such as a file's `content` or a prompt's text, is never rewritten, and every other body streams untouched, so a file whose text holds its own key arrives byte for byte.

**Out.** The JSON answers of the session family (list, get, create, fork, update, children; at most 8 MiB; a bare record, `{ data: record }` or `{ data: [...] }`) pass through `adaptSessionRecord`: `location.directory` and `location.project.directory` become keys, and `location.project.id` becomes the id the UI's `createProjectIdFromPath` gives the project key. A few answers name directories the client matches against the keys it sent; they stream through `answer-rewriter.ts`, which rewrites only the string values at declared JSON paths, line by line for NDJSON, with no size cap and nothing held back (an NDJSON answer line by line with the same field rewriter, reset at every line break, so no line is held or re-serialized whole; a line that is not one complete JSON value by the grammar, checked as it streams (a missing value, a missing comma, a bad number or literal, trailing text, an unknown escape, a short `\u` escape or a raw control character in any string, not only unbalanced brackets), or whose directory is longer than 64 Ki characters, passes as it came, and when its directory was read it is followed by an error line for that directory, `{ directory, error, code: 'node_answer_unreadable' }`, so the client settles that folder; one warning per answer): the queue (`session.directory`, `sessions[].directory`, so a take answer that carries the taken items' attachments is never refused after the machine removed them), `/api/git/status/batch` (each NDJSON line's `directory`), and `/api/git/projects` and `/api/git/project-worktrees` (`projects[].directory`, `projects[].root`, `projects[].worktrees[].path`), and `/api/dev-servers` (`servers[].directory`, the folder each listening process runs in, which the browser panel matches against the project keys), and `/api/git/integrate/*` (`repoRoot`, `state.repoRoot`, `state.tempWorktreePath`, `sessionsDirectory`, and `[].state.*` of the conflict list: Continue and Abort send that state back, and the UI routes them by its `repoRoot`, so a machine path left in it would run git on the hub). Nothing else in an answer is rewritten. A machine path becomes a key only through `nodeKeyOf`: a POSIX path is appended to `/nodes/<id>`, a Windows drive path gets one slash before the drive, and the way back drops it.

For `/api/fs/git-dirs`, the hub keys both `path` and `repositories[].path`. The Git panel uses each returned directory to read status. A bare machine path would send that read and subsequent Git operations to the hub.

The host's directory gate refuses a key under `/nodes/` before it looks at the disk, so a request that slipped past the dispatcher (machines turned off, a body field) never reads a folder of that name on the hub.

## Policy

Pairing is the trust decision for first-hop settings management. Existing hub
clients do not need to pair again: a paired hub can already create and prompt
a session on the machine, where the agent can use the machine's permitted
tools, including its shell. This does not override a tool restriction on the
machine or authorize transit. A settings operation still needs explicit route
admission, policy checks on both computers and a response that omits stored
credentials.

Replacing a custom provider's connection checks the selected machine's global
config, registered projects, and the projects and worktrees OpenCode knows.
OpenCode stores accounts by provider ID across projects. An independent URL
or inherited connection settings therefore require a new provider ID. The
original provider and its accounts stay in place in that case. An in-place
replacement removes the old accounts and request overrides before signing
in with the newly entered key. The form never reads the saved key or headers.

`policy.ts`, the counterpart of the spaces lists. Hub only, 403 `host_only_route`: auth, client auth, settings, environment variables and saved secrets, themes, push, notifications, guests, system, voice, TTS, dictation, credentials, integrations, the tunnel, and the hub's own machines and spaces routes. Read only, 403 `node_read_only_route` for anything but GET and HEAD: providers and projects, which change in the machine's own window. Refused, 403 `refused_across_boundary`: `/api/fs/preview`, `/api/fs/serve`, `/api/preview/proxy`, so a machine's file never renders as a page under the hub's origin, and `/api/fs/reveal`, which opens a file manager on the computer the server runs on. Open in editor is a desktop call with no server route; the UI leaves it out for a machine directory. Everything else is forwarded, the machine's own sign-ins for GitHub, Linear and trackers included.

Updating a machine is first-hop management on the same trust decision: the
hub may already run an agent with the machine's shell there. Exactly two
requests are open, `GET node/update-check` and `POST node/update-install`
(`machineUpdatePath`); any other method or path of that family, and the
hub's own `update-check` and `update-install` paths with a machine directory,
are 403 `host_only_route`. Enterprise mode refuses both with 403
`enterprise_mode`, on the hub before anything is sent and on the machine
(`../self-update/`), which also never reports usage for a hub's check. A
machine that answers these routes says so with the `node.update.v1`
capability, and the hub forwards either request only to such a machine
(409 `needs_update` otherwise), because an older machine does not refuse a
hub in enterprise mode itself; the UI offers the update only then, and tells the user to update
an older machine on that computer once. After the update starts, the UI polls
the machine's check through the dispatcher until the new version answers,
then retries the machine so the hub reads its new version and capabilities.

Usage follows the machine on the same trust decision. Of the `/api/quota`
family exactly six requests leave the hub: `GET quota/providers`,
`GET quota/extensions`, `GET quota/<provider>` (normalized meters, plan and
account label; the provider's token never leaves the machine),
`POST quota/<provider>/gift-reset/use`, so a Z.ai gift reset lands on the
machine whose usage is shown, and the Claude and Codex limit resets,
`GET quota/<provider>/limit-resets` and `POST quota/<provider>/limit-reset/use`,
so the list and the claim are the machine's too. Every other request of the
family, the usage credential routes above all, is 403 `host_only_route`:
Cursor, exe.dev and ZenMux keys are set up in the machine's own window.
Enterprise mode refuses the gift reset and both limit reset requests with 403
`enterprise_mode`; the machine marks these routes as hub requests (`marksHub`)
and refuses the credential routes from a hub, and the gift reset and the limit
reset requests from a hub in enterprise mode, itself (`../quota/routes.ts`). A
machine says it does both with the `node.quota.v1` capability; the hub
answers any quota request to a machine without it with 409 `needs_update`
and sends nothing, which the UI shows as the machine's needs-update state.
The limit reset requests also need `node.quota-limit-resets.v1`, so a machine
that predates them answers 409 `needs_update` instead of a 404.

### Why the hub uses aliases and not the machine's own update paths

The hub registers its own `/api/openchamber/update-check` and
`update-install` before machine routing, as it does `/api/version`, so a
request to those paths with a machine directory would check or update the
hub. The `node/` aliases cannot reach the hub's own update by mistake, and the
policy can list exactly which management requests leave the hub.

Internal machine routes return 403 `hub_internal_only` through the client
dispatcher: workflow agents, the outbox and its acknowledgement, slot
changes, satellite management, project file delivery, session move steps and secret card answers. The same refusal
applies to control bodies with `input.remoteOwner` or `input.requireSlot`.
These operations go through the hub's internal request port. A client
request already addressed to a machine does not confer the hub's authority
just because the dispatcher adds the hub's bearer.

## Sockets

`sockets.ts` takes the client's WebSocket upgrade for `/api/terminal/ws` and `/api/dev-tunnel` when its `directory` or `location[directory]` query or directory header names a key under `/nodes/<N>`; the same mixing rules as HTTP apply (`directory_outside_node`, `invalid_directory_header`), any other socket path is 404 `node_socket_unknown`, and with the policy's `remoteMachines` off it is 403 `enterprise_mode`. It claims the upgrade synchronously by rewriting `req.url`, so the host's own terminal and dev-tunnel handlers skip it, and puts the original URL back once they have passed (the next microtask), so the user is authenticated against the path and query the client sent, its `oc_url_token` included. A terminal socket is admitted exactly as the hub's own terminal (`terminal/socket-upgrade.ts` `createTerminalAdmission`): a UI session, a client bearer or URL token, a passwordless local origin, or a public tunnel's session, and a socket admitted by a tunnel session or by a paired client (its bearer, a hub's record, or a URL token minted for that client, resolved by `ui-auth` `socketCredentialOf` in the same order as admission) is closed when that session or client is revoked; without a UI password a local socket stays open to anyone the origin check lets in, and one that also carries a paired client's bearer or URL token is bound to that client the same way. The client's revocation is watched from admission on, so a client revoked while the hub dials the machine never gets the join, and the machine's socket is closed with 1008; revoking a client also voids the URL tokens minted for it. The dev tunnel is admitted as the spaces' sockets admit it. A request that is not a WebSocket handshake is 400 `invalid_websocket_handshake` before anything is dialed (`upstreams/sockets.ts`), translates the query, strips credentials from it and opens the machine's socket through the route connection (`openSocket`):

- direct and SSH: a `ws` client with the hub's bearer, `Host` as dialed and, for the terminal only, `Origin` equal to that host's origin, which is what the machine's terminal gate checks; the dev tunnel gets the bearer and no `Origin`. SSH dials over `ssh -W` like its HTTP requests.
- relay: the hub asks the machine for a URL token (`POST /auth/url-token` with the bearer, 60 s) and opens the socket through the tunnel with `oc_url_token` in the query; the relay host presents its loopback origin itself. A machine that issues no token (no UI password) is dialed without one.

Only after the machine accepted does the hub answer the client's upgrade, with the subprotocol the machine chose; a client that leaves while the hub dials, or whose upgrade fails, closes the machine's socket. Messages and a close the machine sends with its accept are kept until the join listens. The two sockets are joined message by message (`joinSockets` in `upstream-socket.ts`), as a state machine it can report (`state()`):

- **Endpoints** (client, machine) are `open`, `closing` or `closed`. Asking an endpoint to close resumes it first, so a paused socket can read the close reply, and arms one deadline (30 seconds); its own close event clears that deadline, and the deadline terminates it at most once. An endpoint dropped for a stall or an overflow is terminated at once and is `closed` from then on, so no later timer touches it.
- **Directions** (to the machine, to the client) are `open`, `draining` or `closed`. An open direction delivers one message at a time, pausing the side it reads while it has a queue, text staying text and binary staying binary. When its source closes it drains: what is queued is delivered, then the destination is asked to close with the source's code (codes a peer may not send become 1000; a source dropped for a stall passes 1011). When its destination closes, refuses a write or is in CLOSING (a `ws` socket that received the peer's close frame), it stops for good: its queue is dropped, its source is resumed, and the destination is asked to close and given its deadline, while the reverse direction keeps draining under its own limit, so the machine's last output still reaches the browser.
- A send that does not finish within 30 seconds, or a queue past 8 MiB, drops the destination that fell behind; the other side then gets 1011 once its own queue has drained.

A relay socket cannot be paused and its send returns before the bytes leave, so its send waits until the tunnel's outgoing buffer (bytes waiting for encryption plus the relay connection's own buffer, `bufferedAmount`) is below 1 MiB, and stops waiting once the socket closed. Terminating a relay socket (which is how a stalled machine is dropped) sends `StreamAbort`, which the machine's relay host answers by terminating its local socket; see `../relay/DOCUMENTATION.md` for how the abort overtakes the stream's own unsent data. Terminal frames carry terminal ids and bytes, no path, so nothing in them is translated; a terminal is always reached through the socket of its machine's directory, which is why the hub keeps no map from terminal ids to machines.

## Extensions of a machine

The hub's window shows the panels, links, tool cards and provider logos of an extension installed on a machine while a session or project of that machine is open, and its blocks in that machine's chats. `/api/guests` stays in `HOST_ONLY_ROUTES`. `guests.ts` sends the requests over `NodesHost.request`. Only the hub needs the update.

- The list describes panels, blocks, commands, actions, links, inline widgets, tool cards and logos. It includes the installation's `storageId`: a reinstall keeps it, so a saved chat decision survives, while a full uninstall gives the next install a new one, so the saved decision no longer matches. Origins, accounts and package paths stay on the machine. A row that does not parse is dropped alone. A rule that does not parse is dropped from its row. An extension whose blocks do not parse loses only those blocks.
- The hub keeps a block's `jsonArgs` if it lists unique names from `args`. An invalid declaration leaves the block available with string arguments.
- No expression a machine wrote runs in the window. Its compiled link patterns are read back to the templates of a manifest and compiled here (`../guests/links.ts` `rebuildPublicLinks`); links that no manifest gives are dropped. Inline widgets are rebuilt the same way (`rebuildPublicInlineWidget`), one widget at a time, and their templates are checked again with the SDK's schema. A machine sends only `content: true`, because the content path stays on the machine that answers it; the rebuilt row puts `/` in its place (`MACHINE_ANSWERED_CONTENT`) only so the SDK's schema accepts it. Links with the action `attach` are dropped too, because they write in the chat.
- A provider logo is a package file asked for in the window's theme, under the size a logo may have.
- The hub validates icon pack declarations with the SDK and proxies their PNGs through the file route. Icon and detail PNGs use the same file path limits as other package assets.
- A package file is asked for with a POST and answered as `application/octet-stream`, `attachment`, `nosniff` and a sandboxed policy. A machine's page is data here: no link, frame or script tag can make it a page of the hub's origin. Inside the window's double sandboxed frame its policy blocks HTTP, fetch and WebSocket requests, while WebRTC stays open as no browser lets a policy close it, so the page can open WebRTC connections and learn the viewer's IP address (`packages/ui/src/lib/guests/DOCUMENTATION.md`). The machine's type travels in `X-OpenChamber-File-Type`; its other headers and its status do not travel, so a machine's 401 never reads as the hub's sign-in ending.
- A file name ends in an extension and holds no dot segment, `%` or query, which keeps the route off the machine's own routes below `/api/guests/:id` (`oauth/status`, `service/status`).
- The general call route accepts only `service`, `storage` and `service-status`. It forwards the window's `locale` query parameter only when `isOpenChamberLocale` accepts the language tag, so the machine's service answers in the window's language.
- `generate` and `start-session` have separate routes. Both check the hub's saved chat permission for that machine and extension against the installation's `storageId` on the machine; one decision covers every worktree there. Generation uses the machine's model account. A start can use only the machine's projects and worktrees. `guest-session.ts` checks the decision again before creating the chat, linking the item and sending the first message. It records the link under the machine's panel key (`node:<machine>:<id>`), so the hub reopens that machine's extension; re-linking an old raw-id link owned by the same installation migrates it without adding a duplicate.
- The machine's own rules still hold: it answers with its own grants, and its pause and folders are read from its list.
- No tool of the hub's agents reaches these routes.
- They answer while the policy's `remoteMachines` is on, as the rest of `/api/openchamber/nodes` does. `allowedExtensions` is about what is installed on this computer and does not narrow them. The record's `agents` switch and the machine's `agentsOff` do not narrow them either: commands and actions a person runs are not the work of this computer's agents.

## Previews

A machine's dev servers are listed by `/api/dev-servers` with the key, forwarded, and the page always comes through the machine's own dev tunnel, which dials only ports its own discovery offers (`../dev-tunnel/DOCUMENTATION.md`). How the page reaches a view depends on where the user is:

- The desktop's tunnel client and the phone's loopback listeners dial the hub's `/api/dev-tunnel?port=N&directory=/nodes/<id>` with the upstream key `node:<id>`, which `sockets.ts` joins to the machine's socket. A space's preview keeps its own partition and proxy; a machine's page loads in the panel's normal session.
- A browser on the hub's own computer asks `POST /api/openchamber/nodes/preview-listeners { directory, port }`. The hub binds a loopback listener with `../dev-tunnel/client.ts` `listenTunnel`, each connection a socket to the machine's `/api/dev-tunnel?port=N` through the route connection, and answers `{ url: 'http://openchamber-preview.localhost:<port>' }`. One listener serves one machine and port, is reused while it lives, and closes 60 seconds after its last connection ended (or after it was bound or last asked for, when nothing connects); asking for it again starts a new minute. The route answers only a request whose TCP peer is loopback, that did not come through the relay (`../relay/provenance.ts`), whose `Host` is `localhost`, a `127.x.x.x` address literal or `[::1]` (so a DNS name that merely starts with `127.` does not count), that carries no forwarding header at all (`forwarded`, any `x-forwarded-*`, `x-real-ip`, `cf-connecting-ip`, `true-client-ip`: a proxy on the same computer that rewrote `Host` still says it forwarded), that the tunnel scope calls local, and that no hub sent (a hub's bearer or a URL token minted for a hub: a hub reaching this server through an SSH forward arrives from loopback, and the target is named in the body, which no transit never reads); anything else is 403 `preview_not_local`, with the hub's name in `hub` so the browser can say where the preview opens. The listener binds `127.0.0.1`, so only this computer reaches it.
- A browser anywhere else uses the hub owner's HTTPS preview domain. The operator's wildcard reverse proxy forwards HTTP and WebSocket upgrades to a dedicated loopback listener (`preview-domain.ts`); that listener has no app routes. An authenticated launch grants one machine and port, on a stable hostname specific to that machine and port, for up to 8 hours. A one-use ticket exchanges for a host-only partitioned cookie before any content is forwarded. An unknown host, missing grant, disabled domain or blocked network policy opens no connection. Hub clients cannot launch previews on another hub. Without the domain the panel explains where to set it and which apps already work.

### Why the hub binds the listener and not the browser's page

A dev server's page needs an origin of its own, at the root of its host, or its absolute URLs, cookies and HMR socket break, which is why the tunnel exists at all. A browser tab can open no listener, and the hub's own origin is the app's. On the hub's own computer the hub's loopback is the browser's loopback, so a listener of the hub's gives the page an origin of its own; anywhere else it would be a port on a computer the browser cannot reach.

## Sessions

The first global page answers from the hub's list and the last accepted records of its machines. Each online machine refreshes its 100 most recent rows in the background. Concurrent readers share the read; success is fresh for 2 seconds and failures back off for 10 seconds. An id-only lookup may scan up to 10 pages, with one 10-second deadline across the scan. A changed list emits a `list` hint on `openchamber:node-stream`; clients re-read the head even when another read was in flight. The hub reserves at most half the requested page for cached machine rows and keeps OpenCode's cursor for the remaining hub history. A machine slice truncated by either limit is partial. Directory-scoped requests page directly on their machine. A machine that is not online keeps its last list marked `stale` (or `unknown` if there never was one) and is not asked. Records pass the ownership rules of `../upstreams/session-index.ts` (a machine path, never under `/nodes/` or `/spaces/`), then `adaptSessionRecord`, then the proxy's allowlist. The hub's own id always wins: the index learns the hub's ids from every first page, every `session.created` of the hub and every id-only request the hub's OpenCode answered for (see Routing), and a machine's record with one of them is dropped, also from the list already cached. Among machines the first to list an id holds it until the machine is removed from the registry, the holder's own event stream sends `session.deleted` for it, or the holder answers 404 to `GET /api/session/<id>`. Absence from a list releases nothing: OpenCode pages by `time.updated`, so a session updated during a scan can be missing from a complete one, and a scan capped at 10 pages misses the rest; a claimed id missing from a scan, complete or capped, is looked up on its holder instead (at most 8 lookups a read, each id at most once a minute); another machine's record with that id is left out and counted in its mark's `conflicts`. The claims outlive a hub restart: `claims-store.ts` keeps them in `<dataDir>/nodes/claims.json` (`{ version: 1, claims: { [sessionId]: machineId } }`, mode 0600, written through a temporary file and a rename). A released claim is written down before it takes effect in memory, and merges and ownership checks wait for that write, so a crash cannot bring back the old holder; a new claim is written at most once a second, since losing one only lets the next reader claim the id again. Shutdown waits for the last write (`final-writes.ts`, awaited by `../server-frame/shutdown-runtime.ts`), and they are loaded before the first merge or ownership check, without the machines no longer in the registry. A merge also drops the claims of a machine removed while the hub runs. The merge runs after the spaces' merge, so a space's ids count as the hub's.

The first page carries `nodes: [{ id, name, serverId, state, conflicts, reach, route, slots, projects, chatsRoots }]`, one entry per registered machine, and `nodes: []` when none is registered, so the UI can tell an empty list from a server that does not merge machines; `serverId` lets the UI find the machine a synced report names (`../session-folders/DOCUMENTATION.md`, `machineSessions`); only a server where the policy turned machines off leaves `nodes` out. `reach` stays `checking` until the first probe answers. `projectsKnown: false` means discovery has not returned a project list; clients keep their cached project mapping. Such an entry also carries `hubProjects`, this computer's project folders by repository identity, with `hubProjectPrefixes` beside it (each folder's `prefix`, see below; a separate field so a window of another version still reads `hubProjects`), so a client that kept a project from before joins it to a repository added here while the machine is off. A repository whose git could not be read is named, because its missing identity says nothing about where it belongs: `hubProjectsUnread` lists this computer's folders (`true` when not even the list could be read), and a machine's project carries `identityUnread`, with `hubProjects` beside it. An older machine cannot say so, and its projects with no identity count as unread. A client keeps the last match of such a folder, also after a restart of either server. `hubName` is this server's name and `sidebar` the machine's sidebar sections as it reported them, left out for a machine too old to report any; a client keeps the last ones while `projectsKnown` is false. `chatsRoots` carries the machine's managed chats roots as keys, left out for a machine too old to report them, so the window lists that machine's chats under Chats with its machine mark. Each project carries its key, its machine path, its name, icon, color, identity and `prefix` (its path from the repository root, `''` at the root), and `hubProjectDirectory`: the hub project whose `origin` remote gives the same repository identity and that sits at the same path from the repository root, so the machine's root goes with the hub's root and its `docs/` with the hub's `docs/` in whatever order the hub's projects were added (a side whose prefix is unknown, such as an older machine, matches every folder of the repository, and with no folder at the same path every folder of the repository matches, as before prefixes existed), read from the hub's own registered projects at most once a minute and again as soon as a project is added or closed here (`hub-projects.ts`, which also has every machine's report read again, so a window moves the machine's sessions under the new project in about a second), or null (the first one when the hub has several clones of the repository), and `hubProjectDirectories`, every hub project that matches by the same rule, so the new-session picker counts a machine's checkout as there for each local clone; and `worktrees`, the keys of that checkout's other worktrees on the machine, so the UI can place a worktree session under its project before any other session ties them.

## Events

`events.ts` opens, per machine, one connection to `/api/event?origin=own` and one to `/api/openchamber/events?origin=own`, with the backoff and stall timers of `../upstreams/event-sources.ts`. An event passes the index's rules for that machine, then `adaptEventPayload` (the event's and the carried session's locations become keys), and enters the hub's global hub with `nodeId` and the key of its directory, so only subscribers that asked with `{ remotes: true }` see it: the WS bridge, the watcher (status, unread, notifications) and the SSE proxy. The session assist, goals, the message queue, permission auto-accept and the other hub features that act on the hub's OpenCode by directory never see a machine's events. On connect the hub seeds statuses from the machine's `/api/sessions/status?origin=own`, which leaves out the sessions of that machine's own machines and spaces, and takes that answer's pending permissions and forms as the truth for the sessions the machine speaks for: a request the hub held for that machine and the machine no longer lists is dropped (it was answered while the hub was away), one the machine lists is added (it was asked while the hub was away), and one asked after the read started is kept; then it broadcasts `openchamber:session-statuses-ready`, so clients read the hub's snapshot again and In work shows the waiting request after a cold load or a drop. A request answered on the machine inside that one read can come back until the next connect. It also injects `openchamber:node-stream` with `{ nodeId, state: 'connected' | 'disconnected', wasReady }`, so a client re-reads that machine. On the control stream, `openchamber:message-queue.updated` and `openchamber:auto-review.updated` pass for sessions the machine speaks for, with the directory turned into a key and `nodeId` added, broadcast as remote events; `openchamber:node.status` updates the machine's live state; `openchamber:dispatch.outbox` makes the outbox reader collect that machine's results (see *Delegation*), as does every connect of the control stream; `openchamber:node.turn-end` is the machine's request to push a turn (see Push notifications); `openchamber:guests-changed` reaches the window as `openchamber:node-guests-changed` with the machine's id, so it reads that machine's extensions again (see *Extensions of a machine*); `openchamber:guest-service-event` reaches the window as `openchamber:node-guest-service-event` with the machine's id, so it cannot reach an extension of this computer with the same id. The hub checks such an event's extension id, topic, size and depth, and lets a machine send what four busy extensions would, because the machine's own limits are not the hub's to trust. The set of connections follows the registry and the live state on every change and every 15 seconds.

For `GET /api/extension-waits` and `openchamber:extension-waits.updated`, the
hub checks session ownership and keys each wait's directory when present.
An event replaces one session's entire list. The hub drops the whole event
if any row belongs elsewhere and checks the session ID even for an empty list.
It tags accepted events with the sending machine's ID and emits them as
`openchamber:node-extension-waits.updated`. Older clients only understand the
local event and would send Stop to the hub. The hub rejects a remote Stop
if its index now assigns the session elsewhere.

On control-stream connect and on `openchamber:terminal-sessions-changed`, the hub
broadcasts a paced terminal notice with only the host-assigned `{ nodeId }`.
The client refreshes each watched directory on that machine, using the existing
terminal listing.

The hub also forwards a machine's own `openchamber:project-context-changed`
with the sender's machine ID and project ID, so the sidebar can refresh that
project's plan links. It does not forward a notice already tagged by another hub.

The hub forwards `openchamber:lead-overview-changed` and
`openchamber:lead-brief-changed` only when its session index already assigns
the session to the source machine. Each notice carries only `sessionId`.
The visible view fetches its content from that machine and also rereads on
its machine's `openchamber:node-queue-stream` to recover a missed notice.

## Push notifications

One push per turn, sent by the side that carried the turn's prompt, and one decider: the machine that runs the session (`push-rule.ts`, `turn-messages.ts`). The hub never decides for a machine's session from that machine's raw idle or error event; it pushes only when the machine asks it to.

**Admission marks.** A prompt or command a hub carries makes the machine record a mark for the user message it creates, `metadata.openchamber.via[<messageId>] = { hub, notified, turn, at }`, the newest 20 per session, pruned inside the same serialized metadata update that adds one. The hub is the server id of the hub's client record, never a body field. A prompt's message id is its body `id`, which the hub's dispatcher reads and sends in `x-openchamber-via-message` (trusted only on a hub's request). A command carries none (OpenCode 2.4.5's `session.command` takes no id, answers 204, and its in-process prompt carries no trace of the command), so the machine collects the session's user `session.inbox.enqueued` items from the moment the command arrives until 2 seconds after its answer and records the mark only when exactly one arrived. Every hub admission is pending from the request until its mark is written or given up, and a turn end in that session waits for it (at most 10 seconds), so a command whose turn ends quickly is still decided with its mark.

**Which message a turn answered.** OpenCode publishes `session.execution.started`, the deliveries of inbox items, and the terminal event in that order on the session's durable sequence. A stage of the machine's own event stream (`admitPayload`) stamps each terminal event with `data.openchamberTurn = { messageID, turnID }`: `turnID` is the terminal event's id, `messageID` the last user message delivered in that execution. A delivered item whose enqueue the stage missed counts as a user message, since only a mark can make it the hub's. An execution that delivered only subagent reports (synthetic items with `metadata.source: 'subagent'`) continues the session's last answered message, so a background subagent's result is the parent turn's owner's again, under its own turn id. Anything else, and an end whose start the stage never saw, answers no message. `session.idle` and `session.error` carry the stamp as `turnMessage`.

**The decision, on the machine, for ready and error alike.** It starts when the turn ends, before the machine's own completion, error, focus and cooldown filters, so a machine with its own notifications off still tells the hub. No stamp, no message, or no mark for that message: the turn is the machine's, and it pushes at once (if its own settings allow). A mark: the machine broadcasts `openchamber:node.turn-end { sessionID, messageID, turnID, kind: 'ready' | 'error', hub, replyID, announcedAt }` on its own-origin control stream, waits 30 seconds, and pushes itself unless the mark then says `notified: 'hub'` with that `turn`; after its own push it writes `notified: 'machine'` with the turn.

**On the hub.** `events.ts` passes a turn end for a session the machine speaks for; when `hub` is the hub's own server id, the notifications runtime runs that turn's ready or error push as a push-only trigger, separate from the machine's raw idle or error event: the raw event shows the desktop and in-app notice and takes no push claim, the push-only trigger takes the push claim, uses the reply the machine named (`replyID`) for the deep link, and neither sets the other's cooldown, so neither can cancel the other. The hub reads the mark when the turn end arrives and again right before the push goes out, after the text and target lookups, and checks the deadline once more after those reads, and the fanout checks it again right before each web-push or APNs dispatch: it must be its own, not yet settled for that turn id (by its own earlier push or the machine's fallback), and the request at most 20 seconds old, well inside the machine's 30, counted from the earlier of the machine's `announcedAt` and the moment the hub received it. A machine clock behind the hub's only makes the hub give up sooner, and the machine's fallback sends. After a push that went out it writes `notified: 'hub'` and the turn through the machine's `metadata/compare-and-set` route, only over a mark of its own that this turn has not acknowledged yet. A push "went out" when at least one web-push subscription, APNs device or push-relay device result (`ok: true`) accepted it; a suppressed or failed push writes nothing, so the machine's fallback fires.

So a turn gets one push, late by up to 30 seconds when the hub is away or did not push, and two only if the hub's acknowledgement is lost after its push went out.

The hub's notification about a machine's session, the desktop and in-app notice from the raw event as well as the push, names the project the session's header and the merged sidebar show for it (`project-name.ts`; the split-by-computer sidebar files it under the machine checkout's own name instead): the hub project whose repository identity matches the machine checkout that holds the session's directory (the deepest checkout, else the deepest worktree when exactly one checkout lists it), preferring the one at the same path in the repository as `hubProjectDirectory` does (`atSamePathInRepository`), else that checkout's name on the machine, else the folder name. Paths compare with forward slashes and an uppercase drive letter, as the sidebar's `normalizePath` does. It reads the machine's project list the hub already keeps, never the hub's open project. The hub's own projects are read only for a checkout with a repository identity, and for at most `HUB_PROJECTS_WAIT_MS` (1 second): that read runs Git in every hub project once its one-minute cache expires, and a stalled one would otherwise hold the notice and run the hub's push past its 20-second deadline. Past the wait the checkout's own name is used, and the read finishes into the cache for the next notice. Its `{machine_name}` (`nameMachine`, through `host.nameOf`, empty while `isBlocked`) is the machine's name in the registry, the name the sidebar shows, read from the host's list of known machines; a rename clears that list, so a notice right after it has the new name.

## Satellites

A machine can keep a hub project ready. The project menu's **Use on a machine…** dialog shares its ignored-file review with the one-time copy. `PUT /api/openchamber/nodes/<id>/satellite { directory, files }` binds the selected checkout by repository identity (`../projects/repository-identity.ts`). `DELETE …/satellite?identity=` stops keeping that project. The hub sends the entire desired list after a change and on reconnect. Removal stays in the registry and the Machines page until the machine confirms the list.

The machine's reported satellite directory marks the exact checkout as `startsInWorktree` in the hub's session list. The composer describes the new worktree on that checkout; another checkout of the same repository and a one-time copy start in their own directory.

The machine starts a session from its local base and requests a background fetch when due. The hub waits only for the session, including any local worktree preparation.

- The hub takes `origin`, or the sole remote when there is no `origin`. The hub and the machine share a parser for SSH and HTTPS addresses. An existing `origin` may use HTTP. Passwords, HTTP user information, queries and fragments are refused. The public machine list omits clone addresses.
- The hub stores the selected checkout and its Git-relative folder with the binding. It verifies the checkout's identity, folder and Git ignore rules again before sending bounded reads with `POST /api/openchamber/node/projects/files/sealed-copy`. It converts each path from the selected folder into the machine's registered folder through their respective Git-relative prefixes. A file outside that registered folder is refused. Another checkout of the same repository is never a fallback.
- The hub tracks delivery separately from the machine's Git state and lists refused files with reasons. A path the machine kept completes delivery for that path; the hub reports it using the name originally selected in the dialog. It deduplicates acknowledged deliveries by content and destination. A hub restart or a machine reclone requires delivery again.
- Reconciliation is serial per machine. If another machine status arrives during a request, the hub processes the newest queued status after that request so file delivery can start as soon as the checkout is ready.
- The policy's `remoteMachineFiles` off refuses a binding that names files (403 `enterprise_mode`) and sends no file; `remoteMachines` off turns it off too. The machine refuses the files route on its own policy as well.
- A binding with files requires the machine's signed file key, including over plain LAN HTTP. The hub verifies it again on deliveries after a reconnect or route change. A receiver without the sealed route asks for an update. A refused delivery leaves the project bound and lists the reason with its files.
- Auto asks `stateOf(nodeId, identity)` (`setSatelliteHooks` in `wiring.ts`): readiness accounts for both the machine's fetch and acknowledgement of every selected file.
- "Ready" on the Machines page means every bound project is `ready` and was fetched within the last hour; the UI decides it from `fetchedAt`.

Known residuals:

- The hub checks the selected checkout's identity, folder and ignore rules once per delivery, before reading; a change between that check and the send goes out with that delivery and is caught on the next one.
- After a same-path reclone, if `cloning` and `ready` coalesce during one in-flight reconciliation, the old delivery digest can suppress re-sending the files.

## No transit

A machine answers a hub from its own state only; see `../node-self/DOCUMENTATION.md`. `no-transit.ts` authenticates a client bearer only on the routes where it matters (a directory under `/nodes/` or `/spaces/`, the spaces prefix, the session list and the status snapshot, the event and control streams, and every route by session id), marks a hub's request so neither the spaces' dispatcher nor the machines' one ever forwards it (an id this machine's index places on another machine or a space is answered from here), and sets the hook `own-origin.ts` `wantsOwnState` asks, so a route registered before the dispatchers, such as `/api/sessions/status`, answers a hub bearer from this machine's own state too (a status read naming a directory under `/nodes/` is passed on to the dispatchers, so a hub's gets `no_transit`); it remembers which tokens were a hub's, and refuses an upgrade from one of those that names another machine or a space before either upgrade handler runs; a bearer it has not seen yet is authenticated first, with the upgrade held back from every other handler meanwhile. A relay socket carries a URL token instead of the bearer; the machine's `/auth/url-token` keeps the client record a token was minted for, so an upgrade or request whose URL token belongs to a hub and names another machine or a space is refused the same way, whatever bearer comes with it, since admission prefers the URL token.

## Delegation

The open delegation lookup uses both node and session. Replace it and the
team list together after a successful load or write. Team list identity is
stable between commits so lead statistics can reuse unchanged edges.

An agent on the hub starts a session on a machine with `session.create` and `target: { kind: 'node', node: <id or name> }` or `{ kind: 'auto' }`; without `target`, or with `{ kind: 'local' }`, the session is local as before. `target` is an open union: an unknown kind is a usage error (400), so a later kind adds a branch. The control service hands every action of an agent to `machine-work.ts` first (`machineWork` in `wiring.ts`, which answers 503 while no machines runtime is up for an action that needs one); a request a hub sends to this server never goes through it, since a hub's request is answered from this server's own state.

- **Starting** (`delegation.ts`). A machine folder key is used as given. Otherwise the caller's repository identity must match exactly one project folder on the machine. A missing project points the caller to the project menu's **Use on a machine…** command. An explicit attempt on a cold relay waits for route acquisition within the request deadline. The hub forwards the parsed create input, with `requireSlot` for Auto and `remoteOwner: { sessionId, ownWork?, returnResult?, chosenByAuto? }` for ownership or results. The omitted booleans keep the legacy behavior for that envelope. `ownWork` creates an owner; `returnResult: false` leaves that child silent. `returnResult: true` without `ownWork` registers a one-turn result and gives the session no owner. The hub records ownership or pending delivery before answering; a failed registry write reports the created session ID. A lead, a sidebar folder and `wait` are refused for a machine. The answer carries `directory` as the machine's key and `workDirectory` as the folder on the machine. Before the first prompt, the machine tells the session its actual working directory, including any new worktree, and how to resolve files the hub names.
- **The registry** (`delegations.ts`, mode 0600, temporary file and rename, one change at a time; closed entries are kept a week). Owned sessions appear in `session.list mine` and can be archived by their parent. That archive closes the row, so the machine is no longer polled or wanted for the session. Closed rows are kept for a week, and during that week a `session.send` by the same parent still treats the session as its own: the hub names the owner to the machine, and opens the row again once the machine has confirmed that owner and taken the prompt (`remoteOwnerConfirmed` or `remoteResultScheduled` in its answer). A session taken over or deleted on the machine is not confirmed, so its row stays closed, as it does when the send fails. After the week the send still goes through, without result delivery, and `returnResult: true` is refused. A silent child (`returnResult: false`) is opened again only by a send with `returnResult: true`. A pending result keeps its machine wanted. An authoritative `session_not_found` closes a row; a final result (taken over on the machine) or a missing parent closes it after the ack.
- **Nesting** (`projection.ts`). Session reads, the merged list, and session events use the registry's parent for a delegated session that still carries `remoteOwner`. The metadata endpoint reads raw metadata so compare-and-set compares what the machine stores. A metadata write can also return `viewMetadata` for the sidebar. After a delegation is written the hub drops that machine's cached list and announces `openchamber:node-stream` so clients read it again.
- **Session actions by id.** Actions go to the machine located by the session index or registry. The answer's directory becomes a machine key. An owning parent can opt a silent child into result delivery with `session.send` and `returnResult: true`. The machine confirms that owner and registers from the idle record before the prompt. A send without `returnResult` to a child that reports back carries `remoteOwner.returnResult: false`: the machine starts no delivery and only notes the message, so its answer comes back at once (`../dispatch-results/DOCUMENTATION.md`, *An answer to the parent's own message*). When that child was archived, its follower is gone, so the machine registers delivery again and the hub answers with `resultDelivery`, as a local send does. A send with `wait: true` or `returnResult: false` (the hub passes that `false` on) starts none. A transport failure reports `unreachable`; a responding machine with failed status data is `unknown` in the combined list, and one that refuses is `refused` with its reason, whatever the list filters by.
- **`models.search`** with a machine target reads that machine's catalog. Auto machine selection has no single catalog and is refused. A `directory` that is a folder key of that machine reads the catalog of that folder there; a key of another machine is refused, and a path of this computer is dropped, so the machine's own catalog answers. **`machines.list`** answers this computer (its slots and inclusion in auto machine selection) and every machine whose agents switch is on: reach, route, slots, capabilities, inclusion in auto machine selection, and whether it has the caller's project with its folders as keys. A machine whose owner turned off this hub's agents carries `refusesAgents` with the reason. Capabilities come from the live status, else the last saved one; `null` means the machine never reported a status (an enrollment without a status read saves a placeholder with an empty platform), and only well-formed ids such as `node.update.v1` pass, because the list is the machine's own text going into an agent's context.
- **Auto machine selection** (`auto.ts`). Candidates are this computer when included, plus opted-in machines that have exactly one folder for the project, offer the requested model and have a free slot. Satellites must be `ready`. After 10 seconds the hub asks for fresh status; a cold relay also gets a demand probe, with a 5-second wait. For an agent's work, a machine whose status lists this hub in `agentsOff` is passed over, and one whose agents switch is off here is not considered at all; the composer's pick, a person's, keeps both. Candidates sort by free slots, then this computer, direct, SSH, relay. Agent calls try the next candidate on `no_free_slot`. `POST /api/openchamber/nodes/auto { directory, model }` answers the first choice for the composer, which takes no slot.
- **Results** (`outbox-reader.ts`, `result-delivery.ts`). One drain at a time per machine. Each page is delivered and acknowledged before the next. OpenCode answers HTTP 200 with the stored item on a repeated synthetic id in the same session, so a delivery repeated after a lost ack lands once. On HTTP 409, `../opencode/synthetic-conflict.ts` retries the same id once to reconcile OpenCode's concurrent promotion race (which then answers 200); a persistent 409 leaves the entry unacknowledged in the machine's outbox while later results and pages still deliver. 404 means the parent is gone. A workflow result stays unacknowledged until its workflow handler saves it.
- **A machine that refuses this hub's agents** (`../node-self/DOCUMENTATION.md`) ends the workflow agents that wait on it as failed with the reason, through its outbox. A session started there before keeps running, and its next result reaches the parent as a final failed notice with the reason instead of the answer, which closes the delegation.
- **Unsent prompts and listing.** A refused first prompt returns the created session ID and machine directory, with `not-scheduled` if a result was requested. The machine frees the slot and drops the follower and keeps the owner, so an owned child is recorded and nests without a promised result. `session.list mine` applies one filter set and one limit across local and machine sessions.

### Why schedules run on the selected machine

The hub sends a single authenticated request to `/api/openchamber/node/agent-action`.
The destination applies its own project trust, loop approvals and session checks.
It stores the task, runs its timer and resolves the task ID within its own project.
An unreachable machine leaves the action failed; a hub timer would risk a second run.
The route also handles explicit-target reads and session actions by holder.
It requires `node.agent-tools.v1`, plus `node.quota.v1` for usage. A browser request
through the machine dispatcher cannot use it.

Turning a task on (`schedule.toggle` or `schedule.update` with `disabled: false`) also
needs `node.schedule-approval.v1`, which a machine advertises once it refuses a hub's
enable of a loop that only someone at that machine may approve
(`../scheduled-tasks/DOCUMENTATION.md`, *Paired hub*). Before each such request the hub
reads the machine's own `/api/openchamber/node/status`; an answer whose `serverId` is not
the paired machine's, or that lacks the capability, gets 409 `needs_update` telling the
agent to update OpenChamber there or turn the task on in that machine's Scheduled tasks,
and nothing is sent. Turning a task off, and every other scheduler action, works on every
machine.

Known residuals of delegation, each needing two faults or a narrow race:
- A hub stopped between acknowledging a final result and closing its delegation leaves the delegation open until it is listed or archived.
- A child deleted on the machine whose 404 the hub sees before it drains the final result: the delegation closes, and the result waits on the machine until the next drain of that machine.
- A machine renamed between a delivery and its lost ack: the repeated delivery keeps the old name in the parent.
- **Workflow agents** (`workflow-agents.ts`). The port the workflow router (`../workflows/machine-agents.ts`) uses: `candidates` resolves a target to a placement on a machine (the folder matched as for a session, Auto through `autoCandidates`, `null` for this computer), and answers an empty list while every candidate that fits is out of slots so the run waits; `call` posts `{ action, input }` to the machine's `/api/openchamber/node/workflow-agent`; `drain` collects its outbox. `workflowAgentResults` is the handler `../../runtime.ts` sets with `setWorkflowAgentResultHandler`: it reads the turn from the entry and answers only after the run has saved it. Unlike a session, every workflow agent on a machine takes a slot, since a run fans out many agents at once and the slot is what keeps them from overfilling the machine.
- Small named hooks for the later steps: `writeOutboxEntry` (machine side), `setWorkflowAgentResultHandler` (hub side), `setSatelliteHooks({ stateOf })` (Auto).

## Decisions

### Why new machines start with agents off

Adding a machine is the person's decision to use it; letting this computer's agents start sessions and workflow agents there (with that machine's shell) is a separate one, and a security review asked why the first implied the second. So agents' reach is its own switch per machine, off for a machine added from now on. Machines already in the registry read as on, because their owners' workflows already rely on them; flipping them off on upgrade would break those runs without anyone having asked. The machine's own `agentsOff` (`../node-self/`) is the other side's refusal of a whole hub and stays as it is. When no machine allows agents, the agent tools' static descriptions name no other machine and the session guidance explains none (`../session-knowledge/DOCUMENTATION.md`, *Other machines*), so an agent does not learn the machines exist.

### Why a machine without `node.schedule-approval.v1` takes no enable from a hub

A machine from before the capability enables whatever a hub asks, and enabling a loop
that account sync brought from another device writes that machine's approval, so the
loop's shell check runs there without anyone at it approving. Reading the machine's
task list and allowing plain tasks was rejected: a loop that took over an older task
keeps that task's ID and can arrive between the read and the enable. So the hub refuses
every enable there, plain tasks included, until the machine updates. The capability is
read fresh from the machine because the hub's cached status can predate a downgrade, and
the `serverId` must match so another server on the same address cannot vouch for it.

### Why file delivery seals to the machine's relay key

The machine already holds an encryption key whether or not it runs the relay. Its signing key attests to that public key, and the hash of the canonical signing JWK must match the registry's `serverId`. A pairing link made on the machine supplies that identity. An address and password enrollment trusts the first identity it sees, and the hub saves the verified encryption key in the registry when available. Existing records without a key pin it under the registry lock on their first verified file operation; a different key is refused. This lets files cross any route without relying on the route for payload privacy. Plain HTTP still exposes the existing bearer and other API traffic, and address-based enrollment cannot authenticate a machine against an attacker already present on its first connection.

### Why the desktop's list lives in the machines registry and not in settings.json

A machine is one thing whether its sessions show here or a window switches to it, and two lists joined at read time drifted (labels, removals, `serverId` known only on one side). The registry already serializes writes, keeps secrets in a 0600 file next to the records, and is on the same computer as the desktop shell, so the shell reads it synchronously at start as it read `settings.json`. Writing `settings.json` too was rejected: two copies would need a merge on every write, and an older build would rewrite it without the new fields.

### Why an SSH window goes through the desktop's forward and not the hub's SSH route

The desktop's SSH instances keep their full command (`-J`, `-i`, `-F`, `-o`), ask passwords through askpass, and may store them; the hub's SSH route runs `ssh -W` with `BatchMode=yes` and only a destination and a port. Converting one into the other loses flags or passwords, so the hub uses the forward the desktop already holds.

### Why an explicit machine takes no slot and Auto does

The caller who names a machine chose it; refusing because a number on that machine is reached would surprise them, and the machine still runs it. Auto is a choice the hub makes for the caller, so it must not overfill a machine, and the slot is reserved on the machine itself under one lock so two hubs never both get the last one.

### Why Auto goes with the result

The machine records `chosenByAuto` before admitting the first prompt and returns it with the result. A quick turn can reach the hub's outbox reader before the hub records the new session, so the result carries the choice independently of that registry.

### Why the session view and metadata write have separate records

The sidebar replaces records from both the list and individual reads, so both use the same projected parent. Metadata comparison uses the raw record the machine stores.

### Why the composer's Auto takes no slot

The draft needs a directory to show the machine's model catalog while the user writes, so Auto picks one at once. A slot held from the pick or claimed at Send was rejected: a person sends one draft at a time, and the cost of two drafts landing on one last slot is one session over the soft limit, not a lost session.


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

### Why a machine clones with its own sign-in and not from the hub

A clone that fails on auth reports `needs_sign_in` and nothing is sent. Pushing the repository from the hub over its channel would put a private repository on a machine the user never signed in on, and pushes from that machine would fail anyway.

## Paired session tool views

A hub window opens `/api/openchamber/sessions/:sessionId/tool-events` on the machine that owns the selected session. The node checks the paired caller and filters events by their session before writing. The ordinary paired control stream does not carry tool requests, and the machine's waiting pages are absent from the hub's own status snapshot, so the stream's ready event lists the pages the session already waits on (`pages`, id and title) and the hub window replaces that session's pages with them (`replaceWaitingPages`): a window that opens or reloads while a secret card waits shows that it waits, and one that missed the answer drops it. A machine older than that list sends the ready event without `pages`, and the window reads `/api/sessions/status` with the session's directory instead. The hub registers its own `/api/sessions/status` before the dispatcher, so that route passes on a read naming a directory under `/nodes/`; answered there, the read would get the hub's snapshot, which never holds a machine's pages, and the card would stay unseen. The dispatcher adds the answering machine's id to the snapshot (`machine`), and the window takes pages only from an answer that names its machine: a hub of 2.10.2 or before still answers the read itself, and its missing pages would read as settled. Local windows keep their existing control stream. Both ends check the remote-machines policy while forwarding tool events.

`knowledge.show` grants the subscribed hub a single read of the specified plan. Closing the stream ends its grants. File opens use the ordinary node file viewer. Browser actions run in the viewing window; only tabs opened by the same machine and session are eligible. The reply and upload requests return to the issuing node. A secret card is answered through the hub, which seals the answer to the machine (`../machine-work/DOCUMENTATION.md`, *Secret cards from the hub*); when the hub cannot take it, the card says to answer it on that machine.
