---
name: blood-server
description: Add or fix a route, setting, event or permission in packages/server-blood, build or test the Blood server, compare it with the old packages/web backend, decode a Blood build failure, prepare a machine for this work or continue the migration.
---

# Blood server

`packages/server-blood` replaces the Express backend in `packages/web`. The UI, desktop, VS Code and phone clients keep calling the same HTTP routes, so `packages/web` is the specification until it is removed. New backend code is Blood. JavaScript here only builds, tests or adapts npm.

The task is parity with the server in `packages/web` and nothing else. Its routes are split into 14 groups in [old-server.tsv](../../../packages/server-blood/lab/routes/old-server.tsv), one team per group. A team rewrites its group in Blood and sends the same requests to both servers: same answer, same behavior. Everything the old server does not handle itself goes to OpenCode through one common proxy. Keep the process that small.

For the current state read [status/RESUME.md](../../../packages/server-blood/lab/status/RESUME.md). For language syntax run `blood guide`, or read the `blood` skill when the host has it. Module contracts are in `packages/server-blood/DOCUMENTATION.md` and each domain's `DOCUMENTATION.md`.

## Prepare the machine

On an empty Ubuntu 24.04 x64:

```sh
sudo bash packages/server-blood/lab/setup.sh --system
bash packages/server-blood/lab/setup.sh
```

The second command prints a PATH line, use it. Every download is pinned by SHA-256 in `lab/inputs.lock`. A server build needs about 6 GiB of free RAM and 10 GiB of disk.

## Layout

| Place | Owns |
|---|---|
| `domains/oc*` | Logic without HTTP. Tests run in seconds, so put rules here first |
| `server/routes.blood` | Route registration with a numeric ID and a body plan |
| `server/access.blood`, `access_image.blood` | Admission: who may call a route |
| `server/project_access.blood` | Which folders are open and which routes work outside the launch folder |
| `server/worker.blood`, `*_api.blood` | Handlers that may block |
| `server/pipe.blood`, `events.blood` | The OpenCode proxy and event streams |
| `integration/` | C and Go adapters with their own checks |
| `parity/` | [Search for differences from the old server and the daily check](../../../packages/server-blood/parity/README.md) |
| `distribution/` | Release archives and the npm package (`distribution/npm`) |
| `lab/` | [Tools for the comparison with the old backend](../../../packages/server-blood/lab/DOCUMENTATION.md) |

## Change a route

1. Read the route in `packages/web/server` of public `main`, with its tests. Note the status codes, error bodies, events and files it writes.
2. Send the same request to both servers with `lab/stand.mjs` and curl. Keep the difference as the failing case.
3. Put the rule in a domain with a test. Then register the route, admit it, handle it.
4. Run the narrowest test, then `lab/blood.sh check`, `lab/blood.sh codegen` and `lab/blood.sh --off codegen`.
5. Repeat the curl request. The answer and the files on disk match, and the refusals below still hold.

```sh
bun run test:blood domains/ocsettings                        # one domain
bun run test:blood server/system_tests.blood                 # one server file
packages/server-blood/lab/blood.sh check
packages/server-blood/lab/blood.sh codegen
packages/server-blood/lab/blood.sh --off lint                # no "warning lint", advice is fine
binary=$(bun run --silent build:blood)
node packages/server-blood/lab/stand.mjs blood "$binary"
```

This is an HTTP server: curl or `blood test` proves a behavior. Opening the UI adds nothing for a route.

For a group that has recorded requests in `parity/cases` run `packages/server-blood/parity/daily.sh <group>` after the change. It plays them to the whole server in memory and compares with the old answers. A fixed difference fails it until you remove its line with `--accept`. `parity/hunt.ts` searches for differences nobody has listed.

## Where the change belongs

- The answer differs only in shape or status: the handler or the domain.
- 404 with `{"error":"Not found"}`: the route is not registered, or it is registered only for another launch mode. Compare `routes.blood`, `standalone_routes.blood` and `managed_local.blood`.
- 403: admission or `project_access.blood`. Find which check refused before changing any of them. Compare with what `main` lets the same caller do.
- A setting shows "Save failed": `domains/ocsettings/accepted.blood`. Saving a key is half the work, find what reads it.
- OpenCode itself answers wrong: the proxy in `pipe.blood`. Compare with a direct request to OpenCode.
- `main` has no such behavior: stop. The migration keeps behavior, a new one is a product decision.

## Traps

- **`check` passes and the build fails.** Ownership rules run during code generation. `UseUninit` and `cannot provide layer` appear only in `codegen`, so a passed `check` is not a finished change.
- **The build without Account is a different source tree.** `distribution/sources.sh` drops the files in `account-files.txt` and takes replacements from `distribution/standalone`. A new Account file or a changed signature needs both. This is the variant that ships.
- **Route IDs are read from the source text** by `distribution/route-ids.mjs`. Register routes with literal calls. A loop or a table breaks packaging.
- **A passing domain test does not reach the route.** Admission, the body plan and the launch mode come first. Send the request to a running server.
- **Widening access.** For every permission change test no key, another device's key, a revoked key, a closed folder and a session that belongs to another folder. Bind an exception to the action and session kind that need it.
- **Proxies.** An event stream must keep its order, end after a whole event and stop when its reader leaves. A child OpenCode must not inherit `OPENCHAMBER_*` or the UI password. Hop-by-hop headers and `Origin` are rebuilt, not copied.
- **Two writers of one profile.** The server holds `server.lock`. Never run the old and the new backend on one data directory, copy it.
- **Your shell holds real keys.** The server passes its environment to OpenCode. Start test servers with a cleared environment and a temporary HOME, as `lab/stand.mjs` does.
- **A Blood store belongs to one source path.** Moving a checkout gives stale or cold builds. Set `OC_BLOOD_SLOT` for parallel work instead of sharing a store.
- **npm, Electron and VS Code have their own copies of contracts.** A changed module in `packages/host-shared` reaches all three.

More causes of build, request and startup failures are in [traps](references/traps.md).

## Finish

The change is done when the request gives the same answer as `main`, its refusals are tested, `check` and both `codegen` variants pass, and `lab/compare.mjs` shows no difference for the route. Describe anything not run as not verified.
