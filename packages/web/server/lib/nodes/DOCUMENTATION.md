# Machines (hub side)

## Ownership

The hub side of other machines: the registry of machines this server knows, the routes it reaches them by, adding and removing a machine, and their live state (reach, slots, projects). A machine is another OpenChamber server; it answers about itself through `../node-self/` and issues the hub's token through `../client-auth/`. In code a machine is a `node`; in the UI it is a "machine".

- `registry.ts`: `<dataDir>/nodes/nodes.json` (the records) and `<dataDir>/nodes/credentials.json` (one `oc_client_` token per machine), both mode 0600, written through a temporary file and a rename, one mutation at a time.
- `transport.ts`: a route connection per machine: an `http`/`https` keep-alive agent for a direct route, the same agent over `ssh -W 127.0.0.1:<port>` for an SSH route, and a request through the relay tunnel for a relay route; `sendToNode` for the hub's own requests.
- `routes/relay.ts`: the hub's relay tunnels, one per machine, opened on use and retired when idle (the relay cost rule below). The tunnel itself is `../relay/tunnel-client.ts`.
- `route-choice.ts`: which of a machine's routes a probe uses.
- `enroll.ts`: the three ways a machine is added (pairing link, address and password, SSH), and the relay route a machine offers next to the one it was added by.
- `host.ts`: the live state and the probe schedule, add, rename, Use for Auto, retry and remove.
- `http.ts`: `/api/openchamber/nodes`. `wiring.ts` builds all of it and the machine-side routes for `runtime.ts`.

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

A machine online on a direct or SSH route is probed again every 10 seconds. A failure there waits 15 seconds, doubling to 5 minutes. Step 3 replaces the 10-second status poll with the machine's control stream.

## Relay cost rule

A relay tunnel keeps the relay's Durable Object for that machine awake, and the hub pays for it in relay load, so a machine reached through the relay holds no permanent tunnel:

- The relay is probed only on demand: listing the machines (the Machines page polls the list; a probe runs when the last check is 10 seconds old), Retry, and adding the machine. The one exception is a machine that was just online on a direct or SSH route: when that route stops answering, the next scheduled probe may fall back to the relay, so a blocked route shows up as a route change and not as an outage.
- Scheduled probes of a machine on the relay ask only its other routes, every 5 minutes, and switch back when one answers. A machine with only a relay route has no scheduled probe at all.
- A scheduled probe that finds the other routes still down leaves the relay state as it was: the last reach, route and check time stay. A machine turns `unreachable` only after a probe that tried the relay failed.
- `routes/relay.ts` counts the requests in flight on each tunnel, an open answer body (an event stream) included, and retires the tunnel 5 minutes after the last one ended. Retiring closes the hub's socket to the relay with a normal close (1000); the relay then retires the machine's data socket with its own retire frame. Removing a machine retires its tunnel at once.
- A tunnel the relay refused for good (`4010` auth failed, `4002` replaced by another client, `4029` limit reached) is parked, and requests fail at once for a minute; the first request after that minute makes one fresh attempt. Retry makes it at once.

## Adding through the relay

A pairing link carries its relay as `{ relayUrl, serverId, hostEncPubJwk }`; a v3 link carries the key compressed (`pairing-link.ts` decompresses it, ported from the UI's `p256Point.ts`) and leaves out the relay URL when it is the hosted one. The hub redeems the link over its direct addresses first, in priority order, and over the relay when none of them answered (an address that needs https counts as not answering). A link with only a relay redeems through the relay.

After any enrollment, by link, password or SSH, the hub reads the machine's `GET /api/client-auth/connection/candidates` with its new bearer and saves the listed relay candidate, or the link's own relay when the list has none, as a second route behind the one it was added by. Before saving it sends one status request through the relay with the bearer: a bearer that arrives through the relay marks the hub's client record `usesRelay` on the machine, and that record is the demand that keeps the machine's relay host running. A machine whose relay host is down at that moment still gets the route; it answers once something else (a phone, a pairing link) brings its host up.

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
