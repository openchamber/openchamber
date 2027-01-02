# npm distribution

`@openchamber/web` pins a component per OS and CPU at its own exact version.
npm filters optional dependencies by platform. During installation or a version
change, `preinstall` checks the selected package, version and CLI hash before
npm creates the `openchamber` link. On Windows the link targets an executable
through a directory junction. On Unix it resolves to the CLI beside the server.
Allow scripts for `@openchamber/web` and keep optional dependencies enabled.
On Linux use glibc.

npm treats a component it could not download or verify as an optional
dependency it may drop, and still reports success. It deletes the rejected
files only after all scripts have run, so `preinstall` can see a complete
component that is about to disappear. npm does not link the command of a
rejected package. `postinstall` looks for that link, which is why the
component declares `bin`. A missing or rejected component therefore fails the
installation, and npm restores the previous version.

npm 12 blocks scripts by default, and any version does with
`--ignore-scripts`. The archive then provides `openchamber` through
`launch.cjs`, published as `bin/openchamber.exe`. It starts the component's
command. `bin/package.json` makes Node accept the `.exe` name. The launcher,
the embedded API and every native binding call `platformComponent` in
`select.mjs`. Without a component of the same version they stop and print the
package, its version and an install command for the same prefix. Nothing here
downloads files. Such an installation has no direct link to the native
command, so updates from Settings stay unavailable until it is installed with
scripts allowed. With `--no-bin-links` npm gives no sign of a rejected
component, so only the entry points report it.

The local check in [Linux](../linux/DOCUMENTATION.md) bundles one real
component so npm can run offline. For an isolated registry, use
`node packages/server-blood/distribution/npm/pack.mjs VERSION direct.tar.gz --local-split`.
This writes separate web and platform archives so npm must resolve the
optional dependency during install and update. Both local modes mark every
package private and never run in either publication job.

The Node-API addon belongs to the platform component at `bin/openchamber.node`.
The direct archive of every target already has it, built by
`build-native.mjs` in `build.sh`, `macos/direct.sh` and `windows/link.sh`. A public
package without it is refused. For a private split test against an older
archive without the addon, build it from the matching checkout and pass the
revision, target and built file after `--local-split`:

```sh
npm_dir=packages/server-blood/distribution/npm
node "$npm_dir/build-native.mjs" "$PWD/openchamber.node"
node "$npm_dir/pack.mjs" "$version" "$archive" --local-split "$(git rev-parse HEAD)" linux-x64 "$PWD/openchamber.node"
```

The packer checks the machine type and stages a sibling component for its
import checks. The public web archive contains only the loader. Its bindings
and the native method registry must come from the same build.

A function exported through `binding()` takes its `Function.length` from
the table in `subpaths/native.ts`. Add the npm value there with a new public
binding. For `binding(name).bind(null, deps)` add the number of bound arguments
to it. A missing entry means 0. For a function the addon returns through
`Call.closure`, put the npm value after the mode in its `native/*.txt` row.
Run `check-function-length.mjs` inside an installed package with the server
directory of the npm release to compare all exports.

## Upgrading from the JS server on Unix

Stop the JS server and back up the profile before replacing the package.
Keep the same `OPENCHAMBER_DATA_DIR` or the default `~/.config/openchamber`.
Any folder the JS server accepted works, including one with group access,
a container volume of another owner or a restored copy without file modes.
At startup the server takes group and other access away from its own files
again, and from the profile folder unless it holds your home.

## Windows npm

`openchamber.exe` is the Go launcher for serve, stop, restart, status and
logs. It hands every other command to `libexec/oc-cli-commands.exe`, the
Blood program Linux and macOS use too.
It resolves npm's directory junction before locating the verified server
launcher. One persistent profile has one writer. The CLI serializes changes
under `%LOCALAPPDATA%\OpenChamber\cli`, with a separate lock per profile.
It checks the creation times, image paths, process relationship and loopback
socket owner before controlling the job. The launcher holds a read-only
handle to anonymous memory with the restart settings. A password file is
read again before stopping the old process. Neither a password nor a bearer
token goes into the locator on disk.

`openchamber update` works while servers run. Windows keeps executable
images open, so the command first moves the package's `.exe`, `.dll` and
`.node` files to a sibling `.web.openchamber-running-<uuid>` folder and puts
copies in their place. After npm, pnpm, yarn or bun finishes, it restarts
each server with its saved settings and password. The next update deletes
the folder. A plain `npm install -g` needs the servers stopped first. So
does a rollback: stop, install the previous version, start again with the
same profile.

For desktop smoke, the Linux producer runs `pack.mjs VERSION direct.tar.gz
--local REVISION win32-ARCH` once with the verified target archive. The
Windows job verifies the package receipt and installs it offline into a
private prefix using npm's normal scripts and command shims. Place an
earlier private package for that architecture at `previous.tgz` in the
digest-pinned SDK to check upgrade and rollback against saved settings.
Without that input, smoke reports the missing cross-version check.

## Linux self-update

The CLI starts the native npm owner when the global `bin/openchamber`
resolves to this component under a writable `lib/node_modules/@openchamber`.
The profile belongs outside that scope. The server uses the same private
parent socket for tag checks and installation. Only the owner asks the
public registry for `latest` or `canary`. A profile catalog cannot select
an archive, an executable or a registry. The owner uses `/usr/bin/npm`,
the system CA bundle and a fresh home and cache. It ignores npm scripts,
project settings and user credentials.

The owner stages the exact version in a sibling prefix with nested
dependencies, replaces its packaged launcher with the native link, checks npm's lock integrity against the tag response and
verifies the selected CLI against the published SHA256. The global bin
link stays in place. Linux exchanges the two `web` directories on the same
filesystem. A failed launch or version probe exchanges them back and
restarts the previous server on its original port. The first release
stays until the owner exits so the CLI can verify its running executable
when stopping or restarting it. Manual npm changes require stopping the
instance first.

## Release inputs

Check all component digests before extracting the first archive. A retry
can find a partially published release. Each existing component must match
the original build before publishing the rest under the same version.
The Windows Core input pins Node against the [24.24.0 checksums](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt).

Run consumer checks in a disposable network namespace with a private home
and registry CA. Check a wildcard import on its own because importing Express
also loads Node globals and can hide a missing declaration. The key store and
its callers must resolve the same account-core error classes.

Enable only loopback for `check-isolated-channel.mjs` and `check-spaces.mjs`.
The exec protocol uses fixed ports. The spaces check splits the UTF-8 bytes
of `é` across HTTP chunks. Decoding each chunk separately would turn a valid
Latin-1 header value into two replacement characters that the gatekeeper rejects.

`check-isolated-transfer.mjs` prints the same JSON for the 2.12.1 server and this
package. It needs `git`, not Docker.

## Build and source constraints

- Bun answers `require.resolve.paths('ws')` with null, because it has its own `ws`. `build-api.mjs` therefore looks packages up through a path that ends in `package.json`. It copies runtime packages before the type-only ones, so a shared dependency keeps its JS. A second version of a dependency goes under the package that needs it.
- `build-subpaths.mjs` writes the modules in `subpaths/` with the npm contract. `build-api.mjs` skips those paths.
- The published isolated-space suites import Vitest from the consumer, as in 2.12.1, so the packer links it for the import checks.
- The build compiles the SDK itself. `sdk/dist` in the checkout can be stale or missing.
- The lead policy embeds `Function.toString()`, so consumers see its formatting. TypeScript emits it before Bun bundles the rest.
- `contracts/` holds the overloads and callback types that native bindings cannot infer.
- `inline-widget.d.ts` describes contributions the 2.12.1 guest protocol accepts, for SDKs that do not export them yet. `lib/shared/express.d.ts` scopes the server's factory type to its own path, so Express keeps its exports.
- `check-inventory.mjs` reads JS and declarations in separate snapshots. In one, TypeScript resolves `export *` in a JS file to the declaration beside it.
- Ambient declarations can hide a broken import. `check-contracts.mjs` compiles each import alone, and `check-types.mjs` references every ambient file.
- Run `check-git.mjs` in a new process per package with `--experimental-import-meta-resolve`. Node caches `simple-git` and the spawn it was loaded with.
- Node creates its fetch dispatcher on the first request, so `request-timeout.ts` looks it up then. The symbol it uses depends on the handler's protocol.
- A clipped command output drops its last incomplete character. Only a real end of stream turns one into a replacement character.
- Relay frames omit the four bytes that end a `Z_SYNC_FLUSH`. The receiver adds them back.
- A workflow store runs reads and writes in one queue. A failed write rejects its caller and leaves the queue running.

## Walkthroughs

A file name that is not valid UTF-8 is shown as its quoted Git key.
`legacyPath` names the raw key older clients saved, and only when no other
file in the diff could be meant by it. The same path can be staged and then
changed again, so the cache key sorts paths by UTF-16 units and keeps the
order of equal ones. Cache files are interchangeable with 2.12.1. Eviction
counts only removals that succeeded.

Models wrap JSON in prose or fences. The parser retries from the last
closing brace backwards until a prefix is valid.

`check-walkthrough.mjs <server> <2.12.1 server>` runs the same Git
repository, cache, local model and HTTP requests through both packages in
separate processes. Files edited within one second must differ in size there,
or Git can miss the change.

## Isolated spaces

Code enters a space as commits pushed from a private bare repository, so
project hooks never run. Code leaves through a quarantine repository whose size
is watched during the fetch because Git has no byte limit. An apply records its
intent in refs first. After a crash, the files themselves show whether the
patch was applied. Transfers and applies are shared per process because host
controllers can be rebuilt while one is running.

Provider keys go only to the gatekeeper, which holds its policy in memory. A
start sends the network and grants again. A typed key is never stored and has
to be entered again. The dispatcher refuses secret values over an insecure
connection because the server inside sees every request as local.

SSH connections share one master per space. Its socket path is limited to 86
bytes because ssh adds 17 while binding. A guard process ends the master when
its pipe closes, including after a forced stop.

`code-in-bait`, `contract-suite`, `docker-live-support` and `escape-suite` import
`vitest` from the consumer, as in 2.12.1.

Run `node packages/server-blood/distribution/npm/pack.mjs "$version" "$inputs"`
on Linux x64. `pack-npm` downloads Linux `direct.tar.gz` by immutable ID and
writes the shared build's SHA256 into `linux-x64/sha256` and
`linux-arm64/sha256`. Every other producer uploads a same-run artifact named
`npm-direct-KEY-ATTEMPT` with `source` containing the checkout SHA, `version`,
`direct.tar.gz` and `sha256` containing just its hex digest. The action
places these files under `$inputs/KEY`.

* `darwin-x64`, `darwin-arm64`, `win32-x64`, `win32-arm64` use the portable
  Electron server layout with `libexec/version`, the native CLI in
  `bin/openchamber`, launcher in `bin/openchamber-server` and executable in
  `libexec/server`. Windows uses `.exe` for all 3. Every target must have the
  same UI manifest. Disposable images cannot serve as release inputs.

`build/server/index.js` is also a program. The `openchamber update` of the Node
version starts it from the package it just installed, waits for a message over
Node's channel and stops the server when none comes. Run that way it becomes
`openchamber serve --foreground` in the same process, and a helper sends the
message once `/health` answers. The same updater refuses a package without
`build/opencode-server/serve.mjs` and `assets/manifest.json`, so both are packed.

Every packing mode builds the ESM entry and the complete `host-shared/lib`
tree with declarations under `build/server`. Use `@openchamber/web/server/index.js`
or the package root for the server and `@openchamber/web/server/lib/*.js`
for host utilities, including nested paths. The wildcard also exposes built-in
resources, the CLI parser, account key file store, account-core and proxy
header helpers. `runtime.js` and `bundle.js` use the same controller as the root.
The embedded entry bundles its own desktop token state so two independently
loaded controllers cannot authorize each other's clients. Bun bundles runtime
imports for Node. The package ships the Node, Express and host module
declarations under `build/node_modules`. This directory also contains the
runtime packages resolved by Node module hooks and `createRequire`, including
the platform prebuilds of `node-pty` and the workflow interpreter. The packer
compiles the workspace SDK from source for Node and TypeScript. All its
entry points share the same Zod module as the server. `check-types.mjs` compiles an
external consumer against the packed archive.

`subpaths/lib` owns the wildcard data from cc3aa12a9: the theme and extension
authoring instructions, Forgejo, Gerrit and Gitea API recordings, the settings
registry and the provider publication snapshot. `build-subpaths.mjs` copies
these paths explicitly because no JavaScript import pulls them into the bundle.
Guest HTML also needs the rendered 2.12.1 stylesheet because the workspace
SDK has different theme defaults. The workflow worker reads the prelude
extracted from the native host so snapshots can resume in either runtime.
The packaged registry includes all settings from the server at that revision.
Type-only contracts have an empty runtime namespace and a matching declaration.
Standalone `.d.ts` files under `subpaths/` ship without a JavaScript module.
`check-types.mjs` loads these opt-in declarations together with the root API
to catch incompatible changes to Express and OpenCode types. Relative imports
from `subpaths/` resolve against the installed package, so GitLab validation
and the shared guards expose the same functions.
The bundler resolves `@openchamber/ui/src/` and `@openchamber/ui/browser/`
from the shared client sources and maps `@openchamber/ui/lib/` to `packages/ui/src/lib/`.
`contracts/` supplies the declarations for
bound methods independently of the inferred types of their adapters.
When `subpaths` and `host-shared` contain the same module path, the package
ships the one from `subpaths` because it carries the published names.

The upstream session index returns its live entries. A consumer holds them and
may replace an entry's `records` between calls, so the index reads them again
each time instead of caching a copy.

`server-cc3aa12a9.txt` records the stable JavaScript subpaths exposed by
`./server/*` in the 2.12.1 package from cc3aa12a9. `exports-cc3aa12a9.jsonl`
records each module's exported names and each resource's SHA-256 digest.
To reproduce both lists, use the packed tarball from that revision:

```sh
tar tzf "$archive" | sed -nE 's@^package/build/server/(.*\.c?js)$@\1@p' |
  grep -vE '^bundle-[0-9a-z]+\.js$' | LC_ALL=C sort
reference=$(mktemp -d)
tar xzf "$archive" -C "$reference" package/package.json package/build/server
node packages/server-blood/distribution/npm/check-inventory.mjs --reference "$reference/package"
```

The inventory covers 1,659 stable JS and CJS paths (6,158 names), 1,686
declarations (9,008 names) and 11 resources. Source maps and content-addressed
chunks are not public contracts. The checker reads chunks to follow reexports
without running workers or loading native bindings. It resolves runtime and
declaration exports separately so a declaration cannot hide a missing runtime
export. `path#name` identifies a missing export. Public packing fails on a
missing path, missing name or changed resource. Private test archives report
the gap so platform and migration tests can run during the migration.

Packing imports the staged package through its own export map. To check a
real install and list every missing path, run this from the checkout:

```sh
(cd "$prefix/lib" && node --input-type=module) < packages/server-blood/distribution/npm/check-exports.mjs
node packages/server-blood/distribution/npm/check-inventory.mjs "$prefix/lib" > missing.txt
```

The Linux-only build cannot publish. Both channels require all inputs and an
installed CLI check before publishing any component or SDK. Components ship
before the public package. A retry checks the registry integrity of existing
component versions before publishing any missing ones. Keep previous versions
available so installing an earlier public package restores its matching CLI.

## Session control

`lib/openchamber-control` decides in `native/control_*.blood` and keeps files, timers, requests and promises in `subpaths`.

- `createRemoteChildren` takes `trackStart`. Callers written for 2.12.1 can still pass `reserveSlot`. A refused slot then keeps its status and `no_free_slot` code.
- `createLaterPages` saves changes one at a time and undoes a change it could not save. A failed delivery releases the page before it schedules the retry, since the caller's timer may fire at once.
- `createImageGenerationAction` asks again while OpenCode does not know the model. A cold OpenCode answers before its plugins load.

`check-control-tools.mjs <server>` prints one digest per group. Compare it with the same run on an upstream build. `--full` prints the values. The `check-control-*-consumer.mts` files split strict checking so all but `routing` and `service` fit in 512 MiB.

The package bundles Express, so an installed copy cannot resolve it by name.
`check-control-service-routes.mjs <server> <directory>` loads the consumer's
Express from the second argument.

## Machines, extensions and terminals

`lib/nodes`, `lib/node-self`, `lib/guests` and `lib/terminal` decide in `native/spaces_*.blood` and keep sockets, timers, requests and Git processes in `subpaths`.

- A hub's token can reach a machine through a loopback proxy, which counts as signed in. Machine routes therefore check the client kind themselves.
- When a machine's owner turns agents off, a person can still answer a lead there. Handing the lead over is refused, since that starts work.
- A machine returns the receipt once the prompt is accepted. The turn may run for hours. After a restart it follows the saved receipt without prompting again.
- Upgrade listeners run before a token lookup ends. The no-transit guard hides the request address so another listener cannot claim the socket.
- Satellite fetches run in the background, so Git, SSH and credential helpers fail instead of asking. An `insteadOf` rule can point at another host, which must not receive the account's credential.
- `registry.last.icon` keeps an offline machine's icon. `host-shared` owns the field because the desktop app rewrites the same file.
- Events that open or close a turn leave in arrival order even when a slow read delays one of them.
- A restarted surface service counts frames from one again. Viewers keep seeing increasing numbers, so their late acknowledgements stay valid.
- A terminal client that stops reading reconnects to a bounded snapshot. A keystroke's echo goes out at once and later output is grouped.
- Error messages can contain file paths and prompts, so some extension routes log only the kind of failure.

### Two generations of callers

Callers written for 2.12.1 keep its behavior. An argument that exists in only one generation decides which one applies.

| Function | 2.12.1 behavior with | Behavior of ee5b826bb2 with |
| --- | --- | --- |
| `createMachinesRuntime` | `writeSlotSetting` | no `writeSlotSetting` |
| `createMachineWork` | `autoSources` and `reserveLocalSlot` | `agentsOf`, `version` or neither |
| `createNodeStatusReader` | `readSlotSetting` | `readResources`, or `reservations` from `createPendingStarts` |
| `registerNodesRoutes` | `setSlots` | no `setSlots` |

`writeSlotSetting` was optional in 2.12.1. A caller that left it out now gets the resource report, and agents can no longer ask for an automatic machine. No other input differs between the two versions.

`machineWork` always has both `reserveSlot` and `trackStart`. A caller that supplies its own `machineWork` to Control may give either one or both. With `writeSlotSetting`, `trackStart` refuses with Control's own error, because Control drops the code of any other error and a hub needs `no_free_slot` to try another machine.

`check-machine-*.mjs`, `check-guest-*.mjs` and `check-terminal-runtime.mjs` take the install and an upstream server build, and fail on the first difference.

## Embedded server

`startWebUiServer` returns the listening Node HTTP server and a live Express
application. The application handles consumer middleware before dispatch to
Blood. The public TCP port belongs to Node. Blood receives HTTP and WebSocket
traffic on a private Unix socket, using the public port for Host checks,
cookies and callbacks. The managed Core has its own lifecycle and port.
On Windows the launcher connects Node's local named pipes to that socket.
The [Windows smoke](../windows/DOCUMENTATION.md) uses the installed package.
Only the explicit `--embedded` launch takes this path. The default address
is `127.0.0.1`. For a network address the host resolves the name once and
checks enterprise policy and UI password before listening. Blood checks
policy and persistent authentication again before it accepts requests.
The host verifies Host and Origin against the listener and replaces private
headers on ingress. Network clients cannot use local bearer credentials.
Only a matching, unexpired grant can authorize a canonical file for one of
the requested read operations.

The package exports its app resources at `server/built-in-extensions/`.
`builtInExtensionsDir` relocates those files outside the project and
profile. Blood verifies the registry against the release and checks the
digest of every asset before serving it.

With `desktopUpdater` or `desktopSshForward`, Blood sends one JSON line
`[method, argument]` at a time over the inherited parent channel. This
channel is exclusive to embedded callbacks. A lost or incomplete reply
disables the channel so another request cannot reuse a late result. The
host returns update metadata or the port of an existing SSH forward.
Blood still checks machine identity before sending credentials. A
successful install returns a one-use ticket privately to the host, which
calls `restart` after finishing the HTTP response.

For the installed Linux check, run this from the checkout with `prefix`
set to the offline installation. The temporary home and network disappear
when the process exits.

```sh
bwrap --unshare-all --die-with-parent --clearenv --ro-bind /usr /usr \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home --dir /home/test \
  --ro-bind "$prefix" /installed --chdir /installed/lib \
  --setenv HOME /home/test --setenv OC_EMBEDDED_TEST_HOME /home/test \
  --setenv OC_EMBEDDED_TEST_ADDRESS 192.0.2.1 \
  --setenv PATH /usr/bin:/bin:/usr/sbin unshare -Urn sh -ec \
  'ip link set lo up && ip addr add 192.0.2.1/32 dev lo && exec node --input-type=module' \
  < packages/server-blood/distribution/npm/check-api.mjs
```

## Server frame and upstreams

`lib/server-frame`, `lib/upstreams` and `lib/realtime-proxy` receive the Express app, Node requests, sockets and callbacks from the embedding program. Those objects stay in Node, so their identity, stream backpressure and listener order are the caller's. The rules that decide what happens to a request are the `npmFrame.*` bindings in `native/frame_*.blood`: which paths skip or defer authentication, body limits, forwarded headers, response sandboxing, retry of a stale stream, session claims, the realtime proxy target and the Windows tool path.

`feature-routes-runtime.ts` only composes the route modules. Express answers with the first match, so the registration order is part of the contract.

The published declaration of `createTrackerRegistry` widens `connected` to `boolean`, while the route options that take the registry need the literal. `trackerHost` narrows it in one place and returns the same object.

`stream-io.ts` holds the capped body reader and the SSE write that waits for drain. `headless-page.ts` is the page an API-only server shows in a browser.

`check-frame-upstreams.mjs <server> [dir]` and `check-frame-server.mjs <server> [dir]` print observed behavior; `dir` is where `express` and `ws` resolve. Their output must be identical on the npm 2.12.1 server and on the packed one. `check-frame-routes.mjs <server>` needs a server whose `index.js` composes these modules, so it runs on npm 2.12.1 and on a copy of it with the packed `server-frame`, `upstreams` and `realtime-proxy` laid over. It starts the server twice, lists every route in order and requests each plain GET.

### Npm compatibility and check notes

The server opens listeners of its own for extensions and machines; they answer nobody without a key. A host header tells the server about a granted file and must mean nothing from outside. The list endpoint answers at once while a machine's state follows.

Startup services saved by 2.12.1 and older run `legacy-cli.js` with their own Node or Bun because systemd units, launch agents and Windows tasks outlive a package update; services saved before `build/` existed run `legacy-bin.cjs`. `launch.cjs` ships as `bin/openchamber.exe`, which the install script replaces with the native command, so it runs only where npm blocked that script. The old launcher listens before replacing itself because a stop right after start would end only this process and leave the server; the service manager watches that process so the server takes its place, and Bun has no `execve`. Older `openchamber update` looks for the bundled OpenCode at `legacy-opencode.mjs` after npm replaced the package, and without it leaves the person with no server.

Importing `node build/server/index.js` must start nothing and load no native binding; running it starts the server. The npm bridge keeps launch-decided variables out of the inherited environment, sends one plain request that bypasses the shell proxy, reports readiness over Node's channel or exits with the process it awaits, and catches signals before the server is ready or again while it stops so children are not orphaned. Older `openchamber update` starts this file from the freshly installed package and keeps its PID, so the server replaces the process; old command-only variables become arguments instead of reaching the person's terminals. The server waits for the old version's startup service and background servers before taking its turn because the two versions cannot share data.

When npm drops a damaged optional dependency it reports success, so every entry point asks `select.mjs` first; npm deletes a rejected component only after every script ran, so its files can still look complete, and the missing command link is the only visible sign. The checks record 2.12.1 compatibility: pools migration returns resources for every task while current upstream omits empty ones, pools queue always returns the array while current upstream omits empty ones, other-pool status keeps the 2.12.1 fields current upstream omits and counts replies like other tasks until a pool carries coordinator requests. Lead-storage checks verify a lead's files survive a killed server and a package upgrade in either direction; generated ids and clocks differ between runs but equal values must stay equal and the upstream holds history and an admitted answer across restart as OpenCode does. The gatekeeper package copies the program the server uses to start spaces. `check-exports.mjs` covers modules that take vitest from their importing program because an installation alone has none.
