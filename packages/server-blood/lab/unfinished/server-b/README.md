# Unfinished: machines over Relay and the realtime proxy

Nothing here is in the build. The part of Relay that lets a phone or another computer reach this server is in the tree.

## relay-out-tunnel

This computer as a client of another machine over Relay: any request, streamed files, WebSockets. The tree still uses the older `machine` and `machine-events-*` operations with a fixed list of requests (`server/push_machine_request.go`).

- `*.go.txt`: the Go side, for `server/` and, for the test, `integration/transport/`. Remove `.txt`. The files also replace `push_machine_relay.go` and `push_relay.go`, so merge those with the tree first. With them in place, `push_machine_session.go`, `push_machine_request.go` and the older tests of these operations go away.
- `CONTRACT.md`: the operations it offers to Blood.
- `out-routes.patch`: the Blood side against an older tree. It will not apply cleanly.

State:

- The Go package compiles. `TestMachineTunnelParallel` and `TestMachineTunnelSocket` pass.
- `TestMachineTunnelFiles` fails: a 120 MiB download breaks off or arrives changed, with `node_unreachable`.
- `TestMachineTunnelSlowRelay` does not finish and holds the whole run until its timeout.
- `out-routes.patch` does not compile. `http.Client` is shareable, so its layer `MachineClient` cannot need the custom layers `MachineLines` and `MachineDial`.

Next:

1. Fix the download, then the slow relay test. Run `bash integration/transport/check.sh -v -run TestMachineTunnelFiles`.
2. Give the Blood side a named function that takes a descriptor from `machine-dial`, in place of the `http.Client` layer.
3. Land both together. Test no key, a foreign key and a revoked key over Relay.

Look at this first: in a live comparison a Blood server could not add a machine that is reachable only through Relay. The answer was 400. The old server added the same kind of machine, a Blood one included. The cause was not looked for.

## realtime-proxy

`clients.patch` is the desktop and UI half of `/api/openchamber/realtime-proxy/sse` and `/ws`. It gives live updates from a server behind a proxy that wants its own headers, such as Cloudflare Access.

- Missing: the server half. No Blood file registers these routes, and `server/main.blood` accepts only desktop channel version 3, while the patch sends 4. Landing the patch alone stops the desktop app from starting.
- `blood.test.mjs` no longer applies cleanly.
- Next: read the machine description from the desktop channel in Blood, open the two routes only to the local window, send the saved headers only to that machine's address. Then land both halves together.

## No code yet

- `destination` in `POST /api/openchamber/nodes/{id}/sessions/{id}/move` is ignored, so choosing a new worktree on the other machine has no effect.
- The desktop window cannot use a machine at its LAN address. SSH and localhost work.

## Traps

- An `extern service` cannot be mocked by a layer or provided outside main and test roots.
- Host layers such as `std.sys.SystemEnv` cannot be provided in ordinary functions. Read what you need at startup.
- `priv fn Type.method` cannot be called from another file. Use a plain function.
- `Value.get` and `at` fail with `NotFound`, `get_view` and `at_view` return an option.
- Files used only with an account go in `distribution/account-files.txt`, with stubs in `without_account.blood`. Check both variants, `check` and `--off check`.
- `check` misses build errors that `codegen` finds. Any `warning lint` stops packaging, in tests too.
- New C symbols must be admitted in `server/package.blood`.
- A key that arrived over Relay is trusted only with the proof header the server itself made at startup. Never accept that header from a direct request.
- When adding a route, check a phone and another machine separately. The first may do more than the second.
