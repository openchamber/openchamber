# Server environment and network helpers

## Ownership

The files directly in this folder own process environment cleanup, network
defaults, administrator policy, package installation discovery, tunnel child
processes, desktop realtime forwarding and session lineage. Feature runtimes
live in the nested folders. Server composition and the source-entry contract
belong to `../DOCUMENTATION.md`.

## Invariants

- Relative imports keep `.js` specifiers in both source languages. The source
  hook resolves converted implementations; installed processes use emitted
  JavaScript.
- Environment cleanup mutates and returns the same environment. Injected names
  are recorded only when their value changes. User overrides remove their
  names from that record.
- AppImage cleanup removes launcher-added directories and launcher-created
  empty library/data entries, including entries under a previous instance's
  `/tmp/.mount_*` mount left in the environment by an auto-update relaunch;
  entries under the current mount that the launcher did not add stay. Empty
  PATH entries and system XDG defaults stay.
  `ARGV0` changes zsh's external-command argv and can break virtual environments.
  Bun's native environment may retain it after a JavaScript deletion, so Linux
  also attempts libc `unsetenv`. Missing FFI support remains harmless.
- POSIX PTYs launch through `env -u` when available to remove `ARGV0` and
  `NODE_CHANNEL_FD` from the native environment before executing the shell.
  Windows and systems without `env` retain their original launch.
- Address-family attempts allow 5 seconds for distant providers while retaining
  IPv6-to-IPv4 fallback. System certificates augment the default trust store
  unless OpenSSL trust was explicitly selected; the bundled OpenCode server
  (`opencode-server/serve.mjs`) runs the same step in its own process.
  Unsupported runtime APIs retain the existing catch-and-return behavior.
  The choice is read as Node reads it: `NODE_OPTIONS` splits on spaces outside
  double quotes (a backslash escapes only inside them), `_` equals `-` in option
  names, a value after `=` is ignored, and the last of `--use-openssl-ca` and
  `--no-use-openssl-ca` wins, with the command line after `NODE_OPTIONS`.
- Outbound proxy environment resolution accepts uppercase and lowercase names,
  appends loopback bypasses and writes both NO_PROXY spellings. Node's optional
  global proxy API and Bun's environment-based fetch retain their own behavior.
  On Node, `withOutboundProxyFromEnv` applies that proxy around one call, then restores the previous globals; it never writes NO_PROXY. On Bun, fetch ignores it and applies the environment proxy to every request itself.
- Only quota and usage queries, models.dev metadata, skill catalogs and server
  update checks use the saved outbound proxy. New requests check enterprise
  policy when selecting the proxy. The override never changes the launch
  environment or the process-wide proxy on Bun or on Node.
- Enterprise policy parses file JSON through its existing schema. Invalid or
  unreadable policy enables protection. Environment values cannot override a
  file that enables enterprise mode. Policy polling rewrites managed config
  when its effective value changes, including when the policy file first
  appears.
- The policy's agent limits (`permissionModes`, `permissionDefaultMode`,
  `workflows`) apply at every read through `withAgentPolicy`, over the stored
  settings, which stay untouched so lifting the policy restores the user's
  choices. They come from the file only, with or without enterprise mode; a
  broken file allows Ask only, defaults to Ask and turns workflows off.
- Provider-route matching retains case folding, duplicate separators, escapes,
  MCP OAuth exceptions and refusal of ambiguous paths. MCP integration ids
  contain 16 hexadecimal digits. Credential creation is refused in enterprise
  mode; credential listing is refused for all UI clients.
- Cloudflare YAML ingress and ngrok JSON logs/API responses remain untrusted.
  Optional fields are `unknown` until their existing array or string test
  succeeds. Invalid ngrok log lines still fall back to text matching.
- Tunnel stdout remains drained without exposing managed Cloudflare stdout.
  Stderr, readiness patterns, timeout values, token-file permissions, cleanup
  order and SIGINT behavior stay unchanged. Child interruption errors remain
  ignored.
- Cloudflare provider options accept explicit undefined for optional config,
  hostname and token fields. Quick-tunnel options also carry the unused port
  forwarded by providers. Ngrok accepts a missing or null port at entry and
  retains its dependency, authentication and finite-port checks in that order.
- Session parent ids prefer OpenCode's nonempty string, then a schema-validated
  workflow/operator metadata link. Creation/deletion events still use their
  schemas. Bounded eviction makes forgotten ancestry unknown, and takeover
  clears a previously learned child link.
- Realtime forwarding retains raw WebSocket data and its binary flag, including
  queued frames before the upstream opens. Runtime configuration fields remain
  unchecked until their string or object guard succeeds. Header arrays retain
  their enumerable string entries; authorization and malformed headers are
  excluded. Authentication, origin and target allowlists remain independent gates.

## Decisions

### Why the saved proxy is selected per request

Bun's per-request proxy keeps the override out of unrelated fetches and child
processes. Node, the packaged desktop's embedded server included, has no public
per-request fetch proxy. Its global proxy API (`http.setGlobalProxyFromEnv`)
builds an `EnvHttpProxyAgent` and installs it under undici's
`Symbol.for('undici.globalDispatcher.2')` (Node 26.14 and later, which also put
a new compatibility wrapper under `.1` on every install) or
`Symbol.for('undici.globalDispatcher.1')` (earlier). The server reads `.2`
first, because the `.1` wrapper never matches the dispatcher it saved before.
The server calls it, takes that
dispatcher and restores the previous globals in one synchronous step, then
passes the dispatcher to the supported requests only, so no other request of the
process can run while the saved proxy is global. Installing the proxy around
each request was rejected: every other request started meanwhile went through
it too, and supported requests had to queue behind each other. The dispatcher is
kept until the proxy URL or `NO_PROXY` changes, and a replaced one closes only
once every fetch still using it has settled, so a request that follows a
redirect on the old proxy is not cut off. The server advertises support
only where Bun runs or this capture works; a Node build where it fails reports
the setting as unsupported instead of sending requests direct. Clearing removes the override and
leaves the normal launch proxy and `NO_PROXY` rules in place. A settings read
failure at startup also leaves the launch proxy usable.

### Why runtime guards remain at external inputs

YAML, HTTP JSON, policy-file JSON, process output, thrown values and optional
runtime APIs are not established by TypeScript. Guards keep their existing
acceptance rules, including inherited dictionary members and malformed values.
The checked optional fields of tunnel data do not imply a complete provider
record.

### Why copied helper fixtures emit TypeScript

`path-realpath-cache.ts` declares its injected realpath callback and retained
cache entries. The bare Node fixture in `fs/routes.test.js` emits the helper
alongside the filesystem modules before importing them without dependencies.
Its string and callable guards retain the existing JavaScript fallback for
invalid injected values.

`web-package-paths.test.js` strips types before writing its installed-layout
JavaScript fixture. It runs without a workspace source resolver, preserving
the installed package's self-discovery contract.

### Why package entry fields retain Node validation

`web-package-paths.ts` reads the package-owned manifest contract, whose `main`
and `bin.openchamber` fields are strings. The name check selects the web package
before using these fields. JSON decoding adds no schema or coercion, so missing
or malformed entry fields still produce the original property-access or Node
`path.resolve` errors. The malformed-entry fixture covers these failures.

### Why Tailscale diagnosis checks the target

`tailscale-tunnel.ts` requires a resolved target when checking backend status.
Availability can be true only when a target exists; diagnosis checks both
bindings so TypeScript can establish the same invariant. A missing target keeps
the dependency-installation result and never runs a status command.
The macOS app binary receives `TAILSCALE_BE_CLI=1`, and foreground Serve/Funnel
configuration ends with its CLI process. Approval links, backend state names,
SIGINT cleanup and startup timeout behavior follow the existing CLI contract.

### Why update versions retain decoded JSON types

`getCurrentVersion` and registry fallback results pass through truthy version
values without checking for strings. Their types retain numbers, booleans,
arrays and objects. The version comparator already coerces its inputs with
`String`; release-note range types let that comparator receive the original
values without claiming validation in the functions that forward them.

The API channel regex makes its existing string coercion explicit. `RegExp.test`
performs the same conversion for decoded JSON, so this preserves array and object
versions without changing standard-library declarations. Package discovery
passes a file URL's `href` to the JavaScript helper, whose inferred parameter is
a string; `fileURLToPath` resolves that href identically to the original URL.

JSON object guards establish field access only. String, number and array checks
still decide which API fields are usable. A missing or malformed installed
version retains the existing fallback; truthy unchecked versions remain visible
in update results.

### Why package-manager output accepts two version separators

[pnpm list](https://pnpm.io/cli/list) separates package names and versions with
whitespace; npm, Bun and Yarn print `name@version`. Global version detection
accepts both formats.

[pnpm add](https://pnpm.io/cli/add#--allow-build) restricts dependency build
scripts in pnpm 10+. Update commands approve the existing `msgpackr-extract` and
`node-pty` builds only from 10.4 onward, because earlier releases reject
`--allow-build`.

### Why Linux npm checks the containing directories

npm moves aside the old package and its executable link before replacing
them. Write and search access are needed on the scope directory and the
global bin directory even when the package files themselves are readable.
If npm has bin linking disabled and there is no old link, it can leave the
bin directory alone.
The CLI and web route check those directories before their update can stop
the server. Unresolved directories are left to npm; only an access denial
triggers the permission guidance.

### Why npm updates derive a custom prefix from the installed package path

SSH installation places `@openchamber/web` under `~/.openchamber/npm-global`
with `npm install -g --prefix`, while the host's default global npm prefix
often remains `/usr/local`. Setting `npm_config_prefix` on the server process
was rejected because child terminals and agent shells inherit the server
environment; `nvm` refuses to load when `npm_config_prefix` is set, and user
`npm -g` commands in terminals would target OpenChamber's private prefix.
`npm-install-prefix.ts` derives the prefix directly from the running package's
global `node_modules` layout, rejecting pnpm, Yarn, Bun, Volta and local
project trees. Linux permission checks inspect that prefix's `bin` and
`@openchamber` directories directly. The `bin-links` read, version verification
and update commands pass `--prefix` unless `npm prefix -g` confirms the same
folder. A failed `npm prefix -g` keeps the running package's prefix: falling
back to npm's default could update and verify a second copy. `--prefix` is left
out for a matching folder because it can switch npm to another global config
when that config is what sets the prefix.

Windows keeps the plain global install. Its probes and updates go through
`cmd.exe`, which expands percent signs in a prefix even inside double quotes.

### Why package-manager detection does not hold up the server

The probes run with `spawnSync`, and the server answers no request while one runs on its main thread. Every update check asks for the package manager: 3 s after each page load, then on a timer (hourly by default), and on each check the user starts. These checks take the package manager from the first detection. With npm each repeat took 0.75 to 0.95 s, long enough for a delete made then to be lost when the page reloaded.

`POST /api/openchamber/update-install` asks `detectPackageManagerDetails()`, which returns a copy of the same first detection. The global root and the resolved executable in it are a snapshot for the update log. `getUpdateCommand()` resolves the executable again and `getNpmUpdatePermissionError()` checks the directories again at install time, so the install takes only the package manager name from the first detection.

If the detection cache is empty, an update check runs the probes in a worker so the server can keep answering requests. Concurrent checks share that detection. The first result to enter the cache wins, even if it comes from the main thread while the worker is running.

The worker uses the server's `process.argv[1]` to detect the install path. `SHARE_ENV` gives it startup environment changes and preserves case-insensitive environment lookup under Node on Windows.

Detection runs on the main thread if the worker fails, exits without a result, or takes more than two minutes. Bun before 1.4 always detects on the main thread because it lacks `SHARE_ENV` support. The desktop runtime reports Electron directly.

### Why DO_NOT_TRACK drops the install ID and keeps the update check

`usage-reporting.ts` decides whether an update check carries the anonymous
install ID. Enterprise mode and the
[DO_NOT_TRACK](https://consoledonottrack.com) convention both turn it off; any
value except empty, `0` or `false` counts as set. The check itself keeps running
without the ID, because dropping it would also stop security fixes from
reaching the user. The server and the VS Code extension host read the variable
where the report is sent, and the enterprise-policy endpoint returns
`doNotTrack` so Settings can show the usage-report checkbox as off with the
reason.

### Why WebSocket send accepts raw Buffer arrays

The installed `ws` implementation forwards non-string send data through
`buffer-util.toBuffer`, which calls `Buffer.from` for arrays. `SendData` includes
`Buffer[]` to describe that existing acceptance without converting or
concatenating received frames in the proxy. This does not promise fragment
concatenation: the contract test retains the installed array-to-byte conversion.

The upstream WebSocket receives an explicit HTTP origin derived from its target.
The `ws` client makes origin optional, while protected upstreams require it.
The pending queue checks that a shifted frame exists before reading its tuple;
the synchronous queue loop guarantees occupancy during normal forwarding.
