# Bundled OpenCode server

## Ownership

This folder is the bundled OpenCode server that both `@openchamber/web` and the Electron desktop app ship: `opencode serve` assembled from OpenCode's npm packages (`@opencode/server` and the packages it imports), pinned by the exact `@opencode/server` version in `packages/web/package.json` and `packages/electron/package.json`.

- **Web (`@openchamber/web`):** `packages/web/scripts/prepare-opencode-server.mjs` bundles it with Bun into `packages/web/build/opencode-server/`, copies `photon_rs_bg.wasm`, and writes `assets/manifest.json` with `mode: "node_modules"`. The four native wrapper packages (`@lydell/node-pty`, `@parcel/watcher`, `@ff-labs/fff-node`, `@opencode/pty`) live in `packages/web/package.json` `dependencies` so npm/Bun installs the host platform's prebuilt binaries and `assets.mjs` resolves them from `node_modules` at runtime.
- **Desktop (`@openchamber/electron`):** `packages/electron/scripts/prepare-opencode-server.mjs` calls the same bundler into `packages/electron/resources/opencode-server/` and downloads the target platform/architecture's native packages into `assets/` so cross-arch installers carry the right binaries. `packages/electron/scripts/verify-opencode-server.mjs` checks a staged or packaged copy.

The web server owns starting and stopping it. `lib/opencode/env-runtime.js` resolves `OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR`, Electron's `resources/opencode-server/serve.mjs`, or the built web package's `build/opencode-server/serve.mjs` as the `bundled` OpenCode (ahead of `PATH`, behind explicit `OPENCODE_BINARY` / Settings / policy) and runs it through `resolveManagedOpenCodeLaunchSpec` on Node: Electron's executable with `ELECTRON_RUN_AS_NODE=1` in the app, the host's Node in web/CLI and HMR. When the host Node is older than 22.16, is any Node 23, or is no Node at all (such as Debian's Node 20 in Docker or a Bun binary symlinked as `node`), `bundled` is skipped and resolution falls back to `PATH` because `@opencode/core`'s Node build relies on `node:sqlite`, `node:module` `registerHooks`, and `node:vm` dynamic imports. The floor comes from its SQLite client (`@effect/sql-sqlite-node`): it imports `backup` from `node:sqlite`, which Node 22.15 lacks, so the server exits before it listens, and it calls `StatementSync#setReturnArrays`, which no Node 23 has. The desktop's SSH manager repeats the same rule in the probe it runs on a remote host (`remoteHasBundledOpenCode` in `packages/electron/ssh-manager.mjs`) to decide whether that host still needs its own `opencode`, so a new floor changes both. On Linux musl hosts (Alpine), the web package's `node_modules` bundle is also skipped because `@lydell/node-pty` ships glibc-only Linux binaries. From there `lib/opencode/lifecycle.js` treats it like any OpenCode binary.

- `serve.mjs`: the entry. Answers `--version` without loading OpenCode, refuses every command but `serve`, adds the operating system's CA certificates to the default TLS trust, sets the native paths, then loads the server. It runs as a bundle; the bundler defines `__OPENCODE_SERVER_VERSION__` from the pinned `@opencode/server` version.
- `http1-fetch.mjs`: puts every outbound request on HTTP/1.1 (see *Invariants*).
- `args.mjs`: the command line, `serve [--stdio] [--hostname] [--port] [--cors]...` and `--version`.
- `assets.mjs`: points OpenCode at the staged natives (`OPENCODE_NODE_PTY_PATH`, `OPENCODE_PARCEL_WATCHER_PATH`, `OPENCODE_PHOTON_WASM_PATH`, `FFF_BINARY_PATH`, `OPENCODE_FFF_FFI_PATH`, `OPENCODE_PTY_BIN`, `OPENCODE_RIPGREP_PATH`) from `assets/manifest.json`.
- `plugin-secrets.mjs`: exports the module-local resolver imported directly by the bundled OpenCode loader; it publishes no global. It looks up the host-written authoritative binding for the exact plugin directory, declared option field, current installation id, and active record version in `guest-plugin-secret-bindings.json` under `OPENCHAMBER_PLUGIN_SECRETS_DIR`, reads the value from `PluginSecretVault` in `../server/lib/guests/plugin-secret-vault.ts`, and returns resolved options only in memory plus a hash revision so rotation reloads the plugin. Unavailable vaults, missing bindings, or missing values omit the marker instead of leaking it or failing the plugin.
- `plugin-runtime.mjs`: publishes OpenCode's plugin SDK (`@opencode/plugin`) and shared host `effect` modules so plugins get the host's copies instead of nested `node_modules` duplicates, and loads the `.ts` and `.mts` plugin files under `node_modules` that Node refuses: it transforms their types and resolves the relative imports an npm plugin written for Bun's resolver uses — an extensionless one, or a `.js` suffix naming a `.ts` file. Resolution also covers a plugin loaded from a local checkout outside `node_modules`, which is how a symlinked plugin install points at its source.
- `bun-sqlite.mjs`: the part of `bun:sqlite` OpenCode's 1.x session import reads `opencode-next.db` with, over `node:sqlite`.
- `history-pack.mjs`: the format of packed history and the reader that the bundled SQLite driver passes every row through.
- `history-packer.mjs`: moves the long values of quiet sessions into packs, removes the packs of deleted sessions and puts everything back (`unpack`).
- `history-compact.mjs`: runs the packer as its own process, `history-compact.mjs <pack|compact|unpack> <opencode.db>`. The build stages it as `chunks/history-compact.mjs`.
- `history-schedule.mjs`: starts `pack` from the server when `OPENCHAMBER_HISTORY_PACK` is `1` or `true`. It is off by default.
- `server.mjs`: `opencode serve` in `default` and `stdio` modes. Service mode, the upstream web UI and the remote tunnel remain outside the desktop's server contract.

## Invariants

- It behaves as `opencode serve` does for the managed lifecycle: `--version` prints the bare version, `serve` prints `server listening on <url>` (`{"url":"<url>"}` with `--stdio`) on stdout, takes its password from `OPENCODE_PASSWORD` or `OPENCODE_SERVER_PASSWORD`, and with `--stdio` exits when stdin closes, which is how Windows stops it.
- `server.mjs` maps the environment to server options exactly as OpenCode's `packages/cli/src/server-process.ts` does for those two modes, and runs on the `latest` channel: the same `opencode.db`, `opencode.log` and data folders as the user's own release CLI. A bump of OpenCode diffs that file between the old and new tag (the `opencode-v2` skill, *Bumping the pinned OpenCode*).
- It imports OpenCode 1.x sessions the way the CLI does. `@opencode/core` maps its 1.x import (`#v1-migration`) to a no-op under the `node` condition, so the bundle resolves it to the Bun build, `v1-migration.bun.js`, with `bun:sqlite` served by `bun-sqlite.mjs` and `Bun.CryptoHasher` rewritten to `node:crypto`. Measured on 2.3.2: the same 1.x database imported by the bundle and by the CLI gives identical `session_v2`, `session_message` and `event_sequence` rows, `opencode-next.db` included.
- It removes `ELECTRON_RUN_AS_NODE` from its environment before anything starts: tools, MCP servers and shells inherit it, and an Electron app they launch would otherwise start as plain Node.
- Its environment keeps the user's own `NODE_ENV`, or none, however many npm plugins it loads: tools, MCP servers and shells inherit it (see *Why the bundle reads `NODE_ENV` at runtime and not a constant*).
- Its TLS connections to `opencode.ai` and its subdomains offer Bun's cipher list, which `serve.mjs` adds through `tls.connect` before OpenCode loads. Without it, OpenCode Zen's free models answer 429 `FreeUsageLimitError`. All other hosts keep the runtime's default ciphers, and an explicit `--tls-cipher-list` turns the substitution off.
- Every outbound HTTP request it makes speaks HTTP/1.1: `http1-fetch.mjs` sets an `undici` global dispatcher with `allowH2: false` before OpenCode loads. That covers Node's global `fetch` on every runtime (undici 8's `setGlobalDispatcher` also installs a wrapper under the older dispatcher symbol that Node 22 and 24's bundled undici read) and the `undici` OpenCode imports itself. When Node itself routes `fetch` through the environment proxy, which it shows by installing its own `EnvHttpProxyAgent` as the global dispatcher at startup (only with the env proxy switched on and a proxy variable set; read from that state before `undici` loads, since undici 8 replaces a dispatcher Node 22 left only under the older symbol, rather than by parsing Node's flags), the dispatcher is an `EnvHttpProxyAgent` that keeps Node's behavior: lowercase `no_proxy` over `NO_PROXY` (a `*` inside a longer list counts only where the runtime's own undici is 8 or newer, as Node 26 does and Node 24 does not), `http:` targets tunneled with CONNECT where the runtime's undici is older than 8 and forwarded where it is 8 or newer, as each Node does, HTTP/1.1 to the proxy itself as well, and loopback always direct; `NO_PROXY=*` keeps bypassing everything. OpenCode's own agent for providers with a client certificate (`client-tls.node.js`) passes its dispatcher explicitly, so `prepare-opencode-server.mjs` adds `allowH2: false` to it while bundling and fails the build when it cannot. The bundle carries one `undici`, the one `packages/web/package.json` pins: `undiciPlugin` resolves every import of it, OpenCode's included, to that copy, and bundling fails when the pin is older than the version `@opencode/core` names.
- Its TLS connections trust the operating system's CA store on top of Node's bundled list, as OpenCode's CLI does with `--use-system-ca`: `serve.mjs` calls the web server's `applySystemCertificates` (`server/lib/system-ca.ts`) before OpenCode loads. Without it, a provider behind a TLS-inspecting proxy whose root only the OS trusts fails with `SELF_SIGNED_CERT_IN_CHAIN`. A process started with `--use-openssl-ca`, in any form Node accepts on the command line or in `NODE_OPTIONS`, keeps OpenSSL's store.
- Each address it connects to gets 5 seconds before the next one is tried, as in the web server (`server/lib/network-defaults.ts`): `serve.mjs` calls `applyConnectAttemptTimeout` before OpenCode loads. Node's default of 250 ms fails every request with `fetch failed` when the host's IPv6 is unreachable and the IPv4 handshake takes longer than that, which breaks ChatGPT sign-in and provider calls on slow or distant connections while Bun, which OpenCode's CLI runs on, connects.
- In stdio mode the server removes both password environment variables after reading them so tools cannot inherit the lease credential.
- It is a server script, never a command. The web server never puts its folder on `PATH` or its path in `OPENCODE_BINARY`, so a terminal or an agent's shell runs the user's own `opencode` or none.
- The staged natives match the target platform and architecture, not the build host's: Windows arm64 builds on x64 and macOS x64 on arm64. `verify-opencode-server.mjs` reads every native file's header to prove it.
- The desktop's staging carries `rg` from the ripgrep release `@opencode/core` pins (`dist/ripgrep/release.js`, checked against its SHA-256), as OpenCode's own release builds do: OpenCode's grep and glob tools use it without downloading one, and it is appended to the agent shell's `PATH`, behind any `rg` already there. The web package's `node_modules` mode ships none; there OpenCode downloads `rg` on the first search and the shell finds that copy afterwards.
- The bundle stages no `@number0/iroh` binding. OpenCode 2.4 loads it lazily, only for its experimental machines (remote workers), which this server does not offer.
- The bundle carries the JavaScript of the Claude Agent SDK, at the version `@opencode/core` names as its optional peer, so OpenCode's Claude Agent provider works. The SDK's platform package (a Claude Code binary) stays out: the provider runs the user's `claude`.

## Decisions

### Why SQLite caches only prepared statements

The Node SQLite client uses Effect's cache, whose completed lookup fibers keep their caller's spans and stack frames. A new SQL shape can then retain the entire conversation that produced it. In a Linux Electron replay with 2,220 seeded messages, live heap grew by about 81 MiB per turn. The web and desktop bundles replace only the two cached lookups with a connection-local LRU of synchronous statements. Uncached preparation, SQL errors, capacity and expiration stay with the driver's rules. When upgrading `@effect/sql-sqlite-node` or Effect, check whether a completed lookup still retains its fiber before removing the rewrite.

### Why old history is packed and not left as JSON

OpenCode keeps every message and tool result as JSON text in one SQLite file, with images as base64. After three months of heavy use that file was 18 GB with no free pages in it. `history-packer.mjs` takes sessions nobody touched for three hours and replaces each JSON string of 160 characters or more with a short marker. Text goes to `openchamber_pack` in zstd blocks of about 1 MB, and an image goes there once as raw bytes for every session that shows it.

These must stay true:

- **The same bytes come back.** The packer cuts string literals out of the stored JSON text and the reader splices them in again, without parsing and writing the JSON anew.
- **Every read goes through `createUnpacker`.** The bundler adds it to the three places where the SQLite driver returns rows, raw queries included, and fails when it finds a different number of them. Code that opens `opencode.db` by itself gets markers.
- **Short fields stay in the row.** OpenCode filters by status, time, tokens and model with `json_extract`.
- **Searched text stays in the row.** OpenCode's search triggers read the text of user messages, answers and compaction summaries in SQL, so a marker there would enter the search index. The packer checks those texts again after packing, because JSON can escape the same text in two ways.
- **Each step is one transaction, and a row is replaced only if it still holds the text that was packed.** Killing the process at any moment, or a message arriving meanwhile, loses nothing. The background run rests between steps so OpenCode does not wait behind a row of write locks. The next run continues from `openchamber_pack_state`.
- **1.x rows are packed only when nothing will import them.** That covers sessions that already have a 2.x copy and ones last changed before the import finished. The top-up copies the rows of the others as they are.
- **Pack ids are never reused** (`AUTOINCREMENT`), so a leftover marker cannot point at another session's text.

An OpenCode without this patch, such as the user's own CLI, still opens such a database. It shows `[Compressed by OpenChamber] ocpack:…` in place of a long tool result, which is why the marker is written in words, and the model sees the same if the session continues there. That is why packing is off by default and why `unpack` exists. A fork made there copies markers, so `collectOrphans` keeps the packs that a fork still names after its parent is deleted. It looks for those names in a read transaction, because reading every fork under the write lock would stop OpenCode from saving messages. The deletion checks image references again, since another server's packer may have used the image meanwhile. The packs have no foreign key for the same reason.

Packing leaves free pages in the file, and OpenCode fills them with new messages before the file grows. `compact` also gives them back to the disk with `VACUUM`. It needs the database to itself and refuses while any OpenCode has it open. It also switches the file to incremental vacuum, after which `pack` returns pages in small steps while OpenCode runs.

Rejected alternatives:

- **Compressing SQLite pages** (a custom VFS) would give a file that the user's own CLI cannot open at all.
- **Recompressing PNGs** needs the original deflate stream back. Node's zlib reproduced none of 249 sampled images. Keeping pixels instead saves about half of their size, but costs about 23 ms of blocked server time per image on every read.
- **Text blocks shared by neighbouring sessions** took 15 to 20% less space at 8 MB on a 420 MB sample and took three to five times longer to decode. Deleting one session would also mean rewriting blocks its neighbours use. Sessions keep their own blocks, so deleting one deletes its text.

### Why Code Mode publishes a child ID before the tool returns

OpenCode 2.6 omits the child ID in `toolCalls` and discards nested progress.
The user needs that ID to answer a page or secret request while the script
waits. `chatCardsPlugin` marks the foreground call context only after it
has attached `metadata.openchamberCallID` to the matching row by call key.
Render and secret cards need the full input, including HTML longer than
the normal preview. Refuse a card that would exceed the row budget before
starting it. Keep its ID when the result arrives, even when the script
discards the result. The card's own progress replaces the rest of that
row's metadata, because the render tool reports there that the server accepted
a page and the chat may draw it. The plugin runtime advertises this support only in
the bundle. On upgrades check both the live progress and final metadata.

### Why session assets use the session's location

The bundle defaults `session_asset` to on while respecting explicit config and environment overrides. OpenCode 2.6 checks the flag in `global.config`, which starts another copy of every local MCP server just to list images. `scopeSessionAssets` resolves it in the session's own location. The rewrite shares Bun's one load hook for the session handler with conversation rewind. External servers decide their own flag.

### Why plugin secrets resolve inside the bundled OpenCode loader

OpenCode originally only passes plugin `ctx.options` from config text, which forced a secret into a `{file:…}` reference and a plaintext file on disk. The bundler's `pluginOptionsPlugin` now wraps the loader's option handoff with a module-local import: minimal markers stay in `opencode.managed.json`, the plugin directory identity and plugin id do not change, and the values live only in OpenChamber and OpenCode memory and the OS-protected vault. The marker carries no identity or grant; the resolver requires the host's authoritative binding for the loaded directory, declared field, and current installation. Resolving in the child rather than streaming a map from the parent also keeps rotation working after managed process adoption and across a separate desktop `server-service`, where no parent IPC survives. External OpenCode builds are not patched and the managed config strips markers for a non-bundled binary, so they receive no secret.

### Why a script on Electron's Node and not OpenCode's CLI binary

The CLI binary OpenCode publishes is a Bun executable that also carries its terminal UI, its web app and Bun itself: 213 MB in the app, against 33 to 40 MB, depending on the platform, for this server and its natives, which run on the Node every Electron build already contains. The managed lifecycle stays the same because the script answers the same command line.

### Why the server offers Bun's TLS ciphers

Zen's free tier lets a request through only when the TLS ClientHello's cipher list matches the one OpenCode's Bun CLI sends; headers such as `x-opencode-client` and `user-agent` play no part. Checked on 2026-11-20 by replaying one captured request: Node's and Electron's default cipher lists got 429, an arbitrary other list got 429, Bun's list got 200 from both Node and Electron's Node. Signature algorithms and key-exchange groups left at Node's defaults pass. The list is added per connection in `tls.connect`, which `fetch` calls too. Setting `tls.DEFAULT_CIPHERS` would cover the whole process, and a remote MCP server that needs a suite outside Bun's list, such as `ECDHE-RSA-AES128-SHA256`, could then no longer connect. Drop it when Zen accepts the desktop's server (`x-opencode-client: openchamber`) on its own.

### Why the server adds the system certificates itself and not `NODE_USE_SYSTEM_CA` in its environment

OpenCode's CLI compiles `--use-system-ca` into its own arguments, so the CLI process trusts the OS store and the shells, MCP servers and tools it starts keep their own trust. The variable in the launch environment would reach all of those children too. `tls.setDefaultCACertificates` changes only the calling thread; OpenCode's worker threads (image processing, Claude folder operations) open no TLS connections. On a host Node without that call (before 22.19, or 23.x to 24.4) the server still starts and the trust store in use stays as it is, including any `NODE_EXTRA_CA_CERTS`, as in the web server. It logs one warning when the step reaches a missing API; with OpenSSL trust chosen, or on 22.15 to 22.18 when the OS adds no certificate, the step ends before that.

### Why a child process and not the server inside the app's own process

OpenCode in the main process would share its fate: a hung or crashing agent would take the OpenChamber server and every window with it, and the server could no longer restart OpenCode on its own. A child keeps the restart, health and orphan machinery the lifecycle already has for every OpenCode, at the cost of the memory of a second Node process.

### Why `serve.mjs` sets the native paths and not a module imported first

The bundle splits into chunks, and an entry's statically imported chunks run before the entry's own code. OpenCode resolves its PTY binding while its modules evaluate, so the paths are set in the entry before it imports the server dynamically; a statically imported setup module would run after OpenCode already looked. The entry passes its own assets URL because `assets.mjs` runs from a chunk folder after bundling.

### Why the natives come from the registry and not from `node_modules`

`bun install` installs the platform packages of the build host only. Fetching the target's packages by the versions their parent packages name gives a cross-architecture build the right binaries and a host build the same files a release gets.

### Why a native wrapper newer than OpenCode's comes through a root override

The bundle carries the JavaScript of `@parcel/watcher` and `@ff-labs/fff-node` from the copy `@opencode/core` resolves, while the web package's users get the binary of the version `packages/web/package.json` pins. The two halves talk over a private interface, so they must be one version. `@opencode/core` pins these packages exactly and can stay behind for a long time, and an entry in the root `overrides` moves its copy and ours together; the desktop's staging follows, because it reads the binary's version from the same installed copy. `assertWebNativeDependenciesMatch` compares the pin with the copy that went into the bundle and refuses an override older than the version OpenCode names. `@parcel/watcher` is held at 2.6.0 this way: it fixes a crash while loading and, on Linux, reading uninitialised memory for a file that vanished.

### Why some loaders are rewritten during bundling

`ffi-rs`, FFF's binary finder, photon's wasm loader and Turndown look for files next to their own package at run time, which a bundle no longer has; `jsonc-parser`'s `main` is a UMD build that requires its parts at run time. The plugin in `prepare-opencode-server.mjs` makes the same rewrites as OpenCode's Node build (`packages/cli/vite.node.config.ts`) and takes `jsonc-parser`'s ESM entry, so each loader reads the staged file or bundled module instead.

### Why a declared interim note waits in an agent-run parent's inbox

OpenCode reports to the parent every time a subagent goes idle and wakes it for a model turn, also when the subagent only said "the build is running" and its own command will wake it again. The parent has nothing to act on, so that turn is wasted. `quietSubagentReportPlugin` changes `deliverReport` so that such a report is admitted to the parent's inbox without a wake; the parent reads it with whatever wakes it next, normally the subagent's final report.

The report itself cannot say which kind it is: it carries the last text, the status and the list of running work, the same for a progress note, for a question asked while a command runs and for a finished task that leaves a dev server up. An earlier version held every report with running work and delivered questions and finished results up to 10 minutes late. Guessing from the text was rejected, since a wrong guess hides a question. So the subagent says it: it calls `openchamber_interim` (`server/lib/agent-tool/interim-note.ts`) before it ends a turn only to wait, and `quiet-subagent-report.mjs` holds only a report declared that way. A subagent that forgets costs its parent one turn, as upstream; nothing else is delayed.

A declared note is still delivered at once when nothing is left running, when the report failed or was cancelled, under `subagent_join` (which holds reports itself), and for every parent that is not a top-level session another agent runs with `ownWork` (`metadata.openchamber.kind` `operator-child`). In an ordinary chat a user is watching, and workflow agents and Squad workers have their own stop rules.

A held note has two limits. After 10 minutes the timer wakes the parent if the note is still unread and the work still runs; stopped work stays silent, like a stopped session. The timer is lost when OpenCode restarts, and `server.mjs` starts OpenCode without a `lifecycle`, so OpenCode does not recover sessions at boot. The wait check-ins of `server/lib/dispatch-results` cover that: the restart also ended the subagent's command, the check sees that and wakes the parent within about a minute, and the parent reads the note then.

Bundling fails when one of the three rewritten places in `deliverReport` is gone. Drop the patch, the module and the tool once OpenCode stops waking a parent for such a note, or `subagent_join` becomes the default. External OpenCode binaries keep the upstream behavior and get no tool.

### Why agent sessions compact at 160k tokens

OpenCode compacts when the conversation nears the model's window, which on a 1M model means hundreds of requests at 300k tokens and more. A lead, a session another agent runs, a squad worker and a workflow agent resend that whole history on every tool step, and nobody scrolls back in them. `applyAgentCompaction` in `packages/web/scripts/agent-compaction-plugin.mjs` passes OpenCode's compaction settings through `agent-compaction.mjs`, which reads `metadata.openchamber` of the session and raises the buffer so these sessions compact at 160k. Replayed on four days of one project it cuts their input tokens about in half. The user's own chats, windows of 160k and less, and a configured `compaction.buffer` keep OpenCode's rule. `retryKindPlugin` applies it, because Bun gives each file to the first plugin that rewrites it and both patches sit in the compaction chunk. Bundling fails when the patched places change. External OpenCode binaries do not include this patch.

### Why the retry hook gets the request kind

OpenCode calls a plugin's `session.retry` hook for turns and for compaction summaries alike and does not say which one failed, although the request builder knows and passes `kind` to its other hooks. Limit failover needs it (`server/lib/limit-failover/DOCUMENTATION.md`, *Why the retry event names the request kind*). `retryKindPlugin` in `packages/web/scripts/retry-kind-plugin.mjs` adds the same `kind` to the retry event. For a summary it also adds `sessionModel`, the model the session itself resolved to, because OpenCode may run the summary on the `compaction` agent's model or fall back to the session's, and only `selectModel` in `session/compaction.ts` knows which. It writes to the event itself, because OpenCode reads the hook's decision back from that object. Bundling fails when either place changes: port the rewrite, or drop each field once OpenCode's `SessionRetry` carries it. External OpenCode binaries do not include this patch.

### Why the bundled server releases Windows worktrees after Git unregisters them

OpenCode's `worktree_remove` and a terminal's `git worktree remove` bypass
OpenChamber's Git routes. Git for Windows can remove the registration but
fail to delete the directory because a local MCP server still runs there.
OpenCode then treats the missing repository as a reason to require force.

`worktreeReleasePlugin` runs after a move has committed, whether applied
immediately or by a running session at its next step. Only the last
unarchived session leaving a linked checkout releases its locations. Open
terminals and client connections that retain a location keep it running.
The watch on Git's registration stays outside the checkout after the move
so a later terminal removal also clears OpenCode's saved entry.

For removal without a move, a clean status or explicit force lets the
tool release the open folder first. This keeps Git from stopping halfway
through a checkout when an MCP server runs in a subdirectory. Git still
decides whether removal is allowed. On failure the service checks the missing `.git` marker and a
successful listing of the primary checkout before recovering. For external
Git, both the registration and the marker must disappear. Git can
already have printed a permission error by the time the watch fires.

Release only local locations at or below that checkout. Use `rmdir` on
empty directories left on their paths, never recursive deletion. A
replacement directory keeps its contents. If another process still holds
the folder, the tool reports the leftover and drops the stale Git entry.
When updating OpenCode, check `session/move`, `session/execution`, `instance`, `worktree` and the built-in
tool's `removeFailure` together. Drop the patch when upstream covers
both removal paths. External OpenCode binaries do not use this bundle.

### Why the server closes a Windows folder watch itself

On Windows, `fs.watch` on a folder that is then deleted reports the folder's own absolute path without end, in Node and in Bun, and takes a whole core, mostly in the kernel (measured on 2026-11-25: Node 24.20, Bun 1.4.3, OpenCode 2.3.0). OpenCode watches `.git` and the parents of its config files this way, so deleting a project or worktree it has open was enough. `windows-folder-watch.mjs` wraps `fs.watch` before OpenCode loads and closes the watch at the first such event; ordinary events carry a relative name. A folder recreated at the same path is not watched again by that subscription, which matches a deleted folder on other platforms. Turning OpenCode's watcher off instead (`OPENCODE_DISABLE_FILEWATCHER`) would lose live config, skill and branch updates. The wrapper works on Node, which runs the bundle, and leaves watches with a non-UTF-8 encoding alone, where a relative name can decode to an absolute-looking one. An OpenCode the app does not bundle, including the Bun CLI, is not covered.

### Why the server checks for a free inotify instance on Linux

Linux gives each user a fixed number of inotify instances (`fs.inotify.max_user_instances`, often 128). With none left, `@parcel/watcher` (2.5.1, unchanged in 2.6.0) blocks the calling thread for ever: `Backend::run()` waits for a start signal that `InotifyBackend::start()` skips when `inotify_init1` fails (parcel-bundler/watcher#159). In OpenCode that is the main thread, so it stops answering and ignores SIGTERM, and its own 10 second limit on the call never fires.

`guardOpenCodeWatcher` (`server/lib/inotify.ts`) replaces `subscribe` on the loaded binding before OpenCode uses it. It asks for a new instance in a short-lived worker thread, because `fs.watch` on the main thread reuses the instance its event loop already has. On Bun, which can run the app server, all threads share one, so the check there starts a short process. Without a free one the subscription is rejected, which OpenCode logs before it goes on without live updates of that folder. The next subscription checks again.

The native watcher drops its instance with its last subscription, and every new start could freeze again. The guard therefore starts it with the server and keeps one watch on the binding's own folder until the server ends. Another program can still take the last instance between that check and the start. Only a native fix closes this gap. `server.mjs` releases the watch in its outermost finalizer, since `process.exit` with a live subscription aborts in the 2.5.1 binding (`double free`). Drop the guard when OpenCode ships a watcher that reports the failed start.

An OpenCode the app does not bundle has no guard. When no instance is free at its launch, `launch-notices.ts` starts it with `OPENCODE_FILEWATCHER_DISABLE=1`. It can still freeze if the instances run out later.

### Why an unchanged `HEAD` is not reported on Windows

Windows reports an access-time update as a change, so reading `.git/HEAD` can look like a branch switch, and OpenCode answers every `HEAD` event with git commands that read the file again (8 per event, measured on 2.3.0 and 2.4.1). The bundler rewrites OpenCode's own file watch to ask `createHeadGuard`, which drops the event when the file's identity, size and modification time are unchanged. The check sits in OpenCode's callback and not in the `fs.watch` wrapper, so plugins' watches keep every event. It compares metadata and not content, because reading the file would move its access time again. The first event always passes, so a switch made while the watch starts is not lost, and the filter applies only under a `.git` folder. A reftable repository keeps a placeholder in `HEAD` and is left unfiltered. Bundling fails when the code it rewrites is gone.

### Why the bundle carries OpenCode's 1.x import

The Node build OpenCode publishes leaves the 1.x import out, because the import reads `opencode-next.db` through `bun:sqlite`. Bundled that way, the server never imported 1.x sessions: a user coming from 1.x saw an empty session list, and the top-up (`server/lib/opencode/v1-migration-topup.ts`) had no OpenCode that could import missing ones. The import uses only `Database`, `query().all/get`, `run`, `inTransaction` and `close` from `bun:sqlite` and one SHA-256 hash, so a shim of those over `node:sqlite` keeps the import identical without shipping Bun. The shim turns foreign keys off, as `bun:sqlite` leaves them, so the import behaves as it does on the CLI. The bundle step fails when `@opencode/core` stops shipping the file or the rewrite stops matching, so a bump notices.

### Why a missing FFF binding allows startup

FFF reports itself unavailable without its native binding, and OpenCode falls back to plain file search. Failure to load that binding therefore leaves the server usable.

### Why plugins resolve the host's SDK

User-installed plugins can import `@opencode/plugin` without a copy installed beside them. Following OpenCode's Node build, the server publishes its Promise and Effect SDKs on `globalThis` and resolves plugin SDK specifiers to modules that re-export those copies.

Plugins and their transitive dependencies (such as provider plugins built on `@opencode/ai`) also exchange `effect` values — notably `Schema` instances — directly with the server. Under Bun's compiled `opencode` binary, OpenCode redirects `effect` and `effect/*` to the host's copies; without the same redirect in the Node bundle, an npm plugin resolves its own nested `node_modules/effect`, creating a second `effect` instance whose schemas fail to decode on the server (#8599). `plugin-runtime.mjs` publishes the server's core `effect` barrels (`effect`, `effect/ai`, `effect/crypto`, `effect/encoding`, `effect/http`, `effect/net`, `effect/observability`, `effect/process`, `effect/schema`, `effect/socket`) and their subpath namespaces on `globalThis` and redirects `effect` / `effect/*` imports from plugin importers (files under `node_modules` or local plugins marked with `__opencode_reload`) to virtual ESM wrappers generated with `export { local as "name" }` (which preserves reserved-word exports such as `Effect.try` and `Effect.catch` and works for both `import` and Node 24's `require(esm)`). Unused heavy barrels (`effect/cluster`, `effect/graphql`, `effect/cli`, `effect/workflow`, etc.) are omitted to avoid adding ~5.5 MB to the bundle, and non-plugin files outside `node_modules` keep Node's default resolution.

### Why conversation rewind has a bundled endpoint

OpenCode 2.6.4 still stages a revert with `files: false` by replaying the prior
file rewind from its original snapshot. The bundler adds
`POST /api/session/:id/revert/conversation-only` to stage, move or clear a
transcript boundary without reaching the snapshot service. It stores the mode
in OpenCode's legacy `partID` field so an authoritative read can identify a
conversation-only rewind after reload, even through the stock CLI. A local
projection guard checks for a staged file rewind on initial stage and checks
the expected conversation boundary on move or clear. This check runs inside
the same transaction as the mutation; replay uses the recorded boundary.
Stock routes retain their behavior. A stock or older bundled server rejects
the distinct path. Bundling fails when a required rewrite stops matching.
The OpenChamber server advertises
`api.session-revert-conversation-only.v1` from `/api/version` while this
bundled server is its ready managed or adopted process. For any other running
upstream (external, shared service, managed CLI) it reads that server's
`/openapi.json` and looks for this route, so a bundled server behind another
OpenChamber or VS Code is recognized without a version check or a trial rewind.

The route operates on one session. Conversation-only rewind uses it for the selected session only and leaves subagent histories and independent markers untouched; the file-restoring rewind still cascades through descendants on the client, parent last, because the OpenCode bus cannot atomically publish across different session aggregates.

### Why the loader transforms TypeScript plugin entrypoints

OpenCode imports a plugin from its installed package, and npm plugins commonly publish a `.ts` entrypoint under `~/.cache/opencode/npm/.../node_modules/`, where Node refuses to strip types (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`). In 2.7.2 the same import went through Bun, which transpiles TypeScript anywhere, so this regressed when the desktop switched to OpenCode's server on Electron's Node. For a `file:` URL whose path has a `node_modules` segment and ends in `.ts` or `.mts`, the loader reads the file, transforms it with `stripTypeScriptTypes` and returns it as a module, which bypasses the restriction without moving the plugin out of the folder OpenCode resolves it from. Transform mode, not strip mode: a plugin may use an enum or a constructor parameter property, and strip mode cannot emit their code. Every other URL, including a local TypeScript plugin outside `node_modules`, goes to Node's default loader and keeps its package format.

Plugins written for Bun also import their own modules without a file extension, or with the `.js` suffix tsc emits for a `.ts` file, and Node's ES resolver rejects both. The loader covers a subset of Bun's resolution, not all of it: an ES `import` from a plugin's own `.ts` or `.mts` file, of a `./` or `../` specifier that Node itself failed to resolve. A specifier ending in `/` names a directory and tries only the `index` inside it, so `./v1.js/` never loads `v1.ts`; a specifier ending in `.js` or `.mjs` is retried with the TypeScript suffix it stands for; an extensionless one is tried with each suffix appended, then the same suffixes on an `index` inside it. From an installed package's file the order is `.mjs`, `.mts`, `.js`, `.cjs`, `.ts`, `.json`; from a local plugin's file it is `.mts`, `.ts`, `.mjs`, `.js`, `.cjs`, `.json`, so a checkout's source wins over build output beside it. Those are the orders Bun 1.4.4 uses for these suffixes inside and outside `node_modules`. The file it finds goes back through Node's resolver, so a symlink loads as the same module as an import of its target. A resolution Node already makes stays Node's, and a `require()` from those files, such as one through `createRequire()`, is never probed.

A plugin's own file is one of two kinds. An installed package's file has a `node_modules` segment in its path. A local plugin, such as a file in a `plugins` folder that is a symlink to the TypeScript source in a checkout, is imported by OpenCode's loader (`prepareSource` in `@opencode/plugin`) with a `__opencode_reload` query on its entry and on every module outside `node_modules` it reaches, and the loader takes that query as the mark. Any other TypeScript file the server imports keeps Node's resolution and its error.

Local checkout files get only the resolution, never the transform: Node strips their types itself, so they carry Node's own limits, separate from the installed-package ones below:

- The bundle can start on Node 22.16 and 22.17, where type stripping is off by default, so a local `.ts` plugin fails there before any of its imports resolve.
- Node strips in strip mode, so a local plugin with an enum, a runtime namespace or a constructor parameter property fails to load on every Node version.

Installed packages still hit four limits, all gaps against Bun rather than regressions against 2.7.3:

- A `.ts` entry under `node_modules` always loads as a module, so a CommonJS-syntax `.ts` plugin fails, including one written with `import x = require(...)` or `export =`.
- A `.cts` entry fails: Node's CommonJS loader strips types again by file extension and refuses the path, whatever source a hook returns.
- A `.tsx` entry or import fails: the loader transforms only `.ts` and `.mts`, so Node still rejects the extension.
- Node 26 removed the transform mode, so there the loader falls back to strip mode: a plugin with an enum, a runtime namespace or a constructor parameter property fails to load, while a plugin that only carries types still loads.

### Why both Claude Code flags gate the same roots

The server reads `.claude` directories only for skills, so either `OPENCODE_DISABLE_CLAUDE_CODE` or `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` disables those roots.

### Why worker threads are bundled alongside chunks

OpenCode spawns `photon-worker` for image resizing and `claude-folder-worker` for Claude Agent folder operations via `new URL("./<name>.js", import.meta.url)` from modules that land inside `chunks/`. `prepare-opencode-server.mjs` rewrites those specifiers to `.mjs` and bundles both worker entrypoints into `chunks/`, while `photon_rs.js` also falls back to `process.env.OPENCODE_PHOTON_WASM_PATH` because worker threads do not inherit `globalThis.__OPENCODE_PHOTON_WASM_PATH`. Bundling fails if either specifier or entrypoint disappears.

### Why chat local MCPs pool by default

OpenChamber gives each projectless chat its own directory under `<chatsRoot>/<YYYY-MM-DD>/session-<uuid>`. Since 2.5.0 OpenCode pools non-legacy remote MCP servers unless `pool: false` or the server uses an `identity`, but local stdio servers still default to `pool: false` and are keyed by `McpStdio.resolveCwd(directory, config.cwd)` (defaulting to `directory`), so opening several projectless chats otherwise spawns duplicate stdio MCP processes per chat. `mcp-pool-cwd.mjs` installs `globalThis.__openchamberIsChatDirectory` and `globalThis.__openchamberMcpCwd`, and `prepare-opencode-server.mjs` rewrites `makeEntry` so:

- Remote MCP servers keep OpenCode's own rule: pooled unless `config.pool === false`, legacy, or using an identity.
- Non-legacy local stdio MCP servers inside the managed chats root pool under `<chatsRoot>` unless `config.pool === false` (explicit `config.cwd` is preserved).
- Local MCP servers in regular projects stay unpooled by default and pool only when `config.pool === true`.

Only the shared connection's directory and pool key use the Chats root.
Private fallback after a legacy negotiation or refused shared handshake keeps
the original chat directory. Explicit `cwd`, including relative paths, keeps
its configured meaning. Paths on macOS retain case so separate directories on
case-sensitive volumes cannot opt a project into the Chats defaults.

### Why pacote's git fallback is rewritten during bundling

A plugin installed from a private Git repository first downloads the hosted tarball, which `codeload.github.com` answers with 404, and pacote then falls back to `git clone` with the user's Git credentials. pacote 21.5.1 picks that fallback by testing `er.constructor.name` against `/^Http/`, and minification renames the error class (`HttpErrorGeneral` became `V_`), so the 404 was rethrown and the plugin never installed or updated (#7966). OpenCode carries a fix in its own repository (`patches/pacote@21.5.1.patch`) that tests `statusCode >= 400` or a `TAR_` error code instead; Bun applies it only inside that repository, and the npm packages this server is built from get the unpatched pacote. `pacoteGitFallbackPlugin` in `packages/web/scripts/pacote-git-fallback-plugin.mjs` ports that guard to `lib/git.js`; the patch's other hunks, for plugins in a repository subdirectory (`::path:`), are not ported. Bun's `keepNames` would keep the class name in general, but Bun 1.4.4 ignores it (the CLI flag and both `Bun.build` forms give a renamed class), and turning identifier minification off costs 3.5 MB of bundle. Bundling fails when the guard's text is gone: drop the rewrite if pacote fixed the check, or port it.

### Why wildcard matching does not use OpenCode's regex

Before a shell command runs, OpenCode checks it against the permission pattern it would save for it, and that pattern contains the command's own text. `Wildcard.match` turns every `*` into `.*`, so a PowerShell here-string with a few dozen asterisks followed by a method call backtracks without end and the server stops answering every session (#9437, anomalyco/opencode#75507). `wildcardMatchPlugin` in `packages/web/scripts/wildcard-match-plugin.mjs` replaces that function with `wildcard-match.mjs`, the scan from anomalyco/opencode#75510, which gives the same result without a regex. Two details keep it the same: a trailing ` *` also matches the bare prefix, so `ls *` covers `ls`, and case is folded the way a RegExp with `i` and without `u` does it, one code unit at a time and never from non-ASCII to ASCII. OpenCode's browser plugin keeps its own copy of the regex; it only compares browser operation names, never a command. Bundling fails when the function changes: drop the rewrite if OpenCode fixed it, or port it.

### Why the bundle has its own undici pin and not OpenCode's

`@opencode/core` pins `undici` exactly, and its releases move that pin later than undici publishes security fixes. Two copies in the bundle would leave OpenCode's client-certificate requests on the old one. A Bun override scoped to `@opencode/core` gives one copy too, but it moves `bun.lock` to another format version, and an unscoped override would force undici 8 on `node-gyp` and `@electron/get`, which need 6 and 7. Resolving the import while bundling leaves the lockfile alone. OpenCode uses only `Agent` and `fetch` from it, and `@effect/platform-node` accepts any 8.x from 8.12.2.

### Why outbound requests stay on HTTP/1.1

undici 8, bundled in Node 26 and imported by OpenCode on every runtime, uses HTTP/2 by default. Before 8.14, an aborted request on an established HTTP/2 session leaves a stream with no `error` listener, and when the session's idle timer fires (4 s) it throws `InformationalError: socket idle timeout` (`UND_ERR_INFO`) as an uncaught exception, so the server dies and the lifecycle restarts it every few minutes (#7997, nodejs/undici#6143). OpenCode's MCP client aborts its requests whenever it closes a remote MCP connection. Node 24 escaped only because loading `node:http` installs Node's own undici 7 agent, which has HTTP/2 off, as the global dispatcher. Turning HTTP/2 off fixes the cause; catching `UND_ERR_INFO` would hide every other informational error with it. Measured on 2026-12-09: undici 8.14 no longer crashes on any Node, and Node 26.15.0 no longer crashes even with undici 8.12, while Node 26.14 still does. The `undici` in the bundle is past the fix, but global `fetch` without the dispatcher would run on the undici inside the host's Node. Drop the dispatcher once the oldest supported Node 26 is 26.15.

### Why `/api/experimental/generate/*` honors `x-opencode-directory`

Upstream OpenCode's `GenerateHandler` binds every `/api/experimental/generate/*` route to `global.config` (`~/.config/opencode`) regardless of `x-opencode-directory` or `location[directory]`, so a custom provider declared only in a project's `opencode.json` (or a project plugin) works in regular chat and appears in OpenChamber's model pickers, yet fails every Walkthrough and Small Model call with `ModelNotFoundError`. `generateLocationPlugin` in `prepare-opencode-server.mjs` rewrites `GenerateHandler` to resolve `locations.get(ref)` from `location[directory]` or `x-opencode-directory` when the request names one, falling back to `global.config` when neither is present (which preserves upstream's `process.cwd()` independence). Bundling fails when the handler's anchor changes: port the rewrite, or drop it if upstream OpenCode honors the request directory itself.

### Why the bundle reads `NODE_ENV` at runtime and not a constant

`Bun.build` replaces `process.env.NODE_ENV` with a constant unless the build defines it, with or without `minify`. The constant is `"production"` since Bun 1.5.0 and was `"development"` before. In the bundle the default of npm's `omit` option (`@npmcli/config`, `definitions.js`) then reads `["dev"]`, and `buildOmitList` sets `process.env.NODE_ENV = 'production'` whenever that list holds `dev`. OpenCode builds that config the first time it installs an npm-package plugin, so the server's environment turns to `production` and stays there, and the shells and MCP servers it starts inherit it (#9489).

`prepare-opencode-server.mjs` defines `process.env.NODE_ENV` as `process.env.NODE_ENV` in the engine and worker builds. Bun leaves every read in place, so the bundle sees the environment it was started with, as the same code does on Node: an unset variable stays unset and a `NODE_ENV=development` given to the server reaches the agent's shell unchanged.

A constant would hide the user's own value from every library in the bundle. A rewrite of npm's `omit` default, like the other rewrites in this file, fixes one library and leaves the other reads seeing `production` in an environment that says otherwise. Deleting the variable after the install cannot tell npm's value from the user's and would remove one the user set. The define has one cost: Immer's development checks in `@opencode/core` run whenever `NODE_ENV` is not `production`, as they do on unbundled Node. They throw only on a misuse of Immer's API.
