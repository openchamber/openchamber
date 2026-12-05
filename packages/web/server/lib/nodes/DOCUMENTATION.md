# Machines (hub side)

## Ownership

The hub side of other machines: the registry of machines this server knows, the routes it reaches them by, adding and removing a machine, and their live state (reach, slots, projects). A machine is another OpenChamber server; it answers about itself through `../node-self/` and issues the hub's token through `../client-auth/`. In code a machine is a `node`; in the UI it is a "machine".

- `registry.ts`: `<dataDir>/nodes/nodes.json` (the records) and `<dataDir>/nodes/credentials.json` (one `oc_client_` token per machine), both mode 0600, written through a temporary file and a rename, one mutation at a time.
- `transport.ts`: a route connection per machine: an `http`/`https` keep-alive agent for a direct route, and the same agent over `ssh -W 127.0.0.1:<port>` for an SSH route; `sendToNode` for the hub's own requests.
- `enroll.ts`: the three ways a machine is added (pairing link, address and password, SSH).
- `host.ts`: the live state and the probe schedule, add, rename, Use for Auto, retry and remove.
- `http.ts`: `/api/openchamber/nodes`. `wiring.ts` builds all of it and the machine-side routes for `runtime.ts`.

## Invariants

- The hub's token is in no answer, log line or error text, and never in `nodes.json`.
- One row per machine: a machine is identified by its `serverId`, and adding a machine whose `serverId` is registered updates that row's routes, client id and token. The token issued last replaced the earlier one on the machine (the machine's dedupe key for a hub is `hub:<hub serverId>`).
- Before anything is saved, `/health` on the route gives the `serverId` the pairing link named, if it named one, and the client record the machine issued says `clientKind: 'hub'`. A machine that answers its own `serverId` is refused as "this computer".
- A password or a pairing secret goes over plain `http` only to a loopback or private address (`assertSafeToSendSecret`); anything else needs `https`.
- SSH runs with `BatchMode=yes` and `StrictHostKeyChecking=accept-new`, as the desktop's SSH instances do: keys or an agent only, a login that would ask a question fails, and a host key that changed fails.
- "Install OpenChamber there if needed" uses `../ssh/remote-openchamber.ts`, the same install and start steps the desktop's SSH instances run: it installs `@openchamber/web` at the hub's own version with bun or npm when no OpenChamber of that version is there, starts it on the given port bound to loopback when nothing answers there, and then pairs through `connect-url` as without install. `OPENCHAMBER_NODE_INSTALL_SPEC` replaces the package to install, for testing a build that is not published.
- With no machine registered nothing runs: no probe, no connection, no SSH process.
- With the policy's `remoteMachines` off, `/api/openchamber/nodes` answers 403 `enterprise_mode`, no machine is probed or added or removed (each probe and each queued change checks the policy when it runs, and a blocked probe looks again after 5 minutes, so turning the policy back on resumes probing), and on the machine side a hub cannot pair and an existing hub token authenticates nothing.
- Removing a machine asks it to revoke the hub's client record with the hub's own token, then forgets the record and the token. The answer says `revoked: false` when the machine could not be reached, so the UI can say the token stays valid there.

## Probing

A machine is probed at start and then every 10 seconds while online: `GET /health` with a `serverId` match, then `GET /api/openchamber/node/status` with the hub's bearer. Routes are tried in their stored order and the first that answers wins. A `serverId` mismatch or a refused token marks the machine `refused`; no answer marks it `unreachable` and the next probe waits 15 seconds, doubling to 5 minutes; Retry probes at once. A machine without `/api/openchamber/node/status` is `needs_update`. Projects are read at most once a minute. Step 3 replaces the 10-second status poll with the machine's control stream.

## Decisions

### Why OpenSSH's own multiplexing and not the spaces' SSH connections

`spaces/places/ssh-connections.ts` is built around a Docker host string and leases per space. A machine needs one destination and a `-W` stream per pooled socket, which `ControlMaster=auto` with a 60-second `ControlPersist` gives directly. The control socket lives in `<dataDir>/nodes/ssh` (mode 0700); when that path would exceed the socket path limit, SSH runs without multiplexing rather than failing.

### Why direct requests name the host and port and not only the agent

The SSH agent opens its own stream in `createConnection`, so a request through it needs no target. A plain `http.Agent` does need one: without `hostname` and `port` Node (and Bun) dial `localhost:80`. `RouteConnection` carries both for every route.

### Why the token and the record live in two files

The record is read for every list and probe and may be copied into a bug report; the token is read only to make a request. Keeping the token out of `nodes.json` means the record can be shown, logged or exported without carrying a credential.
