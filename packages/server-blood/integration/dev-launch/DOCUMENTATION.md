# Prebuilt server in `bun run dev`

`OPENCHAMBER_HMR_BLOOD` makes `scripts/dev-web-hmr.mjs` serve the API from an
unpacked Linux package. Without it dev starts the web server when its workspace
is present. `dev:blood`, `OPENCHAMBER_RUNTIME=blood` and exports without
`packages/web` default to [the checkout](../../DOCUMENTATION.md).
`scripts/lib/dev-blood.mjs` owns the process and `packages/ui/browser/vite.config.ts`
the proxy.

```sh
mkdir -p /tmp/opencode/blood && tar -xzf off.tar.gz -C /tmp/opencode/blood
OPENCHAMBER_HMR_BLOOD=/tmp/opencode/blood \
  OPENCHAMBER_LOCAL_UI_PASSWORD='at least 32 characters' bun run dev
```

Open the Vite address and sign in with that password. `rs` and Enter restart
the server. `OPENCHAMBER_LOCAL_DIRECTORY` opens another project instead of the
empty one. The package finds OpenCode as usual, first in
`OPENCHAMBER_LOCAL_OPENCODE_BINARY`, then in `OPENCODE_BINARY`, then in
`libexec/opencode-server`. Older packages without a bundle search `PATH`.
The checkout stages the same bundle in `packages/electron/resources/opencode-server`.
Blood runs its `serve.mjs` directly with `/usr/bin/node` on Linux. Use Node 24.

For the API and packaged UI, use the same environment with `bun run start:blood`
or `bun run dev --server-only`.
This needs a package with `bin/openchamber-native` supporting `--dev-server`.
The CLI validates the disposable launch and replaces itself with the packaged
server, so the dev process owns the same PID through startup and shutdown.
There is no daemon registry entry. Use `rs` to restart and Ctrl+C to stop.
This path needs neither Vite nor `packages/web`. The package still needs its
own `dist` for password sign-in. Without an explicit package, `start:blood`
builds and runs the API from the checkout.

`check.sh PACKAGE --review` uses the server-only launch and a linked pair
on the inert loopback peer. The peer records each context and rejects the
prompt with 503. The check compares message IDs after restart, cancels and
restarts again to check that no more prompts arrive.

## Invariants

- Vite starts only after this very process printed its address and `/health`
  named Blood. A server that already holds the port cannot stand in for it.
- The profile, home and default project are new for each run. They survive
  `rs` and go away on exit. The server gets a short list of variables, so
  `OPENCHAMBER_DATA_DIR` never leads it to real settings.
- The server compares Origin with its own address, so the proxy rewrites the
  two loopback origins of the dev page. `oc-dev start-web-dev --web-mode hmr-lan`
  also allows the printed LAN origins after checking enterprise policy.
  Only Vite opens a LAN listener. The API stays on loopback and still
  requires sign-in. Other origins pass unchanged and are refused.
- Blood does not stop OpenCode after its own crash. The launcher starts Blood
  in a new session and ends what is left of it before the next start.
- Desktop development refuses this mode.

## Decisions

Sign-in uses the password the server already has. A bearer token added by the
proxy would save that step, but give full access to any local program that can
reach the Vite port.

A crash leaves the page open and waits for `rs`, as nodemon does for the web
server. There is no file watching, since nothing here is rebuilt.

The mode reads nothing under `packages/web`. The Account address of the
UI build comes from `packages/ui/browser/vite-account-endpoint.ts`, which repeats the
rules of the server's `endpoint.ts` until that server is gone. Its test keeps
the two equal.

A second launcher on the same ports is refused and leaves the first one
working. If the launcher itself is killed with SIGKILL, Vite, Blood and
OpenCode stay, as the web server does, and the next start reports the port in
use. Stop them by PID and remove `oc-dev-*` and `oc-profile-*`.

## Check

`bash check.sh PACKAGE [CHECKOUT]` runs the whole path without network, with
an inert OpenCode. The web server is not mounted there. CHECKOUT supplies
installed dependencies. `OC_NODE` picks the runtime of the launcher.

`bash check.sh PACKAGE --server-only` runs `bun run start:blood` without the
web workspace or installed dependencies. It checks CLI port validation,
the packaged index, Blood health, authenticated SSE
before and after a double `rs`, process counts and cleanup on Ctrl+C.
