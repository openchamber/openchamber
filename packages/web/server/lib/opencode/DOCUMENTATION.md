# OpenCode Module Documentation

## Purpose
This module provides OpenCode server integration utilities for the web server runtime, including configuration management and provider authentication.

Diagnostic logging for the timeline export (`proxy.js` error lines, the lifecycle journal, the local diagnostics route in `../server-frame/core-routes.js`) is described in `../diagnostics/DOCUMENTATION.md`.

## Ownership

This module owns the web server's OpenCode connection, managed process, and configuration adapters. Feature runtimes own the services composed here; UI sessions and passkeys belong to `../ui-auth`, and folder trust belongs to `../opencode-trust`. Shared configuration adapters also serve the VS Code extension host.

OpenChamber's own server features live beside it: settings persistence in `../settings`, the server frame (CLI, bootstrap, core routes, startup, shutdown, route composition) in `../server-frame`, themes, icons, logos and the PWA manifest in `../appearance`, OpenChamber's update routes in `../self-update`, snippets in `../snippets` and npm registry reads in `../npm`. A file here does not import from `../settings`, `../appearance`, `../server-frame`, `../self-update` or `../snippets`; the `openchamber/no-app-imports-in-opencode` lint rule enforces it and lists each deliberate exception with its reason.

## Invariants

- Credential sources resolve URL and authentication headers on each call because a managed restart can change both. Browser-login renewal creates the active replacement before deleting the old row, so host requests retain a login throughout; a row changed during token exchange wins over the exchanged tokens. Refresh tokens remain with OpenCode and the issuer exchange.
- Authorization-header redaction runs before generic key/value redaction. An unquoted authorization value contains a scheme and a credential separated by whitespace, so redacting only its first word exposes the credential.
- Disabled agents and providers remain discoverable from their configuration files because OpenCode omits them from its live catalogs and Settings must offer a way to enable them again.
- Partial agent updates preserve the caller's entity and translate cleared legacy fields to their native locations. A PATCH with `removeIfEmpty: true` that clears the last field of an agent override removes its markdown file or JSON entry so a runtime-provided agent returns, but only when `overrideRevision` matches the override on disk: a flag alone could delete a file that replaced it or a higher-priority one added after the form read. A mismatch writes nothing. `agent-override.ts` holds this rule for the web server and VS Code.
- A Markdown agent is looked up by the ID OpenCode gives it: the frontmatter `name`, else its path inside the agent folder (`agent-files.ts`). Folders are tried in order of precedence, and within one the last path wins, as in OpenCode, whether the ID comes from the filename or from `name`. A filename match alone would show an alias of `explore` as built-in and edit or delete a file that defines another agent. Saving keeps the declared `name`.
- `builtInMode` comes from a table of OpenCode's own agents because its API only reports the effective mode. It is omitted when a second definition of the agent exists, since clearing one override then falls back to the other. A file-backed system prompt retains its reference while the referenced file receives the edit.
- Agent and command names are relative paths inside their owned directories. Express decodes encoded separators, so validation accepts nested names while refusing absolute paths and traversal. The disabled-agent catalog has a separate route so an agent named `disabled` remains addressable.
- MCP conversion preserves handwritten protocol and startup-timeout fields even though the editor has no controls for them. Agent markdown bodies override frontmatter `system`, matching OpenCode's reader.
- The minimum OpenCode version agrees with `engines.opencode` in the web package manifest. A future major remains unsupported until its contract is checked.
- A managed OpenCode, in the web server and the VS Code extension alike, starts with `OPENCODE_CLIENT=openchamber` (`managed-opencode-env.ts`), so its model requests carry `x-opencode-client: openchamber` and the `openchamber` user-agent suffix, and OpenCode can tell OpenChamber's traffic apart. An external OpenCode keeps its own name.
- A managed OpenCode started with `HTTP_PROXY` or `HTTPS_PROXY` in its environment (either case, from the process, the login shell or Settings) goes through that proxy, and its calls back to OpenChamber stay direct (`managed-proxy-env.ts`). The child gets one value per proxy variable in both spellings, uppercase winning, because Node reads the lowercase one first and an inherited `https_proxy` would otherwise beat a Settings `HTTPS_PROXY`; an empty variable does not hide the other spelling. `NO_PROXY` gains `localhost`, `127.0.0.1` and `::1`, loses `[::1]` even when inherited, keeps every other user entry, and `*` stays bypass-all. MCP servers and other subprocesses inherit this value, and Python's httpx fails at startup on a bracketed entry. `fetch` in Node 24 and 25 (Undici 7) reads a bare `::1` as host `:` with port 1 and matches IPv6 loopback only in brackets, so each Node process gets that form in its own proxy configuration instead: OpenChamber's server through `http.setGlobalProxyFromEnv` (`outbound-proxy.ts`), `bundled-server` through its dispatcher (`opencode-server/http1-fetch.mjs`), and `node-launcher` and `node-shebang` through an `--import` preload in their arguments. The preload is an argument because `NODE_OPTIONS` would reach every Node subprocess, and a `data:` URL because an external Node cannot read a file inside the desktop's asar. A native OpenCode binary reads these variables itself; Node's `fetch` ignores them unless `NODE_USE_ENV_PROXY=1`, honored from Node 22.21 and 24.5, so every Node launcher (`bundled-server`, `node-launcher`, `node-shebang`) gets the flag. The desktop app ships Electron 45 with Node 24.22, so the desktop's bundled OpenCode always uses the proxy. The web CLI on an older Node (we accept 22.16) starts bundled OpenCode anyway, logs that it cannot use the proxy and reports `openCodeProxy: { state: 'unsupported-node' }` on `/health`, local and remote callers alike; the UI warns once per server (`packages/ui/src/lib/openCodeProxyNotice.ts`), because a quiet direct fallback looks like random model failures. The npm launchers start a native binary, so they get the flag but no warning. Adoption of a surviving worker compares the proxy variables of the final spawn environment, so a worker started without the proxy is replaced, and an adopted one publishes its proxy state. The VS Code extension's managed OpenCode gets the same variables (`withManagedOpenCodeProxy`). External and shared OpenCode servers keep their own environment, and `/health` reports no proxy state for them.
- On Linux every launch by the app server checks whether an inotify instance is free (`launch-notices.ts`). Without one, `/health` reports `openCodeWatchShortage` (`missing: 'instances'` with the current `limit`, or `missing: 'files'` when the process is out of file handles) to local and remote callers, and the UI shows once per server which command raises the limit (`packages/ui/src/lib/openCodeProxyNotice.ts`). A file handle shortage is only logged. The user's own OpenCode then starts with its watcher off; the bundled one guards itself (`packages/web/opencode-server/DOCUMENTATION.md`). An external OpenCode is not checked, and neither is one adopted after a crash of the app server: replacing it would end its running work.
- An external connection requires explicit host, port, or skip-start configuration. Skip-start mode requires an explicit external target; a missing target disables startup and restart with a configuration error. Automatic attachment to a default port can take over a user's independent OpenCode instance and couple unrelated lifecycles.
- Revert's filesystem check runs only against a ready managed worker on the local
  filesystem or a locally discovered shared service. An external endpoint can
  forward to another machine even when its address is on loopback.
- A pending restart with a stopped-process task runs that task in its own restart, even if another restart is already in flight. Task failure is reported after the managed server starts again so a failed upgrade does not leave it stopped.
- Registry ownership is scoped to the runtime's own directory. Linux web and desktop and macOS Electron record a process birth identity for the worker and its current owner. Only the matching worker can be signaled, and startup can do so only after its recorded owner exits or that owner's PID is reused. An unreadable live identity stays untouched.
- Instance-directory cleanup assumes a shared PID namespace. All web and desktop scopes may protect a live worker's assets from deletion. They can only adopt or reap workers in their own scope.
- Message shells keep subagent results whole because older OpenCode versions put the child-session reference there. File-edit results also stay whole because their useful diff is already in metadata and shelling their short text saves no meaningful bytes. Shelled OpenChamber envelopes retain the outcome as well as the action so failed calls cannot read as successful actions.
- Pending permissions and forms are seeded from the upstream stream because reading a directory's pending list can initialize that location. Replies without a request ID clear that kind's unverifiable pending request; turn end clears permissions and waiting pages, and restarting the host OpenCode clears only its own pending requests.
- Running-image checks stop counting jobs older than OpenCode's image timeout plus a minute. An interrupted generation can remain listed after an OpenCode restart and otherwise hold a goal indefinitely.
- Skill-list fetch failure remains distinct from an authoritative empty list. Partial local discovery reports its incompleteness, and process-level discovery flags travel with the list because browsers cannot infer which external roots OpenCode enables. The flags are read from the environment the managed OpenCode was started with (`getManagedOpenCodeProcessEnv()`), which includes variables from Settings and `opencode service set env` that OpenChamber's own process never has; with an external OpenCode, whose environment is unknown, the list carries no flags and the UI hides nothing, because OpenChamber's own environment can differ from that server's and a hidden skill the agent does load is the worse mistake. Flag values follow OpenCode's parser: `1` or `true` in any case, nothing else. The VS Code bridge reports them the same way from its managed OpenCode's launch environment. Built-in skill IDs remain separate from display names because policy statements use IDs.
- OpenCode 2.6 always loads MCP skills. Settings and search show the `mcp_skills` switch only for servers from 2.4.2 through 2.5.x. A skill an MCP server serves arrives with a `skill://` path and an empty body. The list keeps it on the `<built-in>` path, which is what makes every editing, renaming and file surface treat it as read-only; the UI tells it from OpenCode's own built-ins by the `:` in its name (`mcpSkillServer` in `skillLocations.ts`), since built-in skills carry no server. The detail route reads the body of any `<built-in>` skill listed without one through `experimental.skill.file` (`skill-body.ts`), so listing never asks an MCP server for files; a failed read leaves the body empty and the page still opens. The VS Code bridge does the same.
- The "Skills from MCP servers" box (Skills sidebar) and the "Apps from MCP servers" box (MCP page) write `experimental.mcp_skills` and `experimental.mcp_apps` to the user's global `opencode.json` (`PUT /api/config/skill-mcp` and `/api/config/mcp-apps`, `api:config/skill-mcp` and `api:config/mcp-apps` in VS Code), so they work the same for a managed and an external OpenCode. OpenCode reads both flags once, when it builds a location's MCP layer, so the write is followed by `applyExperimentalFlag` (`experimental-flag-apply.ts`): for every running location it waits until OpenCode's own config shows the new value, then evicts the location so the next request rebuilds it. Evicting before that confirmation lost the race whenever the open UI's next request rebuilt the location before OpenCode's file watcher reread the config, and that build kept the old flag. Eviction runs the location's shutdown, which rejects pending permission requests, cancels forms and ends OpenCode terminals, so a location with a running session, a pending request or form, or a terminal is left alone and checked again every 15 seconds for up to an hour; a newer toggle of the same flag cancels the older wait. A project `opencode.json` that sets any `experimental` key hides the global one for that project, because OpenCode takes `experimental` from one document only.
- Skill installation provenance refines the Installed badge and protects installed bodies from sync. The web install records provenance before releasing the mutation queue and rolls back an installation whose record cannot be written. Roots discovered in both user and project scope share disk reads while retaining discovery order and project precedence.
- The skill list carries no skill bodies, source probes or supporting files, because every `$` in the composer reads it: bodies made it megabytes, and bundled environments can contain thousands of files. A slow or failed OpenCode never empties it of what only OpenCode lists (`skill-list-read.ts`). Skill mutation serialization and exclusive creation protect the check-then-write interval against concurrent requests and processes.
- Installer options come only from host-owned callers. Commands, destinations, versions, URLs, and environments are never request-controlled, and installer output is discarded because it can contain registry or environment secrets. Windows extraction uses the system `tar.exe` because Git Bash tar interprets a drive-letter path as a remote host.

## Decisions

### Why the external plugin keeps unchanged files on restart

OpenCode uses the modification times of `package.json` and `index.js` to
detect local plugin changes. Rewriting either file can reload the plugin
and every plugin after it. The running plugin watches `runtime-bridge.json`
for the new connection, so only changed or missing plugin files need a write.
The managed plugins follow the same rule on a refresh, for example after an
extension update: `plugin-files.ts` writes only the files whose content changed.
When the package or a saved secret of an extension with an active plugin changed,
the last managed plugin's `index.js` is touched as well. A replaced secret leaves
the same marker in the config, so nothing else would tell OpenCode. An update from Git puts a new folder at the
same path, OpenCode watches each plugin file once and does not see later updates
there, and it checks every plugin again only after an event on a file it still
watches. Writing or touching `opencode.managed.json` without a change does not.
A secret that could not be read when its plugin was set up, for example from a
locked keychain, is therefore not read again by an unrelated refresh.

### Why the external plugin's bridge file is written before the skills are collected

After a restart the bridge file names the previous OpenChamber, and the
external plugin registers nothing until the file names a running one. So the
first sync runs when the HTTP listener binds, before a startup tunnel, and
another runs whenever the lifecycle changes between a managed and an external
OpenCode, which covers the shared service. A sync before the listener has no
callback port to publish. Each sync writes the address, token and tool flags
first, and the bridge counts as active from that write, because the plugin
registers its tools from it. The collected skills and commands follow in a
second write; if it fails, the first stays valid. Until then the file carries
what this runtime last wrote, kept in memory: skills read back from the file
could belong to an earlier process with the same pid.

The plugin logs why it is dormant, at setup and when it loses a live
connection (`external-plugin-connection.ts`), since missing tools otherwise
leave no trace. In a managed OpenCode it is dormant on purpose and logs
nothing.

### Plugin imports keep local config fields

`importSyncPluginEntry` compares the ref and writes only the global plugin
array through the OpenCode config writer. `importResources` applies a protected
read-modify-write to the switch store, so a sync change to portable resources
leaves local path denials in place.

### Why the retired opencode-claude plugin is removed, and Bun is not shimmed

`@openchamber/opencode-claude` served Claude as the `claude-code` provider until OpenCode 2.2.3 shipped the same provider as `claude-agent`. It calls `Bun.serve` when it loads, so the desktop's bundled OpenCode, which runs on Node, fails every Claude turn with "Bun is not defined" while it is listed. Before each managed start, `retired-plugins.ts` removes it from the global config files. Once OpenCode answers, it connects Claude Agent through the Claude Code login, unless Claude Agent already has a connection, and the UI shows a toast that says which of the two happened (`opencode-claude-retired`, `opencode-claude-retired-unconnected`).

Saved `claude-code/...` selections are not carried over. The plugin stored concrete model IDs that Claude Agent mostly lists under aliases, and mapping them would change model resolution for every user, so the toast asks the user to pick Claude models again. A folder config is left as written, because it may be someone else's repository; a policy deny there loses to an earlier allow and would add a parse of `OPENCODE_CONFIG_CONTENT` to every launch, so none is added. An external OpenCode runs on Bun, where the plugin still works, so it is left alone. A partial `globalThis.Bun` would make other Bun-only plugins fail later and less clearly, so it stays out.

### Why config and wire fields stay unchecked until use

Markdown frontmatter can be any YAML value. `MarkdownDocument.frontmatter`
therefore stays `unknown`; the skill reader checks each name and description,
and the agent reader uses the canonical entity conversion. Agent updates keep
unvalidated fields until that same conversion runs.

MCP assignment files validate only their JSON object container. Their entries,
OAuth response fields and thrown error metadata remain unchecked until the
existing comparisons, record checks, numeric checks or URL conversion use them.
The field-access helpers accept primitives and inherited members and preserve
the TypeError of a direct nullish property read. A metadata-derived server name
is not declared a string merely because its source is MCP.

Config, environment and prompt-reference checks stay at their external
boundaries. A dictionary lookup can resolve an inherited member, so array,
plain-object and string checks must remain even where a declaration suggests
that only the expected value can occur. Worktree config object checks continue
to admit arrays, matching their existing property-reading behavior.

Compaction writes the background flag under both `compaction.background` and
`experimental.background_compaction`. OpenCode before 2.3.1 reads the latter;
newer versions read the former.

### Why hidden-session filtering keeps the schema's loose payload

Hidden metadata proves neither a session ID's type nor the rest of a session
record. Learned IDs retain their original values, and filtered pages expose
the values their Zod schemas actually checked. Filtering must not validate,
rewrite or discard unrelated payload fields.

### Why credential reads and writes have different token contracts

`projectCredentialValue` treats every non-key credential as OAuth for the
legacy view. OpenCode also lists external credentials, so token fields in
that projection can be `undefined`. Stored login reads select OAuth rows
before projection. The create route inserts the value from its request and
returns the inserted row by ID, so creating an OAuth row returns OAuth
tokens. The SDK's general create return type does not express that
relationship with the input.

Expanded Work Status reads the global inventory before that projection so inactive
credential IDs and labels are available. The quota module owns the public DTO.

### Why process records are per child and not one shared file

Hosts share the registry implementation. Web and desktop keep records under their OpenChamber data directory; desktop adds an installation and profile key. VS Code supplies its own scope. One file per spawned PID avoids a shared read-modify-write race. Each record carries its scope so a copied data directory cannot claim the original server.

### Why startup claims a surviving worker before spawning

A detached worker can keep running turns when OpenChamber is killed. Linux web and desktop and macOS Electron reuse it when the OpenChamber version, launch files, OpenCode version, working directory, generated config and plugins, launch-time config and Settings environment, and callback address still match. AppImage uses the archive's identity across remounts. Unchanged launch wrappers can add their own environment, such as Nix disabling auto-updates. The normal OpenCode config files keep their existing live-watch behavior. The authenticated health request uses the running worker's environment and its verified IPv4 or IPv6 loopback listener. Neither the OpenCode password nor the callback token goes in the registry. The new owner keeps writing the worker's watched config in its original instance directory and uses the original callback token on the same listener. Each recoverable launch has a unique directory so a reused owner PID cannot overwrite those files during verification.

Linux reads `/proc` and locks the registry with an abstract Unix socket. A `/proc` state of `Z` or `X` counts as exited: `X` shows for a moment while the parent reaps the process, and reading it as alive made a stopped worker look like it survived the stop. macOS Electron ships a same-user probe. `libproc` gives microsecond birth times, the executable, working directory and TCP listener ownership. `KERN_PROCARGS2` returns the argument count, saved executable path, padding, arguments and NUL-delimited environment values that can contain spaces, newlines and `=`. `ps` flattens those boundaries and rounds birth times to seconds. The probe reads into private pipes; its errors never surface captured output. If macOS withholds the environment, startup leaves the worker running. A shebang launcher can `exec` a different binary, so its launch-file fingerprint, process birth and authenticated listener still have to match. The registry lock is an advisory `flock` held by a helper until the parent's stdin pipe closes. Both locks release on a crash, so the next owner can atomically claim the worker before publishing readiness.

Startup stops verified incompatible workers. An inconclusive probe leaves the process running for the next bootstrap retry. A different OpenChamber listener sharing an unscoped registry leaves the worker available to the listener that can serve its callbacks. An installation-scoped desktop registry identifies the same installation and profile even if its callback address moved, so startup replaces its verified orphan. Records without a birth identity cannot authorize killing a live PID. A legacy record on the configured fixed port is reported as a conflict so the operator can stop the old server or choose another port.

Restart waits for initial recovery and resolves a pending orphan before spawning. It keeps the old handle and credentials when it cannot confirm a stop. A switch to the shared service publishes its credentials together with its address after the managed worker stops. Once that worker is gone, a registry cleanup failure can wait for the next startup. If Electron cannot finish shutdown on a recovery-enabled runtime, the registry remains available for recovery and the detached fallback does not signal a bare PID or port.

External and shared-service connections keep their existing selection rules. Hosted mobile and Capacitor reconnect through their chosen backend. Windows managed web and desktop workers use a stdin lease, so losing the parent normally ends them. Standalone macOS Web and VS Code use an inherited stdin pipe to a per-launch supervisor when system Ruby and Fiddle are available. The supervisor holds its worker unreaped until its last group signal, including on observation errors when the child relationship is still known. Without the supervisor, OpenCode starts directly and the host can stop only its live child. OpenCode shell commands can start detached groups. The supervisor cannot claim those groups, and the registry retains the record without counting the stop as a complete reap, even after the supervisor exits.

### Why the cleanup without recovery still needs proof of the process's start

A recorded PID can belong to another process at startup, including the user's own `opencode`. Linux records the `/proc` boot ID and start ticks at spawn, and the packaged macOS recovery path uses its native process probe. Windows records the boot ID and kernel process sequence for both the live child and its owner. It checks the stored identity on the same Windows process handle it uses to terminate and wait for exit. It does not infer ownership of descendants from PID ancestry or accept a creation time, image name or command line as identity. If the kernel cannot supply an identity, the record cannot authorize a stop. The macOS fallback without the native probe cannot use `ps -o lstart=` because it has one-second resolution.

Those fallbacks leave live records and their processes alone, including when a recorded worker may be holding the configured port. They report the unverifiable process and recorded port rather than trying to reclaim it. The sweep does not launch PowerShell or attempt descendant cleanup based on a reused PID. Older timestamp records and sidecars cannot authorize a stop.

The Web startup sweeps share one ten-second budget after the HTTP listener and its setup are ready. The macOS lease record can delay startup while its supervisor exits, but does not authorize a signal. Cancellation or expiry leaves unprocessed records and any stop that could not be confirmed for a later sweep. Native recovery that times out defers managed startup. A claim rename already submitted to the filesystem can finish late; it is rolled back under the registry lock before a retry can claim or replace that worker. The lease supervisor uses macOS system Ruby inline so Web and the VS Code bundle can share it without a build-time native helper.

Non-native recovery stores each launch as `<pid>-<launch UUID>.json` and still scans older PID-only and PID-plus-timestamp records. Shutdown removes the file registered for that launch, even if another launch reuses the same PID and wall time. Native adoption retains its PID-keyed record so it can replace or restore ownership under the registry lock.

### Why a cold start on a fixed port sweeps before it probes the port

With a fixed OpenCode port, bootstrap first reuses a tracked child that is still healthy. Otherwise recovery or the sweep runs, then an OpenCode that answers on that port is used as an external server, and only then does it spawn one. So a leftover the sweep can prove is ours is stopped before the port is probed, while one it cannot prove, or whose check timed out within the hour, keeps the port and is used as an external server.

### Why conversion inputs keep unchecked fields

Unwrapping an OpenCode response checks only its object container and envelope
keys. Its result stays unchecked until a consumer's existing guard or schema
reads it. Active-session dictionaries likewise establish only the container;
lineage, shell and job records use their existing schemas. A shell's metadata
still needs its session-ID string check after parsing the metadata dictionary.

Registry files establish an integer PID only. Owner and port fields remain
unchecked until their integer tests, and arrays or inherited properties are not
newly excluded. Error-property guards preserve property access on non-nullish
values, including primitives. Managed config settings keep unchecked tool and
failover selections until their existing boolean, string and array checks.

### Why dependency options have a local declaration

Node's `execFile` accepts an options object containing `stdio`, although its
published declarations omit that property and it does not forward the option
to the spawned process. `dependency-options.d.ts` admits that existing argument
without changing its runtime effect. The registry imports it only as a type so
the VS Code compiler also sees the declaration when following source imports.

The SDK's host-version parser also accepts an omitted version at runtime through
its string conversion, returning null. Its local overload preserves the
authoring skill's existing `latest` fallback when no app version is supplied.
The same declaration admits an undefined `replaceAll` replacement, which the
standard string operation accepts through string conversion. The authoring
template's parser-dependent branch cannot express that relationship to the
compiler; neither its branch nor its fallback changes.

### Why registry operations are asynchronous and not synchronous

The server can run inside Electron's main event loop, which also serves UI assets and event traffic. Reaping several records can require slow Windows process commands, so asynchronous filesystem and process operations keep that loop responsive.

### Why PATH discovery keeps explicit configuration and not WSL auto-detection

A user-configured PATH retains its ordering and gains only missing fallback entries; a minimal system PATH prefers the login-shell toolchain. Windows auto-detection stays on Windows because WSL paths identify different server-visible directories and can create duplicate or missing project state.

### Why binary probes are bounded and not allowed to wait indefinitely

Login-shell rc files, PowerShell profiles, and PATH entries on unavailable network drives can block startup. Probe deadlines allow resolution to continue, and injectable candidate and executable checks let a missing-install result remain testable on hosts with system-wide installs.

### Why clearing a binary setting preserves a user's environment override

The empty-string setting clears only a previously applied settings selection. An `OPENCODE_BINARY` supplied by the user's environment remains explicit configuration and survives that clear.

### Why the Windows Desktop app is recognized by its files and not its install folder

OpenCode Desktop is an Electron app, and its executable cannot run as the OpenCode server, so every binary candidate is checked against it. On Windows the check is a `.exe` with `resources\app.asar` beside it. The install folder name says nothing reliable: the installer updates in place and keeps the folder name of the first install, so official installs live in `Programs\OpenCode` and also in older names such as `Programs\@opencode-aidesktop` (#7734). Current Desktop builds ship no `opencode-cli.exe`, so that file cannot be the marker. A CLI kept inside an older Desktop install, `resources\opencode-cli.exe`, still passes, because its own folder has no `resources\app.asar`. `../../../../vscode/src/opencodeCliDiscovery.ts` has the same check for the VS Code extension.

### Why Windows binary resolution prefers a baseline executable

Bypassing package-manager wrappers still needs to support CPUs without AVX2. Resolution prefers the baseline platform package and unwraps shims to native executables or explicit runtime/script pairs because raw cmd shims cannot run through `spawn` with `shell: false`.

### Why frontmatter parsing retries permissively and not only through strict YAML

OpenCode accepts unquoted colons inside scalar values, so the reader retries with those values expressed as block scalars. A BOM and a closing frontmatter delimiter at EOF also remain valid; rejecting them would turn existing frontmatter into body text and duplicate it on save.

### Why declared agent names are cached by file stamp and not directory listings

Finding an agent by the name it declares means reading every agent file, and the agent list asks for each agent in its own request, so without a cache one load of 100 agents parsed agent files 10,200 times. `agent-files.ts` keeps each file's declared `name` with its device, inode, size, change time and modification time, and parses the file again only when one of them differs. A file that fails to read is not cached, so a temporary error such as `EBUSY` does not hide its name. The change time moves on every write, so a tool that puts back the modification time is still seen; only a second same-size write to the same file within one clock tick looks unchanged. The cache holds at most 2,048 files and drops the oldest first. Directories are still read on every lookup, because several files often land in one directory within a clock tick (a checkout, a copy), and a listing cached between them would hide the later ones until the next change.

### Why config removal uses scanned separators and not parser removal edits

Removing a property or array element also removes one adjacent separator while preserving comments in surrounding gaps. The scanner distinguishes commas in comments, avoiding parser removals that leave a trailing comma or discard a neighbour's comment; the write boundary JSON-normalizes desired values so undefined fields behave like serialized removals.

### Why proxy pools resolve at request time and not during registration

Proxy registration precedes OpenCode bootstrap, so an external HTTPS target may still look like the default HTTP loopback target. A lazy agent getter shares one pool per resolved scheme; its agent class matches TLS, concurrency remains unbounded, and the free-socket cap stays at 256 because a cap of 32 churns connections under 64 concurrent requests. Idle pooled sockets expire before upstream keep-alive deadlines to avoid reusing a closed connection.

### Why proxy responses hold readiness and not immediately return 503

A bounded readiness hold lets the first request succeed when OpenCode finishes starting. Immediate 503s put clients into retry backoff and delay bootstrap; a genuinely unavailable server still receives a bounded failure.

### Why the bundled-server launch probes Float16Array and selection stays on the Node version

The bundled server's Code Mode sandbox builds its typed-array builtins from the host globals and reads `Float16Array.BYTES_PER_ELEMENT` unguarded, so on a Node without `Float16Array` (22 by default) the server starts but every execute script fails during sandbox setup. The launch probes the Node it will run and passes `--js-float16array` when only the flag provides the global. A Node with neither still runs the bundled server without the flag, and one warning names it: chat works there, only Code Mode does not. Refusing such a Node was rejected because it would require a separate CLI for ordinary chat, and the SSH check (`../ssh/remote-openchamber.ts`) accepts a host by the same version floor. Raising the floor to 24 would drop the Node 22 installs the flag makes whole.

### Why a prompt that never reached OpenCode carries its own header

The UI resends a prompt only when the failure proves OpenCode never received it (`packages/ui/src/lib/opencode/DOCUMENTATION.md`, *Transport and authoritative state*). Only the proxy can tell, so `prompt-delivery.ts` adds `x-openchamber-error: opencode-unreachable` to the 503 of a `POST /api/session/:id/prompt` in two cases: the readiness hold answered without forwarding it (`markHeldPrompt`), or the connection to OpenCode failed before it opened, `ECONNREFUSED`, `ENOTFOUND` or `EAI_AGAIN` (`markRefusedPrompt`). A reset socket, a timeout and every other route keep the plain 503 or 504: OpenCode may have admitted the request, and a resend could run a prompt another client cancelled meanwhile.

### Why streaming request framing survives header filtering

A stream without content length needs transfer encoding or OpenCode can read an empty prompt body. A parsed body replay instead sets content length and removes transfer encoding because OpenCode rejects requests carrying both.

### Why a short session page loses its next cursor

OpenCode puts a `next` cursor on every page that holds a record, also on the last one, so each list ended with a request for an empty page: one per project folder and worktree on every app start. It applies the limit in the query, so a page with fewer records than the requested limit is the end, and the proxy drops its `next`. The count is taken before hidden sessions are filtered out, and a request without a limit is left alone.

### Why session lists use an allowlist and not a field blocklist

OpenCode can add heavy session fields without a client change. An allowlist bounds repeatedly fetched list records, while dropping obsolete delivered-knowledge metadata avoids transferring signatures no consumer reads.

### Why a roots-only list is filtered here and not with `parentID=null`

A client that holds only root sessions sends `x-openchamber-roots-only: 1` (capability `api.session-roots-only.v1`). OpenCode's `parentID=null` filter keeps metadata-linked children (workflow agents and operator children, which carry their parent in `metadata.openchamber`), so the proxy drops every record with a parent by `sessionParentId` (`session-list-records.ts`), except archived ones: nothing later demands an archived child, so dropping it would remove a subsession archived on its own from the Archive. It filters the host page before the isolated-spaces merge: the session index does not cover spaces, so a space's list stays complete and its children stay visible.

### Why proxy records retain unchecked fields

The session allowlist copies fields without validating their values, so
`SanitizedSessionListItem` keeps them unchecked. Object guards include arrays
where the existing archive and metadata readers did; only the checks that
already rejected arrays exclude them. Archive lookups retain the own-property
check and numeric check. Stored metadata lookups retain the object and array
checks because names such as `constructor` can resolve to inherited members.

Thrown values retain unchecked message, code and cause fields until use.
`diagnosticErrorMessage` accepts these values through its existing length checks
and regular-expression coercion. `withUnreadBaseline` accepts unchecked records
because its time schema decides whether to return the original value. Their
public overloads expose those existing inputs without adding proxy-side filters.
Trust body readers likewise expose an unchecked HTTP body until the move schema
validates it.

### Why proxy dependency declarations are local

`http-proxy-middleware` imports `http-proxy` declarations that are absent from
the installed dependency tree. `proxy-middleware.d.ts` describes the options
and HTTP event callbacks used here, including the socket alternative on errors.
It adds no runtime implementation. `../../proxy-headers.js` resolves to its
typed implementation so collected headers expose every forwarded name, rather
than only the authorization property inferred from JavaScript.

### Why plugin switch reads keep thrown values unchecked

The switch store returns the original thrown value on a failed read. Only
`ENOENT` means there is no switch file. A corrupt file or other read error keeps
the last saved denials, and the warning uses the original value when it has no
message. A plugin's relative path is resolved against the config that declares
it; the last matching statement in the earliest matching config decides whether
the denial can take effect.

### Why session-directory writes resolve and reads keep their spelling

OpenCode stores whatever directory string a request carries, and its session
listing answers only the spelling it holds. A home folder behind a symlink (the
common case when it lives on another mount) therefore produced a session that
was stored under the alias spelling and never listed again, and a later move
made it worse. So the places where this server hands OpenCode a new session
directory resolve it first: proxy create and move bodies (`POST /api/session`
and `POST /api/session/:id/move`, which web, desktop, both mobile shells and the
relay all reach through this server's proxy), control-tool creates and worktree
moves, and workflow agent starts. For the control tool the start folder inside a
worktree (`openchamber-sessions/worktree-start-directory.ts`) comes back
resolved, after Git and setup used the checkout spelling, so a create uses that
one path for the session, its first prompt, the `session-created` event and the
result, and a worktree move reports the path it handed OpenCode; a create
outside a worktree already gets a resolved folder from the directory check.
Each takes the canonicalizer from
`createSessionDirectoryCanonicalizer`, which resolves the exact string it was
given (no trimming, so `project` and `project ` stay two folders) and passes a
relative path, or one whose `realpath` fails, through unchanged.

A symlink on this machine means nothing to an OpenCode that runs elsewhere. The
canonicalizer exists only while OpenCode shares this filesystem, the same test
`openCodePluginDelivery` uses: a managed child, or an external one at a
loopback address. With a remote `OPENCODE_HOST` every write path sends the
directory exactly as the client spelled it, and the proxy does not parse the
create body at all.

The proxy parses a create body itself (nothing parses `/api/session` before
it). A body it rejects as invalid JSON or over 64 KB is already consumed, so it
answers 400 or 413 itself instead of forwarding an empty request; a body with a
non-JSON content type is not read and goes to OpenCode as it arrived. A body it
did read is always written again, an empty `{}` included, as plain JSON with a
matching `Content-Length` and no `Content-Encoding`, since the parser inflated it.

What stays outside this rule:

- Reads keep their spelling. The `directory=` read rewrite in the proxy
  (`createDirectoryQueryCanonicalizer`) stays as it was, and nothing else
  rewrites a directory on the way out: asking OpenCode for a spelling it holds
  no sessions for is the same failure from the other side.
- A directory under the configured chats root keeps the client's spelling on
  create, because a chats session's identity derives from that configured
  root. `scheduled-tasks/chats-scope.ts` accepts both spellings of its root,
  resolving the real one once in the background (through the nearest existing
  ancestor, so a fresh install works before the folder exists) and again after
  startup creates the folder; `contains` itself never touches the filesystem.
- Scheduled runs (`scheduled-tasks/runtime.ts`) create their session in the
  task's project folder or its isolated worktree as stored, without this
  canonicalizer; they are not control-tool creates.
- The VS Code extension sends create and move straight to OpenCode through its
  own bridge (`packages/vscode/src/bridge-proxy-runtime.ts`), not through this
  proxy, so it is outside this rule.
- Sessions already stored under an alias spelling are not migrated in bulk; a
  later move through any of the paths above stores the real path. The one
  exception is the mapped drive repair below.

### Why sessions resolve with the JS `realpath` and not `fs.promises.realpath`

A session directory has to come out in the spelling project paths get, because
the sidebar, the project tree and search match the two as strings. Project
paths resolve with Node's JS `realpath` (`settings/canonical-paths.ts`), which
follows symlinks and junctions and keeps a mapped or `subst` drive letter. On
Windows `fs.promises.realpath` and `realpathSync.native` answer with the
drive's target instead: `R:\work` becomes `\\server\share\work`, which no
project matches, so a session stored that way vanishes from the sidebar.

Sessions 2.8.1 stored with the native one are moved back once OpenCode is ready
after each start (`relocateSessionsFromDriveTargets`, Windows and a local
OpenCode only): for each project whose native target differs from its own
spelling, sessions stored under that target move under the project path; with
nested targets the deepest one decides. A session already inside a registered
project stays, such as one in a project added by its network path, and a
running session waits for the next start. The repair cannot tell who stored a
session there, so one the OpenCode CLI created in the network path moves too:
it then shows up in OpenChamber, and the CLI sees it under the drive letter.

## Entrypoints and structure
- `packages/web/server/lib/opencode/index.js`: public entrypoint (currently baseline placeholder).
- `packages/web/server/lib/opencode/auth.js`: provider authentication file operations, including `getStoredCredential` and `renewStoredCredential` for per-account OAuth renewal (preserving label and active state, creating the replacement row before removing the old one, and dropping exchanged tokens when OpenCode already refreshed the row meanwhile).
- `packages/web/server/lib/opencode/login-exchange.js`: OAuth refresh-token exchange (`createLoginExchange`, `exchangeRequestOf`, `exchangedLoginOf`) and `renewProviderAccount`, shared by Settings (`POST /api/provider/accounts/:credentialId/renew`), the isolated-spaces login keeper, and the VS Code extension host. Concurrent renewals for the same credential ID coalesce so rotating refresh tokens are never exchanged twice in parallel.
- `packages/web/server/lib/opencode/project-start-command.js`: the project's start command (`commands.start`) that the web server and the VS Code extension host run in every worktree they create. OpenCode 2.x keeps it on its project record, so the reader asks the running OpenCode in the directory the worktree is requested from (the contributor trust prompt asks in the primary checkout, never inside the fork's checkout): `GET /api/location` names the project, whose ID 2.x derives from the origin remote and so differs from OpenChamber's root-commit worktree ID, and `GET /api/project` holds the record. A failed read runs no command and logs a warning; the worktree is still created. Wired once per runtime with `configureProjectStartCommandSource`, the way `auth.js` is.
- `packages/web/server/lib/opencode/auth-state-runtime.js`: managed OpenCode server auth password/header runtime.
- `packages/web/server/lib/opencode/routes.js`: OpenCode/provider settings and auth-related route registration.
- `packages/web/server/lib/opencode/v1-migration-topup.ts`: imports V1 sessions changed by 1.x after the last completed import, by running the managed OpenCode's own import on a copy of the database that holds only those sessions (`v1-migration-import.ts`); runs only before a managed spawn. See "v1-migration-topup.ts and v1-migration-import.ts" below.
- `packages/web/server/lib/opencode/lifecycle.js`: OpenCode process lifecycle runtime (startup, restart, readiness, health monitoring). It records each lifecycle transition (launch, ready, exit, restart, health failure and recovery, external connect) as a fixed action in the process-local diagnostic journal (`../diagnostics/server-journal.js`), which the diagnostic timeline exports; the journal never holds stderr, paths or error text. A configured external server that misses the startup readiness window is re-probed every five seconds until it answers, because the health monitor only speaks for a process OpenChamber started. The interval stays fixed rather than backing off, so a very late start is still found within seconds. One probe runs at a time, its timeout covers the response body, and an answer that arrives after shutdown began or the endpoint changed is dropped. After readiness it warms the last-used directory only (first entry of the `getWarmupDirectories` dep, best-effort) because OpenCode initializes each directory lazily on first request and that cost would otherwise be paid by the user's first interactive session open. It warms no other projects: on OpenCode 2 the first directory-scoped read boots that location's whole MCP fleet. The warmed directory is also `getDefaultOpenCodeDirectory()`, the scope for server-side reads that have no directory of their own (integrations in `auth.js`, the small model's model and provider lists, the agent check after a restart): v2 answers a location read without one for its own working directory, the user's home for a managed OpenCode, and would start an MCP fleet there. While no warmed directory is usable (no project open), the getter answers the `noProjectDirectory` dep instead, the managed chats root, which the UI also works in then. Once the UI saves the directory it moved to (`lastDirectory`, reported by the settings runtime's `onLastDirectoryChanged`), `noteCurrentDirectory` makes that directory the default: the UI runs it anyway, and the one used last at startup may be a chat the user left, whose location the UI stops; a read there, such as the quota's integration list every 3 minutes, started it again. The getter is asynchronous and revalidates that directory on every read through `../directory-reachability`, so a folder on an offline share counts as unusable without blocking: once it is no longer a readable directory (deleted, moved, replaced by a file, or stripped of read/execute permission) it is never sent, and the lifecycle advances to another directory the warm pass validated or re-reads `getWarmupDirectories` (coalesced, with a short cooldown) so a currently-valid `lastDirectory` replaces the stale one. A stale cached path would otherwise make every directory-scoped read answer `500 FileSystem.realPath ... ENOENT` — the failure that took the quota credential read down with it.
- `packages/web/server/lib/opencode/server-capabilities.ts`: derives OpenChamber-only capabilities and `pendingCapabilities` from the active lifecycle snapshot. While OpenCode is not running, conversation-only rewind is pending. A running process launched as `wrapperType: "bundled-server"` has it; every other upstream is asked through `conversation-rewind-probe.ts`. Configured candidates and binary resolution do not grant it.
- `packages/web/server/lib/opencode/conversation-rewind-probe.ts`: reads whether an upstream lists the conversation-only rewind route in `/openapi.json`, for the web server and the VS Code extension host. Only GET requests leave it. The answer is kept per address, OpenCode version and pid from `/api/info`, so another server at the same address is asked again. A caller waits at most a second: the document is about 600 KB, and `/api/version` also gates the first message load. A slow or failing upstream is pending; one that answers without a readable route list is unsupported, so standard rewind still works there.
- The managed OpenCode's environment also carries the user's variables from Settings and from `opencode service set env` (`getUserEnvironment`, see `../environment`), over the inherited environment and under everything OpenChamber sets for OpenCode itself; enterprise mode passes none. `getManagedOpenCodeProcessEnv()` therefore includes them, so a provider key given this way is visible to the credential reader like any other variable OpenCode reports.
- `packages/web/server/lib/opencode/provider-env-aliases.js`: mirrors known provider credential env aliases into the managed OpenCode process environment (for example `GEMINI_API_KEY` → `GOOGLE_GENERATIVE_AI_API_KEY`) so OpenCode connection detection and the upstream AI SDK agree on the same key names. Canonical implementation shared by web lifecycle and the VS Code managed spawn path (through `managed-opencode-env.ts`).
- `packages/web/server/lib/opencode/env-runtime.js`: OpenCode CLI/binary resolution and shell environment runtime. The bundled OpenCode is a server script (`packages/web/opencode-server`, resolved from `OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR`, Electron's `resourcesPath/opencode-server`, or the built web package's `build/opencode-server`, source `bundled`); `resolveManagedOpenCodeLaunchSpec` runs it on Node on every platform (Electron's executable with `ELECTRON_RUN_AS_NODE` in desktop, host `node` in web/CLI), and the version check and the spawn add the spec's `env`. It is never exported as `OPENCODE_BINARY` or put on PATH (maintainer decision, 2026-11-17): a terminal or an agent's shell runs the user's own `opencode` or none.
- `packages/web/server/lib/opencode/bundled-opencode-server.ts`: finds the desktop's bundled OpenCode server script among the directories `env-runtime.js` names and builds its launch spec (see the `env-runtime.js` entry). The web package's `build/opencode-server` is skipped on musl Linux. The libc check runs on every launch-spec resolution, `/health` included, so it never calls `process.report.getReport()`: that report snapshots the whole process and took 50–110 s per call in a long-lived server on WSL2 (#7706). It reads the loader the running executable names in its ELF `PT_INTERP` segment (ELF header, program headers, then the segment at its recorded offset, so a relocated interpreter is still found; a static executable has none), then `/usr/bin/ldd` (its link target and first 8 KB), then `/etc/alpine-release`. A decided answer is cached for the process, since the libc never changes while it runs; when no probe decides, the call answers glibc and the next call probes again. `packages/web/opencode-server/assets.mjs` still uses the report once at the child's startup.
- `packages/web/server/lib/opencode/env-config.js`: OpenCode-related environment variable parsing and validation (host/port/hostname).
- `packages/web/server/lib/opencode/hmr-state-runtime.js`: HMR-persistent runtime state initialization, auth-state bootstrap, and HMR sync helpers.
- `packages/web/server/lib/opencode/network-runtime.js`: OpenCode URL construction, health-probe readiness checks, and API prefix runtime.
- `packages/web/server/lib/opencode/config-entity-routes.js`: route registration for agent/command/MCP config orchestration. OpenCode 2 watches these files, so a write is live as soon as it lands and the route answers plain success.
- `packages/web/server/lib/opencode/mcp-oauth.js`: MCP OAuth from a browser on another machine: the start interception, the generated redirects, and the public callback. See "Remote MCP OAuth" below.
- `packages/web/server/lib/opencode/websearch-config.js`: writes OpenCode's `websearch` choice (`PUT /api/config/websearch` in `routes.js`; body `{ selection: false | null | "random" | "<provider id>" }`, `null` removes the key, so OpenCode falls back to the answer given in its chat consent form, which it keeps in its own store) to `OPENCODE_CONFIG` when set, else the user config. `GET /api/config/websearch` returns `{ projectPath }`: the project config whose `websearch` overrides that write (see the load order below), so Settings disables the choice and names the file instead of letting it snap back; `findWebSearchProjectOverride` in `config-v2.js` holds the rule. The pure transform is `writeWebSearchSelection` in `config-v2.js`, shared with the VS Code bridge (`api:config/websearch`). The same file writes OpenCode's compaction settings (`PUT /api/config/compaction`; body `{ auto?, buffer?, keepTokens?, background? }`, token counts (for `buffer` also a share of the window such as `"20%"`, the form Settings writes, which needs OpenCode 2.2.4) or `null` to remove the key and booleans written as they are, so `false` also overrides a `true` in a lower config layer; they set `compaction.auto`, `compaction.buffer`, `compaction.keep.tokens`, and `background` both `compaction.background` and `experimental.background_compaction`) to the same target; background compaction moved from that experimental flag (off by default) to `compaction.background` (on by default) in OpenCode 2.3.1, and each version ignores the other key, so the write covers every supported OpenCode and Settings reads the key the connected version reads (its version from `/api/opencode/compatibility`); `compactionUpdateSchema` and `writeCompactionSettings` in `config-v2.js` are shared with the bridge (`api:config/compaction`). Settings reads the global values back from OpenCode's config, not from the file. A project config can still set any of these for itself; Settings says so in one line and does not look for project overrides, since whoever wrote one knows it is there.

OpenCode 2 loads the user config, then `OPENCODE_CONFIG`, then project `opencode.json[c]` files from the filesystem root down, then `.opencode/opencode.json[c]` files the same way (`getFolderConfigPaths` in `config-files.js`); the last file that sets a key wins, so a project file beats `OPENCODE_CONFIG` too. `findWebSearchProjectOverride` follows that order.
- `packages/web/server/lib/opencode/config-mutation-response.js`: shared response builders for applied config mutations and external manual-restart guidance.
- `packages/web/server/lib/opencode/managed-process-stop.js`: how the lifecycle stops its managed OpenCode on Windows: closes the `serve --stdio` lease, waits a bounded grace period, then force-kills the tree (see the teardown paragraph below). Also owns `hasChildProcessExited` and `waitForChildProcessClose`.
- `packages/web/server/lib/opencode/opencode-resolution-runtime.js`: OpenCode binary resolution snapshot runtime for settings routes and diagnostics.
- `packages/web/server/lib/opencode/upgrade-capability.js`: authoritative upgrade ownership policy for the active OpenCode runtime. Bundled, external, and unresolved runtimes fail closed; only managed non-bundled runtimes delegate upgrades to OpenCode.
- `packages/web/server/lib/agent-tool/runtime.js`: managed OpenCode custom-tool materialization, environment injection, same-machine authentication (loopback, or the bound address for a concrete bind), and fixed CLI action dispatch.
- `packages/web/server/lib/opencode/managed-plugin-config.js`: the `OPENCODE_CONFIG_CONTENT` merge used only on the fallback path, when the user's own environment owns `OPENCODE_CONFIG`; it appends managed plugin directories, plugin-switch policies and permission rules.
- `packages/web/server/lib/opencode/managed-config-file.js`: the managed OpenCode config layer — materializes the enabled OpenChamber plugins (agent tools, the limit failover reporter from `../limit-failover/` while a fallback model or an account switch is set, the permission hook from `../permission-auto-accept/hook.ts`, always, and the session title prompt, always), writes the plugin-switch denials into `policies`, and publishes them in a file OpenCode watches. When the user's own environment sets `OPENCODE_CONFIG` there is no such file and the lists travel in `OPENCODE_CONFIG_CONTENT`, fixed until OpenCode restarts; a refresh still writes the plugin files whose content changed, because OpenCode watches a local plugin's own files and reloads it, so a tool switch applies without a restart there too.
- `packages/web/server/lib/opencode/plugin-switches.js`: OpenChamber's own record of the plugins switched off in its UI, stored under `<data-dir>/plugin-switches.json` and applied only to the managed OpenCode child.
- `packages/web/server/lib/opencode/session-title-plugin.ts`: the plugin that gives OpenCode's hidden `title` agent OpenChamber's title style and names a session started with attached context alone from that context. See "Session title prompt" below.
- `packages/web/server/lib/opencode/directory-canonicalization.ts`: the session-directory canonicalizer for the write paths (proxy create/move bodies, control-tool creates, worktree moves, workflow agent starts), active only while OpenCode shares this filesystem, and the proxy's `directory=` read rewrite. See "Why session-directory writes resolve and reads keep their spelling" above.
- `packages/web/server/lib/opencode/instance-dir.js`: this server's own folder under `<data-dir>/run/instances/<instance-id>/` for files its managed OpenCode reads, and removal of folders that have neither a live host nor a surviving worker.

### Managed plugins on OpenCode 2.x
A configured plugin must be a DIRECTORY holding a `package.json` that resolves an
entrypoint; a path to a `.js` file is skipped with "configured plugin path must
be a directory". The config key is `plugins` (an array of absolute directory
paths), not `plugin`.

The generated entrypoint has no imports. OpenCode loads it with a plain dynamic
`import()`, and resolution happens from the plugin's own directory, where nothing
is installed — `import { Plugin } from "@opencode/plugin"` fails there. None of
it is needed: a plugin only has to default-export `{ id, setup }`, and a tool's
`input` accepts plain JSON Schema.

Two v1 affordances are gone and the generated tools work around them: a tool
result has no `title` (it travels in `metadata`) and must not carry `output`
unless an output schema is declared; and a tool call no longer receives
`context.directory` or `context.abort`, so the callback sends `context.sessionID`
and OpenChamber resolves the directory itself.

The managed config file also carries `permissions` a managed tool needs
(`managedPermissionRules` in `../agent-tool/runtime.js`). OpenCode appends the
`permissions` of every config layer to each agent and reads a session's own
rules after the agent's, so a rule here adds to the user's rules and replaces
none, and a session can allow what this layer denies. A user rule after ours
(such as a project-wide allow-all) wins, which only puts the declaration back
in that user's sessions. On the fallback path the rules of every gated tool are
merged into `OPENCODE_CONFIG_CONTENT` (`appendManagedPermissions`), whether
the tool is on or not: that content is fixed until OpenCode restarts, while a
tool switch rewrites the plugin and can add the tool later.
- `packages/web/server/lib/opencode/model-discovery.ts`: bounded custom-provider `/models` discovery and optional models.dev enrichment. It accepts only http(s), does not follow redirects, filters transport headers, never returns credentials, and treats models.dev failure as unenriched success. Edit requests may name the provider so the host can fall back to a stored credential when the form leaves the key blank — the key from OpenCode's credential store or, failing that, the provider's stored config entry (`settings.apiKey`, else the first `env` variable name that is set in the server environment) — but only while the form's base URL still matches the saved one, so a changed URL never receives the stored credential; an explicitly entered replacement key wins. A model's declared `cost` travels with it in the shape a custom model stores (`input`, `output`, and an optional `cache` of `read` and `write`), read from `input`/`output` and from the `cacheRead`/`cache_read`/`cache.read` and `cacheWrite`/`cache_write`/`cache.write` spellings a gateway may choose.
- `packages/web/server/lib/opencode/skill-routes.ts`: route registration for skill config CRUD, supporting files, and skills catalog scan/install flows.
- `packages/web/server/lib/opencode/external-skill-switches.ts`: builds the skill-list response, with the switch that turns off `.claude` skills read from the managed OpenCode's launch environment, for the web route and the VS Code bridge alike.
- `packages/web/server/lib/opencode/proxy.js`: OpenCode API/SSE forwarding and readiness-gate route registration.
- `packages/web/server/lib/opencode/session-runtime.js`: session status/activity runtime for OpenCode SSE events.
- `packages/web/server/lib/opencode/watcher.js`: global SSE watcher runtime for push/session event fanout.
- `packages/web/server/lib/opencode/config-files.js`: OpenCode config directories, scopes, config file paths, layered reading, structured writing, and the ancestor and worktree-root helpers.
- `packages/web/server/lib/opencode/markdown-files.js`: markdown files with YAML frontmatter and `{file:...}` prompt references.
- `packages/web/server/lib/opencode/skill-files.js`: skill discovery and skill supporting files.
- `packages/web/server/lib/opencode/opencode-skill-read.ts`: reads the skills OpenCode lists and works out each one's scope, source and `modelSkillId`.
- `packages/web/server/lib/opencode/skill-list-read.ts`: OpenCode's skill list for the list route, bounded by a wait, with the rows only OpenCode lists remembered per directory.
- `packages/web/server/lib/opencode/atomic-write.js`: `writeFileAtomic(filePath, content)`, the one atomic file replace for files OpenCode watches (same-directory temp file, fsync, rename; mode of an existing file kept; a symlink, dangling or not, is followed to its file; a read-only file is refused like an in-place write; on Windows a rename refused with EPERM/EACCES/EBUSY falls back to a direct write). Used by `config-files.js`, `markdown-files.js` and the VS Code extension host's `opencodeConfig.ts`.
- `packages/web/server/lib/opencode/config-v2.ts`: the canonical OpenCode 2 shape layer — section-key resolution (v2 first, v1 fallback), permission map -> rule array translation, model `provider/model#variant` split/join, and the agent/command/MCP/provider/plugin entity conversions. Pure functions with no filesystem access; `packages/vscode/src/opencode-config-v2.ts` re-exports it so the web server and the extension host cannot write different files. See "Entity routes (v2 shapes)" below.
- `packages/web/server/lib/opencode/worktree-directory.js`: resolves OpenCode's `worktree.directory` into the absolute parent directory for new worktrees. Relative paths start at the canonical checkout, absolute paths are used as-is, and a leading `~` means home. Both the web server and VS Code's `gitService.ts` call `readWorktreeDirectorySetting` in `config-files.js`, which merges the global files, `OPENCODE_CONFIG`, and every discovered folder config in OpenCode order. Invalid JSONC or an unreadable file rejects the read; null means the setting is unset and keeps the data-dir default.
- `packages/web/server/lib/ui-auth/ui-auth.js`: UI session authentication runtime (outside OpenCode module).
- `packages/web/server/lib/ui-auth/ui-passkeys.js`: UI passkey storage and WebAuthn registration/authentication helpers (outside OpenCode module).

### Why unrecognized model modalities are kept

Model discovery (`model-discovery.ts`), provider config projection
(`config-v2.ts`) and the custom-provider validator (`providers.ts`) use
`model-modalities.ts` to map MIME types to the categories the form edits:
`text`, `image`, `audio`, `video`, and `pdf`. A MIME type maps by its top-level
type, with `application/pdf` mapping to `pdf`. Entries keep their first-seen
order without repeats.

An entry that names no category, such as `application/json`, stays as written,
the way OpenCode's own catalog keeps it, and an explicit empty list stays empty.
Modern capability blocks leave missing fields unset for OpenCode to resolve.
Dropping or defaulting either kind of reported list would
change the capabilities a provider declared on an unrelated edit, or show an
all-unknown list as Text and Image support. A save accepts such an entry only
when the stored model already lists it in that field, so the form round-trips
what it cannot edit and a request cannot add a new one. The form uses only
editable categories in newly discovered or inherited lists. The save merges
`tools`, `input`, and `output` individually, keeping stored values for any
omitted fields. An unrecognized entry is written back exactly as stored.

### Why a form save puts back the fields the projection drops

The custom-provider form edits a handful of fields, and the save used to write
the whole entry through `toProviderEntity`, which models only what the form
and the Providers page read. A hand-written Gemini proxy lost its
`capabilities.reasoning` (OpenCode builds the model's reasoning levels from it)
on a save that only changed the context window. Teaching the projection every
OpenCode field would follow each OpenCode release; the save instead copies back
the stored keys the projection does not read
(`provider-unprojected-fields.ts`). Its key lists name every key the
projection reads plus the v1 keys OpenCode itself drops, so a migrated v1
spelling never comes back; a field added to the projection goes into its list
too.

The form edits only `limit.context` and `limit.output`. Merge those fields
into the stored limits by model key so a sibling edit keeps `limit.input`
even when several keys share a `modelID`. A `null` context or output clears
that field. An omitted field keeps its stored value.

A model saved under a new key names its old one in `renamedFrom`, which is
never written to the file. The merge moves the stored entry to the new key
first, so everything the form does not show follows the rename. Matching by
`modelID` was rejected because several keys can share one. A new model that
takes a key another model just left starts empty. A `renamedFrom` the file no
longer has is ignored and the entry under the new key stays. The server cannot
tell a repeated rename from a new one once another model took the old key, so
the form stops sending `renamedFrom` after the config write succeeds.

The package follows the same rule with a limit: the server accepts one outside
its list only as the value already stored in the file being written, so the
list still decides what a request can introduce.

### Why a declared price is dropped instead of repaired

A gateway that bills its own models publishes the price on `/models` in USD per
million tokens, in the shape the custom-provider form writes. OpenCode needs
`input` and `output` in a `cost`, so discovery keeps a declared price only when
both are numbers of 0 or more and drops it otherwise — a string, a null, a
negative value, a tiered list or a single entry with a `tier` (discovery
imports base prices only) — while keeping the model, because a model the
form no longer lists is worse than one without a price. Cache prices are
optional there, so a missing `cacheRead`/`cache_read`/`cache.read` leaves that
field out instead of writing a zero, which would claim a free cache the gateway
never declared. A cache amount the gateway sends but gets wrong drops the whole
price, the same rule the form's parser applies: keeping the rest would bill
that cache traffic as free.

### Why worktree discovery has a separate config reader

Worktree placement must include ancestor configs above the repository and every checkout-local config. The Settings reader keeps its existing editable layers and write targets; broadening that reader would change unrelated configuration editing. The worktree reader shares `getFolderConfigPaths` with the other ancestor-aware readers and is used directly by both runtimes.

## Public exports (auth.js)
`auth.js` is read-only. OpenCode 2.x owns every credential and, since 2.0.20,
hands them back over `GET /api/credential`, secrets included. OpenChamber needs
the raw credential for provider quota lookups, voice keys and routing, so
`readOpenCodeCredentials()` asks the running OpenCode, through the connection
`server/index.js` wires with `configureOpenCodeCredentials()`. Concurrent
callers share one request; nothing is cached between calls. A failed read
throws, so an unreachable OpenCode never reads as "no keys".

Clients never get that list. `GET /api/credential` (any spelling OpenCode
routes the same way, matched by `isCredentialListRequest` in
`../enterprise-mode.js`) answers 403 `credential_list_refused` before the
generic proxy, in and out of enterprise mode: anyone signed in to the UI,
over a tunnel or a paired phone too, would otherwise read every key. Renaming,
switching and removing an account still reach OpenCode.

The managed config never carries an extension plugin secret value: it carries a
minimal marker that the bundled OpenCode resolves from protected storage into
memory while loading that plugin (`plugin-secret-vault.ts` and
`opencode-server/plugin-secrets.mjs`). The loader imports the resolver
module-locally; there is no public global resolver, and a marker grants no
access. Resolution requires the host-written authoritative binding for the
exact plugin directory, declared field, current installation id, and active
secret record version in `guest-plugin-secret-bindings.json`. When the managed OpenCode is a non-bundled binary, the managed config strips
those markers so the third-party server sees only non-secret options. The
managed child env receives only the data directory path
(`OPENCHAMBER_PLUGIN_SECRETS_DIR`), never the values. Once
`agent-context.ts` has listed a plugin with secrets, `machine-config-view.ts`
still reads `GET /api/config` itself (any spelling OpenCode routes the same way,
matched with `routeSegments`) and leaves those secret keys out of the plugin's
`options`, so an older or external OpenCode that echoes a resolved option never
hands it to the UI, which reads `/api/config` at bootstrap. An answer that is
not a list of documents is a 502, never passed on unread. The list of secret
keys only grows while the server runs, because a running OpenCode may keep a
removed key until it reloads or restarts. The vault and marker contract are in
`packages/sdk/DOCUMENTATION.md`.

`POST /api/vcs/init` (OpenCode 2.0.23, runs `git init`) answers 400 with an
`InvalidRequestError` body when it would create a repository in the home
directory, at a disk root, or in OpenCode's own working directory because no
directory was named (`vcsInitRefusal` in `../git/repository-root.js`). Git
surfaces ignore a repository there, so the user would get a repository that
covers every file and a Git tab that still says "not a repository". The UI
hides its Initialize Git button in the same places.

Keys OpenCode takes from environment variables (`ZAI_API_KEY`, ...) are never
stored and `/api/credential` does not list them; `GET /api/integration` names
the variable behind each such connection, but not its value. For a managed
OpenCode the lifecycle keeps the exact environment it launched the process
with (`getManagedOpenCodeProcessEnv()`), and the reader takes the value from
there, only for variables OpenCode itself reports. A stored credential wins
over a variable, as in OpenCode. An external OpenCode runs with its own
environment, so its variable keys stay unknown and are left out.
`getProviderAuth()` answers stored credentials only: it asks whether a login
exists in OpenCode's store.

- `configureOpenCodeCredentials(source | null)`: wires the reader to a `{ list }` credential source; reads throw until it is wired.
- `openCodeCredentialSource({ buildOpenCodeUrl, getOpenCodeAuthHeaders, getLaunchEnvironment? })`: the running OpenCode as that source, URL and headers read per call; `getLaunchEnvironment` returns the managed launch environment or null, and the source hands it out as `launchEnvironment`.
- `readLaunchEnvironment()`: the managed launch environment of the wired source, or null (an external OpenCode, or not wired yet). The voice key providers resolve a provider's `{env:NAME}` key from it, so they read the variable OpenCode itself sees, never the OpenChamber server's.
- `readOpenCodeCredentials()`: each integration's active credential, keyed by
  integration id (the provider id for providers), in the legacy `auth.json`
  entry shape (`{ type: 'api', key }` /
  `{ type: 'oauth', methodID, access, refresh, expires, accountId?, enterpriseUrl?, server?, orgID? }`),
  plus the row's display `label` when OpenCode has one. OpenCode Go quota
  results use it as `accountLabel`.
  The method ID identifies the login method for consumers that need to distinguish plugin credentials.
  The OAuth projection keeps only `server` and `orgID` from OpenCode Console
  credential metadata, so quota providers can identify a Console sign-in
  without carrying account names or emails.
- `getProviderAuth(providerId)`: that map's entry for one provider, or null.
- `projectCredentialEntries(entries)`: the wire-to-legacy projection.
- `projectEnvironmentKeys(integrations, environment)`: variable values for the env connections OpenCode reports, by integration id.

The VS Code extension host uses this same module through
`packages/vscode/src/opencodeAuth.ts`, which only builds the source from its
OpenCode manager (`getManagedLaunchEnvironment()` there).

### v1-migration-topup.ts and v1-migration-import.ts

OpenCode 2.x imports the legacy `session`/`message`/`part` tables into
`session_v2`/`session_message` once and then records `{"phase":"completed"}`
under `migration.v1-v2` in the `kv` table. Anyone who kept using OpenCode 1.x
beside a v2 install created or continued V1 sessions after that point, and
OpenCode never looks at them again: they are missing from the session list.
`topUpV1Migration()` imports them before the managed OpenCode starts.

It runs from `lifecycle.ts` immediately before the MANAGED OpenCode is spawned:
never for an external, user-started OpenCode, and never while a managed one is
running. Failure is never fatal to startup. It opens `<data>/opencode.db` (or
`OPENCODE_DB`), resolved from the environment the managed process starts with,
through `node:sqlite` on Node or `bun:sqlite` on Bun, and skips silently on
neither. It returns
`{ status: 'skipped' | 'imported' | 'unavailable', missing, imported, reason? }`
and logs one line; there is no HTTP route and no UI.

What counts as missing: a `session` row with no `session_v2` twin that 1.x
changed after the last completed import (`session.time_updated` past the
migration row's `time_updated`, which OpenCode stamps on completion). The time
test matters because a v2 delete leaves the legacy row behind
(`Session.remove` publishes `session.deleted`, `bus.remove` then wipes that
session's durable events, `session_v2` cascades), and only OpenCode 1.x writes
the legacy table: a session deleted in v2 and not touched by 1.x since stays
deleted (maintainer, 2026-09-24).

How it imports (`v1-migration-import.ts`): it builds an empty database with
the live schema in a temporary folder, copies in the `migration` and `project`
rows and the legacy rows of the missing sessions only, and sets that copy's
migration row to `{"phase":"sessions"}`. It then starts the same OpenCode the
managed start is about to launch (`resolveManagedOpenCodeLaunchSpec`) with
`XDG_DATA_HOME` and `OPENCODE_DB` pointing at the copy, on a random port with
`--stdio` and its own password, polls `GET /api/experimental/migration/v1`
until it answers `completed` or `error`, or the route answers 404 on an OpenCode that no longer has it (60 seconds at most), and stops it by
closing stdin. Every session OpenCode imported on the copy (`session_v2`,
its `session_message` rows and its `event_sequence` row) is then added to the
live database in one transaction; a project the transform resolved comes along
with `INSERT OR IGNORE`. The temporary folder is removed.

Invariants:

- **The live migration row is never cleared or deleted.** With no row at all
  OpenCode treats the database as pre-migration and DELETEs the whole `event`
  table, v2's durable event log. Its value stays `{"phase":"completed"}`; only
  its `time_updated` moves forward, in the copy-back transaction and only when
  every missing session was imported, to the newest `time_updated` among them.
  Without that, a session the top-up brought back and the user then deleted in
  v2 would count as missing again on every start.
- **OpenCode never walks a session that already has a v2 twin.** Its import
  deletes every walked session's `session_message` rows and replaces them with
  the V1 transform, so a session continued in v2 would lose its newer turns.
  The copy holds only the missing sessions, and the copy-back skips any id the
  live `session_v2` already has.
- **Only rows OpenCode wrote are added.** OpenChamber does not transform
  sessions; it copies rows between two databases with the same schema. When
  OpenCode upgraded the copy's schema past the live one (its `migration` table
  gained an id the live one lacks), nothing is added: the live database gets
  the same upgrade on this start, and the next start imports.
- **A partial run keeps what finished.** OpenCode commits each session in its
  own transaction, so after a timeout or an error the sessions already imported
  are added, the stamp stays where it was, and the rest are found missing again
  on the next start. The log names the session the run stopped at.

### Why a copy and not OpenCode's resume cursor

Earlier the top-up rewound the live migration row to a cursor above the
largest missing id. OpenCode walks every legacy session below the cursor in id
order, and ids do not follow time, so that walk revisited sessions migrated
long ago, rewrote their messages, and brought back sessions deleted in v2 that
sorted below the cursor. The top-up then refused whenever a revisited session
had v2 activity, which left the missing sessions invisible for good (#6770).
On a copy that holds only the missing sessions, OpenCode imports exactly those
ids with its own transform, and nothing else in the user's database is touched.

## Public exports (providers.js)
- `getProviderSources(providerId, workingDirectory)`: Resolves which OpenCode config layers define a provider. The user layer is both global files: when `opencode.jsonc` sits beside `opencode.json`, OpenCode loads both and the `.jsonc` wins, so `user.path` is the file that holds the provider (the `.jsonc` when the entry lives there, else the primary file). `upsertProviderConfig` and `removeProviderConfig` with scope `user` edit that same file, so a provider defined only in `opencode.jsonc` gets Edit in Settings and is changed in place; a new provider still goes to the primary file. Saving such a provider also takes it off `disabled_providers` in the primary file, where `setProviderDisabled` records it. `inheritedCanonical` is the `canonical` a layer under the one holding the entry sets, with that file's path (`readInheritedProviderCanonical`): OpenCode folds provider layers and has no way to unset `canonical` from a higher one, so the edit form says which provider still applies with None there. The VS Code bridge sends the same field.
- `listProviderConfigs(workingDirectory)`: Every provider a config layer defines, projected into the canonical v2 `ProviderEntity` shape, with `legacy` marking entries still stored under the v1 `provider` key.
- `upsertProviderConfig(providerId, config, workingDirectory, scope?, options?)`: Validates and writes a custom provider block into the user/project/custom config layer. The payload may use the v2 spelling (`package`, `settings.baseURL`, `headers`) or the v1 spelling (`npm`, `options.baseURL`); what lands on disk is always a v2 `providers` entry with `settings.baseURL`. AI SDK package names carry `aisdk:`; bundled `@opencode/ai/*` provider and model packages stay bare. The adapter may be OpenAI Chat Completions, OpenAI Responses, or Anthropic Messages. Existing provider, option, and retained-model fields not managed by the form are preserved: what the v2 projection (`toProviderEntity`) carries goes through it, and a `providers` entry also keeps the fields it does not model (`withUnprojectedProviderFields`: a model `releaseDate`, `capabilities.reasoning`, keys of the user's own), so saving one field of a hand-written entry changes only that field. The projection carries a model's `type`, so a model marked `image` by hand stays an image model after a form save. A model `type` in the payload (the form's image generation checkbox sends `image` or `chat`, and a loaded type such as `decision` as it was) is written without checking its value: OpenCode's set of types is open-ended. On an OpenAI Chat Completions or OpenAI Responses custom provider, saving a model with `type: "image"` assigns `package: "@opencode/ai/providers/openai-compatible/images"` unless the model already stores a package of its own, and saving it with another type, or switching the provider from an OpenAI protocol to Anthropic Messages, removes that default image package. Any other model package stays. Omitted models, headers, and env credentials remain explicit removals. A model's `variants` (reasoning levels) are replaced when the payload carries the array, cleared when it carries an empty one, and kept when the key is absent. A model's `cost` (its prices in USD per million tokens) follows the client certificate's rule: an object with `input`, `output` and an optional `cache` of `read` and `write`, each a number of 0 or more, replaces its base price, null removes the base price, absent keeps it; anything else, a `tier` or a list included, is refused, because the form edits only the base price. The provider's `canonical` (the catalog provider OpenCode copies model defaults from) follows the client certificate's rule: a string replaces it, null removes it, absent keeps it, so a form that never read the stored entry cannot erase it; anything other than a provider ID without spaces is refused. Updating an entry still stored under the legacy `provider` key rewrites it under `providers` in the same file, dropping the fields v2 accepts but ignores; unrelated legacy siblings are untouched. A Boolean `setCacheKey` becomes `compatibility.supportsPromptCacheKey` if that field is absent. Re-saving also removes a stray `settings.setCacheKey`, which OpenCode would otherwise send to the model provider. Does not store API keys. Requires `config.env` or `options.hasStoredAuth`. OpenCode 2 keeps credentials in its own store, so `PUT /api/provider` sets `hasStoredAuth` from the request's `hasCredential` (the form is about to store a key, or the edited provider keeps its credential) as well as a credential OpenCode already stores for the provider. The key itself goes through `integration.connect.key` after this write, because OpenCode registers a custom provider's key method only once the provider is in config. Edit flows must pass the provider's effective existing layer (`custom` > `project` > `user`) so updates do not create a global user override.
- `validateCustomProviderConfig(providerId, config, options?)`: Structural validation for custom provider payloads (id format, the three supported AI SDK adapters and their bundled OpenCode Chat Completions, Responses and Anthropic counterparts, http(s) base URL, models, credentials via `env` or `hasStoredAuth`). Accepts both spellings and returns the normalized v2 value. A model's `capabilities` keep only the fields the payload sets (`tools`, `input`, `output`), and `toProviderEntity` reads a stored block the same way: OpenCode fills a missing field from the canonical provider's model, so a default written in its place would replace what the model inherits. An `aisdk:`-prefixed bundled package is refused. Any other package outside that list is accepted only when it equals `options.storedPackage`, the package the entry already has in the file the save writes to (`upsertProviderConfig` reads it there): a save can keep a hand-written adapter such as `@opencode/ai/providers/google`, but neither a new provider nor a changed package can name one, and an entry in another layer does not vouch for it. With `options.layers`, a newly chosen `canonical` whose config entry in any layer sets `settings`, `headers` or `body` is refused (`canonicalSourceConnectionError`): OpenCode copies those into the provider before its own values, so a gateway's TLS certificate or auth header would reach this provider's endpoint. A canonical the provider already names in some layer stays accepted.
- `mergeCustomProviderConfig(stored, normalizedConfig)`: The merge `upsertProviderConfig` writes: the stored entry (its section lookup in the target file), read through the v2 projection, under the validated form payload. Unmanaged provider and model fields stay, and an entry under `providers` also keeps the fields the projection does not model; one under the legacy `provider` key is converted and loses them, as the v1 migration below describes; an empty `variants` list removes the levels; omitted headers and env are removals. `settings.tls` is the client certificate a gateway with mutual TLS asks for (OpenCode 2.3.0+): `cert` and `key` both or neither, usually `{file:path}` references that are stored, never read, here, and an optional `passphrase` kept byte for byte. `tls: null` removes it and an absent `tls` keeps it, because the edit form leaves it out while the stored entry is unknown (its read pending or failed), and a save then must not drop a certificate written by hand. A model's `cost` merges the same way, except that the stored context-size tier entries, from a list or a lone tier object, always survive: a new base price goes in front of them, and `cost: null` removes only the base price (the whole `cost` when there are no tiers), since OpenCode reads a list as a base price plus tiers and the form never shows the tiers. The VS Code extension's `upsertProviderConfig` calls this function and `validateCustomProviderConfig` directly, so a change here changes what both runtimes write; run the extension's `opencodeConfig.providers.test.ts` too.
- `removeProviderConfig(providerId, workingDirectory, scope?)`: Removes a provider block from the selected config layer.

### Why bundled provider packages stay bare

`aisdk:` selects OpenCode's AI SDK installation path. Adding it to a bundled `@opencode/ai/*` package makes OpenCode try to install an implementation already inside its binary, which fails before a model request can run. Provider reads and retained-model saves therefore preserve the bare package name.

The fix prevents new damage but does not repair entries an earlier save already rewrote: `config-v2.js` leaves an existing `aisdk:@opencode/ai/*` value as it is. An affected user backs up the config file that defines the provider, restores the original bare bundled package (`@opencode/ai/...`) at the provider or model entry, and then retries.

### Why custom provider validation retains field checks

`discovery` accepts OpenAI, OpenRouter and LiteLLM list formats and an
optional same-host path. A configured list can start with no manual models.
Omission preserves an existing setting; explicit null returns to a manual
list with at least one model. Remote setup rejects environment and file
references in the discovery path just as it does in the other fields.

Provider edits and stored config contain unchecked values. Validation checks the
fields before building the normalized config. Map keys returned by
`Object.entries` are already strings. The model merge still checks that an
existing model is a record before spreading it because the lookup uses a
configured name.

## Public exports (config-files.js)

`GET /api/config/video-model` reads the model and disabled flag from the global write target. `PUT` accepts exactly `{ model: "providerID/modelID" }` or `{ model: null }`. The web server and VS Code host validate with `videoModelUpdateSchema`, which follows OpenCode's own rule: the first slash ends the provider and the model ID may hold more, as in `openrouter/minimax/hailuo-3`. Variants, control characters and braces, which OpenCode would expand as `{env:…}`, are refused. `writeVideoModel` changes only `experimental.video_generate.model`, leaves duration and other options intact, and refuses to enable a disabled generator. Both hosts use their existing atomic config writer.
- `OPENCODE_CONFIG_DIR`, `AGENT_DIR`, `COMMAND_DIR`, `SKILL_DIR`, `CONFIG_FILE`: Path constants rooted at `$XDG_CONFIG_HOME/opencode` when `XDG_CONFIG_HOME` is non-empty, otherwise `~/.config/opencode`. These constants are evaluated when the module loads; no files are migrated. `OPENCODE_CONFIG` remains a separate explicit config-file path and is resolved at call time for the custom config layer; it does not replace the global config directory.
- `AGENT_SCOPE`, `COMMAND_SCOPE`, `SKILL_SCOPE`: Scope constants with USER and PROJECT values.
- `ensureDirs()`: Creates required OpenCode directories.
- `getConfigPaths(workingDirectory)`, `readConfigLayers(workingDirectory)`, `readConfig(workingDirectory)`: Config file operations with layer merging (user, project, custom). `readConfigLayers` isolates `INVALID_JSONC` per layer: a broken file is omitted from the merge (`{}` for that layer only), recorded on `layerErrors`, and does not block valid sibling layers. Writes still refuse to overwrite the broken file.
- `readConfigFile(filePath)`: Reads one config file. Missing, whitespace-only, and comment-only files return `{}`; a comment-only file is recognized by `ValueExpected` being the only parse error. A `jsonc-parser` error that produces a partial or non-object tree throws `INVALID_JSONC` — partial parse trees must never be treated as authoritative (avoids rewriting a `$schema`-only stub over a full config). Content that yields no JSON value for any other reason (YAML, plain text) also throws instead of reading as empty.
- `patchConfig(file, change, user)`: Reads the authoritative layer and conditionally replaces or unsets selected top-level fields in one synchronous write. MCP Settings and account sync use it to preserve the rest of the document. Sync does not take a raw backup; the config writer makes credential-bearing files private and skips plaintext backups of credentials.
- `readStoredApiKeys` uses only the OpenCode SDK credential list. `importStoredApiKey` checks the latest stored key in the credential write queue, ignores ambiguous multi-key integrations and leaves OAuth entries and their selection alone. A replacement creates the new key under the old ID plus a `-sync-<n>` suffix before removing the old key; if it stops between the two, the pair reads as the new key and the next import removes the old one. OpenCode's SDK has no conditional update call, so clients writing directly to an external OpenCode server do not share that queue.
- `readConfigLayer(filePath)`: Same parse as `readConfigFile`, but isolates `INVALID_JSONC` to `{ config: {}, error }` so plugin/MCP/agent readers can skip one broken layer without aborting valid siblings. Writes still refuse to overwrite the broken file.
- `writeConfig(config, filePath)`: Writes config with automatic backup (`<file>.openchamber.backup`), replacing the file atomically through `writeFileAtomic` so a watcher or a crash never sees a partial config. Refuses to overwrite an existing non-empty file that fails the same JSONC parse check. A file it may not write (EACCES, EPERM, EROFS) is refused before the backup with `code: 'CONFIG_READ_ONLY'` and its `path`; the backup replaces an older one, which `copyFileSync` would have left read-only for a read-only config. Existing files are edited structurally, so comments, formatting, and line endings outside the changed values survive. Equal-length arrays are diffed by index, including objects and nested arrays, unless a retained value moves between changed positions; an array that only grew at its end or only lost elements is edited per element, and other resized arrays are replaced whole. Comment-only files keep their comments with the serialized config appended below, and the edited text must re-parse to exactly the intended config or the write falls back to a normalized rewrite.
- `getJsonEntrySource(layers, sectionKind, entryName)`: Resolves which config layer provides an entry. `sectionKind` is `agents`, `commands`, `providers`, or `mcp`, and both the v2 and the v1 spelling are searched (v2 wins). The result carries `sectionKey` (the spelling that actually held the entry) and `legacy`, so a writer can rewrite the same file in v2 shape. A failed custom or user layer throws `INVALID_JSONC` instead of treating that file as empty. A failed project layer is skipped so a valid user/custom entry can still be found.
- `getJsonWriteTarget(layers, preferredScope)`: Determines write target for config updates. Throws `INVALID_JSONC` when the chosen target file is the unparseable layer.
- `getFolderConfigPaths(workingDirectory)`: Every `opencode.json(c)` and `.opencode/opencode.json(c)` OpenCode 2 finds walking up from the project folder to the filesystem root, lowest priority first in OpenCode's order (`core/src/config/discovery.ts`): plain files outermost folder first, `.jsonc` after `.json`, then the `.opencode/` files the same way. Global config files are left out. Only MCP reads use it so far; agents, commands and providers still read the single project file.
- `getProjectConfigCandidates(workingDirectory)`, `getLayerError(layers, filePath)`: The project folder's own config files, and the parse error `readConfigLayers` recorded for one file.
- `getAncestors(startDir, stopDir)`, `findWorktreeRoot(startDir)`: Git worktree helpers.

### Why array edits keep existing positions

Replacing an entire array discards comments inside untouched entries, so equal-length arrays use edits at the changed indices. A value retained at another changed index triggers whole-array replacement to avoid leaving a moved entry's comments at its old position. An array that only grew at its end or only lost elements, such as `policies` under the skill switch, gets one edit per element: an appended element goes on its own line at the last element's indentation, because `jsonc-parser`'s insertion reformats the line it lands on, and a removed element takes its line with it when nothing else is on it. Comments next to a removed element stay. Any other length change and the legacy `plugin` to `plugins` conversion still replace the array and can discard its internal comments.


### Why config parsing retains object checks

JSONC parsing establishes JSON values, not an OpenCode schema. Layer contents keep
JSON-valued fields until their entity readers validate them. Recursive merges
retain object and array checks on dictionary lookups, including inherited names.
`isPlainObject` retains its original falsy return values for JavaScript callers.
The JSONC library publishes `SyntaxKind` as a const enum despite exporting a
runtime object; namespace destructuring keeps that runtime lookup. Its node lookup
returns undefined for an absent root, which the caller short-circuit preserves.

### Why external model fields remain unchecked

The models.dev reader checks only a non-null object container and still accepts
arrays. Its return type establishes no provider or model schema. The client
projection copies its allowlisted fields without validating their values.
Discovery narrows catalog and provider values through each existing Zod schema;
passthrough fields stay unchecked until their individual parsers run.

Plugin conversions preserve JSON-valued options when their input is JSON. Their
declaration overloads carry that fact without narrowing the general unchecked
input contract or removing array checks on config dictionaries.

### Why dependency declarations stay local

`dependency-contracts.d.ts` describes the optional Bun SQLite constructor and
query methods used by migration top-up because this checkout has no Bun SQLite
declarations. SQLite rows remain unchecked until their row schemas parse them.
The same file exposes Node's native web-stream readers through their compatible
DOM reader contracts, allowing `Readable.toWeb` output to reach `Response`
without a cast. The `parseInt` overload retains JavaScript's coercing inputs;
pre-converting a port with `String` would change how Symbols fail.

### Why state and route inputs have different types

The session runtime owns typed state maps and restart schedules. Its incoming
events and pending request fields remain unchecked until the existing string,
number and object checks. Object checks that accepted arrays retain that behavior.
The watcher removes only the duplicate object checks after its own unwrap step.
Password callbacks receive the string-or-null values already normalized by HMR,
and the network hostname comes from the environment resolver's string result.

HTTP bodies and rejected values retain unchecked fields. Settings and snippet
services arrive through dependency injection; route orchestration does not
establish their schemas. A checked object container is never a validated entity.
Entity-route error matching retains callable `includes` methods on message
objects, including inherited methods and non-boolean results. It observes only
the result's truthiness and invokes the method with its original receiver through
the native call intrinsic, so an overridden method `.call` property is ignored.
Nullish body destructuring retains the original Node error message.

## Public exports (markdown-files.js)
- `parseMdFile(filePath)`, `parseMdFileAsync(filePath)`, `writeMdFile(filePath, frontmatter, body)`: Markdown file operations with YAML frontmatter. A rewrite goes through `writeFileAtomic`; `flag: 'wx'` creates the file directly and passes EEXIST on.
- `isPromptFileReference(value)`, `resolvePromptFilePath(reference)`, `writePromptFile(filePath, content)`: Prompt file reference handling.

## Public exports (skill-files.js)
- `walkSkillMdFiles(rootDir)`: Async. Recursively finds SKILL.md files, following links and skipping a link back to its own ancestor. It applies these of OpenCode's discovery rules: hidden directories and `node_modules` are skipped, and a directory holding its own SKILL.md (a file, or a link that resolves to one) is one skill that is not searched further, so a dependency's bundled skills never list as ones the user installed (#6708). A dangling SKILL.md link is skipped and does not stop the search. Two OpenCode rules are not applied here: this walk has no six-directory depth limit, and it does not discover root-level `*.md` skills. Sibling directories are read in parallel, at most 8 file-system calls at once, and the result keeps depth-first readdir order: discovery lets a later file win a duplicate name, so the order is part of the contract.
- `pathExists(target)`: Async existence probe shared by the skill walk and source lookup. Returns false when access fails.
- `addSkillFromMdFile(skillsMap, skillMdPath, parsed, scope, source)`: Indexes an already parsed skill file; `parsed` null (unreadable file) adds nothing.
- `resolveSkillSearchDirectories(workingDirectory)`: Returns skill search path order (config, project, home, custom).
- `listSkillSupportingFiles(skillDir)` (async), `readSkillSupportingFile(skillDir, relativePath)`, `writeSkillSupportingFile(skillDir, relativePath, content)`, `deleteSkillSupportingFile(skillDir, relativePath)`: Skill supporting file management.

## Public exports (routes.js)
- `registerOpenCodeRoutes(app, dependencies)`: Registers OpenCode-owned HTTP routes and internal module runtime:
  - `GET /api/config/settings`
  - `PUT /api/config/settings`
  - `GET /api/config/opencode-resolution`
  - `POST /api/opencode/upgrade` (enforces the active runtime's upgrade capability, shares concurrent upgrade requests and runs the resolved CLI with `upgrade`; the existing Reload action restarts managed OpenCode afterwards)
  - `GET /api/opencode/upgrade-status` (returns version availability plus the authoritative `upgrade.supported`, `upgrade.manager`, and `upgrade.reason` capability). The npm registry lookup fails soft: an unreachable registry still answers 200 with the installed `currentVersion` and `available: null` and `latestVersion: null`, so a failed update check never renders the local version as unknown; clients read the missing `latestVersion` as an indeterminate check and retry it.
  - `GET /api/provider/:providerId/source`
  - `PUT /api/provider` (create/update custom OpenAI-compatible provider config in OpenCode user/project/custom layers via `scope`; secrets stay in auth via the OpenCode auth API)
  - `POST /api/provider/discover-models` (user-initiated custom-provider model discovery; fetches the configured `/models` path server-side and optionally enriches exact model matches from the shared models.dev cache). A form with a client certificate (`tls`) presents it on an `https` endpoint as OpenCode would: `{file:...}` and `{env:...}` are resolved here, the request goes through `node:https` on a connection of its own (the global fetch takes no certificate in Node, and the shared agent pools sockets without the passphrase in its key), and redirects are not followed.
  - `DELETE /api/provider/:providerId/auth` (`scope=user|project|custom` removes the entry from one layer; `scope=all`, which Settings' Remove sends, removes it from every layer OpenCode merges, both global files included when `opencode.jsonc` sits beside `opencode.json` (each `user` call edits the file that holds the entry, so the route repeats it until nothing is left; `deleteSectionEntry` counts own entries only, or a name such as `constructor` would read as an entry forever), and answers `removed: false` when no layer held it; the retired `scope=auth` answers 409 because OpenCode owns credentials)
  - Enterprise mode (`../enterprise-mode.js`): `PUT /api/provider`, `DELETE /api/provider/:providerId/auth` and the OpenCode writes that would otherwise pass the generic proxy — every `POST` under `/api/integration/:id/connect` (key, OAuth start and complete, command), `POST /api/credential` (stores a key, OpenCode 2.0.20) and `POST /api/experimental/integration/wellknown`, matched by `isProviderConnectRequest` — answer 403 `enterprise_mode`. The matcher mirrors how OpenCode 2.0.18 to 2.0.20 route a path (any letter case, doubled slashes, `\` for `/`, percent escapes, anything after `;`), refuses a dot segment or a bad escape, and needs rechecking when OpenCode changes its router. Signing in to a remote MCP server (`POST /api/integration/mcp_<16 hex>/connect/oauth` and its `/:attempt/complete`) passes: it reaches a tool server from the OpenCode config, not a model provider. The VS Code extension host refuses the same requests with the same matcher. Removing, activating or renaming an existing credential still reaches OpenCode. This closes the way in through the app; OpenCode's `provider.use` policy is the real lock.
- Owns lazy auth library loading for provider auth checks/removal.
- Keeps route behavior independent from composition root; `index.js` now supplies dependencies only.

### Server-owned read deadlines

Version and upgrade-status reads of `/api/info` use the health probe's 3-second
timeout. An aborted read returns the route's existing error response. These
routes register before the generic proxy and need their own deadline.

## CLI upgrades

`cli-upgrade.js` runs the host-resolved executable and wrapper arguments with
`upgrade`, without a shell or client-supplied arguments. OpenCode chooses the
installer. Web, hosted mobile, Capacitor, and Desktop with a separately installed
CLI use this server path. VS Code uses the same executor from its extension host.
Bundled Desktop, external URL connections, and unavailable CLIs remain
unsupported at the host boundary.

On macOS and Linux an upgrade leaves the current server running, and the toast's
Reload action restarts it using the installed version. On Windows the managed
server stops for the install and starts again afterwards, also when the install
fails (`restartOpenCode(reason, { whileStopped })`; VS Code does the same with
its own stop and start). Failed installations return an error and can be
retried; installer output is not returned or logged because it can contain registry
credentials. Requests from multiple clients share the in-flight operation. The
executor supplies EOF and bounds captured output; installation has no fixed time
limit, and the VS Code bridge does not apply its usual 30-second request timeout.

### Why Windows stops the server for an upgrade and not lets OpenCode handle it

Windows refuses to delete the last link of a running executable. OpenCode guards
its own upgrade process and `serve --service` by holding a second link in its
cache, but our `serve --stdio` server gets no such link. npm then cannot replace
`opencode.exe` and leaves the package without it, so every later start fails
until the user reinstalls OpenCode. Stopping the server costs a few seconds of
downtime that the Reload action would cost anyway.

### Migrating an installed v1 CLI

`GET /api/opencode/compatibility` reads the local CLI version without starting
its server, or probes an external server's JSON version contract (`/api/info`,
then v1's `/global/health` even when the first probe fails or hangs). When
`OPENCODE_HOST`/`OPENCODE_PORT` points at a server that identifies as v1 or a
2.x below the minimum, startup attaches to it as external and not ready rather
than spawning a managed instance, so this check reports its version. A confirmed
managed v1 CLI on macOS, Linux or Windows (x64/arm64) advertises `canInstall`;
bundled binaries and external connections do not.

`POST /api/opencode/install-v2` rechecks that capability and shares one operation
across concurrent clients. `v2-install.js` resolves a validated stable v2
release from npm. On macOS/Linux it downloads the official
`https://opencode.ai/v2/install` script and runs it with that release and
`--no-modify-path`. That script is bash, so on Windows it downloads the npm
platform package the script would fetch (`@opencode/cli-windows-arm64` on
arm64, `@opencode/cli-windows-x64-baseline` on x64, like the desktop bundle), checks it against the `sha512` integrity
npm publishes, and unpacks `opencode.exe` with the system `tar.exe`. Both
paths then verify the resulting executable.
It installs into the host user's standard `~/.opencode/bin`. Existing npm/Bun
packages remain installed; the host selects the new binary through
`opencodeBinary`, restarts OpenCode, and waits for v2 readiness before replying.

A filesystem lock prevents separate hosts sharing a home from installing at
the same time. The installer has a five-minute deadline and owns its subprocess
group. Existing executable/shim files are restored after an installation or
verification failure. If rollback fails, backups and the lock remain under
`.opencode/bin/.openchamber-install` for manual recovery. A successful install
followed by a settings/restart failure keeps v2 on disk; Check again can retry
the restart. A host crash may also leave the lock for manual recovery.
Installer output is discarded, not forwarded to clients or logs.

## Public exports (response-envelope.js)
- `unwrapOpenCodeResponse(body)`: strips OpenCode 2.x's response envelope. A single record (`GET /api/session/:id`, one message) arrives as `{ data }`, some routes as `{ location, data }`, pages as `{ data, cursor }`. Records and plain lists are unwrapped; pages keep the envelope for their cursor. Every server-side OpenCode read goes through it: unwrapping only on `location` left record envelopes in place, so `parentID` and message ids read as missing.

## Public exports (session-request.js)

`createOpenCodeRequest` builds the JSON request function that waits, pull request watches and auto-review send to OpenCode. A failed request throws with the response's `status` and its whole text as `detail`; script waits parse that text.

## Public exports (prompt-response.js)

`prompt-response.js` rejects a successful HTML app-shell response at server-owned dispatch boundaries. Raw prompt, context-restoration, and queue sends call `assertPromptResponse`; the session-route and scheduled-task SDK factories call `assertOpenCodeApiResponse` before the SDK decodes the body. The SDK still owns declared error statuses and their bodies. A rejected dispatch must not remove a queued item.

## Public exports (synthetic-conflict.js)

If `send` returns `false` because it skipped the request, delivery returns
`aborted` on any attempt, including a retry with a replacement ID.

- `isSyntheticConflictError(value)`: type guard matching OpenCode synthetic conflicts (`status === 409`, `statusCode === 409`, or `_tag === 'ConflictError'`).
- `sendSyntheticWithConflictRecovery(messageId, { send, isCurrent?, rotateId?, onConflict?, now? })`: handles OpenCode 2.x's `POST /api/session/:id/synthetic` contract without treating HTTP 409 as delivered. Valid idempotent retries return HTTP 200 directly. On a first 409, it immediately re-sends the same ID once so OpenCode's `SessionInbox.reconcile` settles a concurrent inbox-to-message promotion race with 200 without duplicating admission. On a second consecutive 409 (confirming an incompatible durable record), it invokes the optional `rotateId` callback (which must persist the replacement ID before returning it) once and sends the replacement; unresolved 409s rethrow so callers retry or fail loudly instead of silently dropping wakes or reports. When `isCurrent` returns false while a conflict is in flight, recovery aborts without re-sending or rotating.
- `formatSyntheticConflictWarning(scope, { sessionID, entityId? }, event)`: formats strictly metadata-only warning strings (IDs, status 409, ISO timestamp; never message text or payloads).

## Public exports (session-activity.js)
- `hasWorkingDescendants(id, statuses)` is the queue delivery check returned by the probe. It follows the running sessions' parent links through at most 8 ancestors. Reads share one timeout and each session record is read once per check. Failed or malformed records and cycles return `null` unless another chain proves a running descendant; a chain deeper than 8 counts as unrelated, matching the UI's `MAX_SUBAGENT_DEPTH`. Parent links are refreshed on the next check. `knownWalkLink` supplies links the server already holds (`currentWalkLink` in `../session-index`), and only sessions it cannot answer are read: 9 waiting squad workers used to read the same 13 records about 60 times a second.
- `createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, signal? })`: whether a session's turn really ended. A parent goes idle while a background subagent works and runs again when OpenCode hands the result back. `fetchActiveSessionStatuses()` reads `/api/session/active`. `hasWorkingChildren(id, statuses)` reads each active session's parent link (`parentID`, or a workflow agent's `metadata.openchamber.parentID`) and checks direct children only, plus subagents of a workflow agent linked to the session, with the same timeout and unknown-result rules as the descendant check. An empty active list requires no session reads. `fetchRunningBackgroundJobs(id)` reads OpenCode's global `job.list` (2.2.6+) for the running subagents, shells and images of the session and every subagent under it; it answers `undefined` on an OpenCode without the route (a bare 404, so callers keep the reads above) and `null` on a 404 that names an error, such as a missing session. A subagent job is kept only while its child session is on the running list, read once more when the list holds one: OpenCode keeps the job's stored row as `running` after a stop mid-subagent, and a managed OpenCode has no boot sweep to settle it. `fetchAllRunningBackgroundJobs()` is the same read without a session. `fetchBackgroundJobs(id)` answers every stored job of the session and its subagents, running or not, without that subagent filter, because bound waits read it: a subagent that finished its turn while it still owns a running shell is off the running list but its job still counts. Every read answers `null` when OpenCode could not be asked. An optional caller signal is combined with each read's timeout, including lineage walks and running-shell checks. Used by the goal loop (waits), the notification runtime (stays silent on the pause), and scheduled cleanup (cancels its outstanding reads on timeout or stop).

### Why child activity starts from active sessions

Paging historical children made the check unknown after eight pages, even when
all children were idle. Reading active sessions' parent links costs at most one
record read per active session for a direct-child check, independent of history.
An unreadable active record remains unknown because its parent cannot be ruled
out. Callers retain their own policy for unknown activity.

## Public exports (turn-start.js)
- `createTurnStartReader({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs?, fetchImpl? })` returns `readTurnStart(sessionId)`: the running turn's start read back from `GET /api/session/:id/message`, newest first. OpenCode 2 writes an `idle` record when a turn ends, so the turn began with the first message after the last one; settings records (`agent-switched`, `model-switched`, `location-switched`) are skipped because the user makes them while idle. Null when the read fails, the latest record ends a turn, or no `idle` record appears within 10 pages of 50.

## Public exports (session-runtime.js)
- `createSessionRuntime({ broadcastEvent?, readTurnStart?, buildOpenCodeUrl?, getOpenCodeAuthHeaders?, fetchImpl? })`: creates runtime-owned state machine and APIs for session status. `readTurnStart(sessionId)` resolves the running turn's start from history (`turn-start.js`), or null. OpenCode URL and auth dependencies enable restart recovery.
- Returned API:
  - `processOpenCodeSsePayload(payload, { spaceId? }?)`: the watcher supplies the event's space identity so host restart recovery never posts a space's continuation to the host OpenCode.
  - `adoptRunningSessions(sessionIds, readAt)`: sessions OpenCode lists as running when the event stream (re)connects, as read from `readAt` on. Marks them busy and reads back the starts of turns this server did not see begin. A host session held busy that the list leaves out lost its idle in the stream gap and settles idle, announced like any status change, and its pending permission is dropped as the idle event would; clients seed rows from this map, so without it a missed idle showed the session running on every client started in the seed's 30-minute window. A session that reported any status after `readAt`, a repeat the 5 s dedupe swallows included (`lastEventAt`), is skipped either way, and sessions of isolated spaces are never settled, because the host's list does not name them.
  - `getRunningTurnStart(sessionId)`: the running turn's start, or null.
  - `getSessionActivitySnapshot()`
  - `getActiveSessionCount()`
  - `hasRunnableSession()` checks the active IDs for a local turn with no pending question, permission or page. `onWorkChanged` lets the desktop recheck when a turn starts, stops or changes its waiting state. Remote activity still counts for the stream watchdog.
  - The desktop work feed reconciles permissions and forms by active local session ID using OpenCode's session-scoped request lists. Idle local sessions with cached forms also get a form-only read so a settlement missed during disconnect cannot block their next turn. OpenCode can list forms without starting an idle location. The snapshot leaves waiting pages alone because OpenChamber owns them. Live asks and replies observed during the read win by request ID. A failed read leaves that session's previous requests in place.
  - Deletion removes the status but retains its timestamp long enough to reject an active-session read that started before the deletion, including a deletion of a session the server had not tracked.
  - `getSessionStateSnapshot()`
  - `resetAllSessionActivityToIdle()`
  - `interruptBusySessionsAfterRestart()`: settles busy/retry sessions, broadcasts idle status and an OpenCode-shaped `session.error`, clears host pending requests and turn starts, and resets activity. Returns `{ sessionIds, autoResumeSessionIds }` in stable order; only host sessions with an unused recovery budget and injected OpenCode access enter `autoResumeSessionIds`.
  - `dispose()`

### Why restart recovery has one continuation per user turn

A managed `opencode serve` without `--service` has no automatic boot sweep. The 60-second grace gives the user time to continue by hand. A user message or busy/retry status cancels the pending timer; otherwise recovery posts to `POST /api/session/:id/synthetic` with `resume: true`, `delivery: 'steer'`, and `metadata.notice: 'opencode-restart'`.

The first HTTP attempt consumes that user turn's budget before sending, because a lost response may still have admitted the message. Up to 3 transport attempts share one `createMessageId` ID at 15-second intervals. A 404 ends delivery; a 409 reconciles once on the same ID and rotates at most one fresh ID on a confirmed conflict (`synthetic-conflict.ts`) before falling back to normal retries and warning if unresolved. Only a new user message renews the budget; synthetic messages, status transitions, and managed OpenCode restarts do not. The budget lives in this OpenChamber process until a new user message, session deletion, or disposal. A stale request completion may only change its own schedule. Keeping the budget across managed restarts prevents a turn that hangs OpenCode from restarting and resuming indefinitely.

`../notifications/restart-notification.js` builds the notification from the recovery result. All sessions eligible uses `opencode-restart-resuming`; a batch containing any manual-only session keeps `opencode-restart-interrupted` and manual guidance. CLI and Electron servers own recovery. Web, hosted mobile, and Capacitor clients receive it from their connected server; VS Code's separate OpenCode and external OpenCode do not use this managed-restart callback.

The runtime keeps when each session's latest turn began, on OpenCode's clock, so every client counts "Active for" from the same moment. The start comes from the translated `session.execution.started` (`turnStartedAt`), and is reported as `turnStartedAt` on `openchamber:session-status` broadcasts of a busy or retry session and on `getSessionStateSnapshot()` entries. A busy or retry status without a running start (the turn began before this server was listening) reads the start back once per turn; the result is applied only if the same turn still runs, and announced with a fresh `openchamber:session-status`. A start outlives its turn with `running: false`: snapshots still report it for an idle session, because a parent idling while its background subagent works is still in that turn on clients, but it is never reported beside a busy status. Starts are dropped with the session's status entry, on deletion, and on an OpenCode restart. Both kinds of start are on OpenCode's clock, which is this server's for a managed OpenCode; with an external OpenCode on another machine, the skew between the two machines shows in the elapsed time. Stamping the live start on arrival would remove that skew but date a start replayed after a stream gap at the moment it arrived.

The runtime maintains active-session count incrementally from idempotent activity phase transitions. Upstream stall-timeout and lifecycle health checks read it in O(1); the hourly cleanup removes activity phases older than 24 hours without broadcasting synthetic state transitions. Snapshot generation remains reserved for the session-activity API.

## Public exports (lifecycle.js)
- `createOpenCodeLifecycleRuntime(dependencies)`: creates lifecycle runtime for managed/external OpenCode process orchestration. The optional `onOpenCodeRestarted` dependency (default `null`) fires after a successful managed restart. `index.js` rebinds event-stream readers to the possibly-new port (#2638), calls `interruptBusySessionsAfterRestart()`, and broadcasts recovery guidance when interrupted turns exist (#2943).

- Returned API:
  - `startOpenCode()`
  - `restartOpenCode()`
  - `waitForOpenCodeReady(timeoutMs?, intervalMs?)`
  - `waitForAgentPresence(agentName, timeoutMs?, intervalMs?)`
  - `refreshOpenCodeAfterConfigChange(reason, options?)`
  - `bootstrapOpenCodeAtStartup()`
  - `scheduleBootstrapRetry(bootstrap, onAlreadyRunning)`: when the last bootstrap left no managed OpenCode, runs `bootstrap` again after 5, 15, 30 and then every 60 seconds, or `onAlreadyRunning` if a restart has started OpenCode by then, and answers whether it scheduled a run
  - `startHealthMonitoring(healthCheckIntervalMs)`
  - `waitForPortRelease(port, timeoutMs, hostname?)`

### Why stopping OpenCode never frees its port by force

A restart, a switch to the shared service and shutdown stop the managed OpenCode through its own handle: its process group on macOS and Linux, or its stdin lease and process tree on Windows. A port lookup cannot establish ownership. It can include an OpenCode client or a program that took the port after OpenCode stopped. Restart and shutdown wait for the port to become free and log a timeout if it stays taken. A restart can allocate a new port automatically; a fixed `OPENCODE_PORT` reports a port conflict.

### Why lifecycle errors retain unchecked fields

Lifecycle dependencies and process/network APIs can reject with arbitrary values.
Failure slots retain the original cause, including its truthiness and identity.
Error metadata stays `unknown` until its existing string conversion. Property-access
predicates admit primitives and inherited fields without changing the original
value. Optional reads accept nullish causes; direct message reads retain their
property-access TypeError for a nullish cause.
Health and agent JSON also stay unchecked until their individual property and
array checks. A successful health response without a string version remains
healthy under the existing major-version check.

### Why directory refresh and warmup failures stay best-effort

A failed directory refresh falls back to the no-project directory or OpenCode's
working directory for that read and can succeed later. A failed warmup leaves
the directory lazy, so the UI's next request initializes it.

### Why a saved directory is inspected before it is warmed, and kept unless proven stale

Warming the saved `lastDirectory` boots that location's MCP servers with it as
their working directory, so the empty folder a failed `git worktree remove`
leaves behind would be held open on every launch (Windows then refuses to
delete it). `readWarmupDirectories` therefore asks
`../projects/restorable-workspace.ts` first. Only a confirmed answer drops the
saved choice: a missing folder or a file, a linked worktree whose Git directory
is gone, or an empty folder outside every checkout, registered project and chat
root. The replacement is the first warmable project (or nothing), written
through the settings queue and only while settings still name the inspected
folder, so a directory the user picked meanwhile wins. A probe that fails
(unreachable share, unreadable folder, a `.git` file that is no pointer) skips
that folder for this pass and keeps the saved choice; rejecting on doubt would
throw away ordinary folders without Git that the user opened.

Managed OpenCode launch also merges the environment returned by the agent-tool
runtime and the opt-in system prompt optimizer, each appending its `file://`
entry to the previous one's config. OpenChamber adds no automatic MCP reconnect
loop; recovery after a failed connection is manual for both local and remote
servers. Previously generated reconnect plugin files are inert because managed
launch no longer registers them. User-configured plugins remain user-owned.
PATH, `OPENCODE_PASSWORD` and `OPENCODE_SERVER_PASSWORD` remain lifecycle-owned
and cannot be replaced by injected or inherited values; OpenCode 2 prefers
`OPENCODE_PASSWORD`, so both carry the managed password. A user-provided
password is read with the same precedence, and Basic auth always uses the
`opencode` username because OpenCode 2 accepts no other. External OpenCode processes receive no
OpenChamber tool injection. Managed launch env strips AppImage `ARGV0` before
spawn so zsh-backed OpenCode tools do not rewrite child argv[0] to the AppImage
path (#2588).

Everything the lifecycle and `auth-state-runtime.js` set for OpenCode goes
through `assignInjectedEnv` (`../injected-env.js`), which records the names of
the variables it changed in `OPENCHAMBER_INJECTED_ENV`. The agent's shell
inherits that record, so `openchamber startup enable` run there leaves the
managed config and password out of the service while the user's own
`OPENCODE_*` exports carry over (#4604). A value the environment already had is
not recorded: a user-provided password passed through stays the user's.

Before spawn, `applyProviderEnvAliases` fills unset Google credential aliases
from any present sibling (`GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_API_KEY`,
`GEMINI_API_KEY`) so a shell that only exports `GEMINI_API_KEY` still satisfies
the Generative AI SDK path used at chat time. Existing non-empty values are
never overwritten.

Set `OPENCHAMBER_STARTUP_PERF=1` to emit bounded startup phase records for server listen, managed OpenCode preparation/readiness, and proxy readiness holds. Every OpenCode bootstrap emits one terminal `opencode.bootstrap.ready` or `opencode.bootstrap.error` event, including reused and external server paths. Records contain controlled phase/outcome/route labels and timing values only; they never contain request URLs, runtime keys, directories, session IDs, credentials, or content.

macOS `say` voice enumeration starts concurrently with server composition. The server listener and managed OpenCode startup do not wait for it; `/api/tts/say/status` awaits the same authoritative capability promise when queried before enumeration completes.

Upstream health is probed with `GET /api/info` (OpenCode 2.0.8 removed `/api/health`). A 200 is the whole readiness answer — the payload is `{ version, pid, urls, paths }` and carries no `healthy` field — and its `version` is what the major-version gate reads. OpenChamber's own `/api/opencode/health` keeps answering `{ healthy }` to its clients, derived from that status. With `?wait=<ms>` (capped at 8 s, `health-wait.js`) it holds an unhealthy answer and re-probes every 100 ms until OpenCode is ready, the wait ends, or the client disconnects, so a starting client learns of readiness within about 100 ms instead of on its next poll. Concurrent waiters share probes (`createSharedHealthProbe`): a probe started less than 100 ms ago answers them all, so several starting windows cost one probe per interval. An OpenCode that answers with an unsupported version is a final answer and returns at once. `GET /api/openchamber/models-metadata` sends the models.dev catalog projected to the provider ids and model fields the UI reads (`toClientModelsMetadata`). The server caches only that projection, as its JSON text, which the route sends as it is and model discovery parses when it runs: the full catalog is about 7 MB of JSON and 14 MB of heap in the process that hosts the server, the projection as objects about 8 MB and as text 4 MB, and no reader needs the fields it drops. With `provider` and `model` query parameters (repeatable) the route answers with those providers whole and, for each named model, every provider that offers it, marked by a `*partial*` key; the UI asks for what its catalog holds instead of all 10,000 models. Without parameters, as older clients ask, it sends the whole projection.

Transport-triggered health checks share the periodic monitor's failure accounting interval. Rapid WS reconnect callbacks therefore cannot exhaust the managed-process restart threshold using one cached unhealthy result; an exited managed process still restarts immediately.

Managed health failures are classified as `timeout`, `connection_refused`, `connection_reset`, `invalid_response`, or `error`. The lifecycle retains the latest counted failure with a bounded detail string and source. Managed process wrappers continue capturing a sanitized, bounded stderr tail after readiness and retain exit code/signal. Before replacing a managed process, lifecycle snapshots the reason, latest health failure, process diagnostics/aliveness, busy-session count, and timestamp into `lastOpenCodeRestartDiagnostics`; successful startup does not clear this snapshot, and `/health` exposes it for post-restart diagnosis without process environment or credentials.

A bootstrap that leaves no managed OpenCode is retried for as long as the server runs, because the health monitor only watches a running process and nothing else would start one. `index.js` skips the steps that need OpenCode (health monitoring, the global watcher, legacy migrations) until a run succeeds. A retry and a restart never start OpenCode at once: a retry waits for a restart in flight, and a restart waits for a retry in flight and then still restarts, since that run may have read the configuration the restart is for. `lastOpenCodeError` keeps the last failure during a retry, so the UI goes on showing the real reason. A rejected binary (invalid path, unsupported version) is not retried, since it fails the same way until the user changes it; an external server is not retried, since OpenChamber does not start it.

A restart that fails and leaves no managed OpenCode is retried the same way (`start-retry.ts` owns the delays, the shared step and the pending restart retry), for the same reason: the health monitor returns at once without a process. After its own two quick attempts, `restartOpenCode` runs again after 5, 15, 30 and then every 60 seconds; the bootstrap retry and the restart retry share one step counter, and any successful restart sets it back to 5 seconds and cancels the pending retry. One chain of retries runs per outage: a Restart OpenCode click that fails during the wait, or while a bootstrap retry is pending or running, adds no second one, since two chains would double the attempts and advance the shared counter twice as fast. A click that succeeds cancels the pending retry. Shutdown, an external server and a rejected binary stop the retries as they stop the bootstrap retry; a rejected binary also cancels a retry already pending.

Managed process ownership starts at spawn. The registry and runtime process
handle include children that have not announced readiness yet, so shutdown can
stop an in-flight startup. Readiness timeout, malformed startup output, and
health-probe errors close that child before retrying. Shutdown cancels further
startup attempts. Closing a process is single-flight and unregisters it only
after it exits.

On Windows, the managed OpenCode runs as `opencode serve --stdio` with a piped
stdin, and teardown first closes that stdin (`managed-process-stop.js`).
OpenCode reads EOF as the end of its ownership lease and shuts down the way
SIGTERM makes it on POSIX: running turns end as cancelled, so a chat waiting on
a question does not reopen as still working (#4988), and OpenCode stops its MCP
servers with their process trees. If OpenCode has not exited within 5 seconds,
teardown falls back to the tree termination command, which runs before the root
is terminated: calling `child.kill()` first loses the ancestry needed to find
Git, shell, and MCP descendants. `--stdio` prints its readiness line as
`{"url":"..."}`; the lifecycle accepts it next to `server listening on`. On
POSIX, the managed child
starts in its own process group and teardown escalates against that group even
if the root has already exited. A tool ignoring SIGTERM must not survive just
because the server closed its own pipes. The
`lifecycle-process.test.js` regressions launch real parent/child fixtures and
check PID exit plus registry cleanup. macOS results do not validate Windows
ConPTY or Console Window Host behavior.

## Public exports (env-runtime.js)
- `createOpenCodeEnvRuntime(dependencies)`: creates runtime that owns OpenCode CLI environment and binary discovery state.
- OpenCode CLI resolution order is persisted settings, environment overrides, bundled Desktop CLI when available, PATH, known install locations, then platform shell discovery. A path pinned by the administrator (`opencodeBinary` in the machine policy file, `../enterprise-mode.js`) comes before all of them and has no fallback: `applyOpencodeBinaryFromSettings()` and `ensureOpencodeCliEnv()` resolve only that path (source `policy`), an unusable pin fails strict start with `OPENCODE_BINARY_INVALID`, and a removed pin hands resolution back to the order above. While pinned, the install-v2 and upgrade capabilities report unsupported (`reason: 'policy'`) and upgrade status never announces a newer version.
- Automatic bundled resolution under `OPENCHAMBER_RUNTIME=desktop` stays in runtime state and is returned to the managed launch function, including on OpenCode restart. It does not populate `process.env.OPENCODE_BINARY`: AppImage updater relaunch inherits that environment and would mistake the previous bundle path for an explicit override. Explicit settings/env selections and non-desktop or non-bundled resolution retain their existing environment behavior. This prevents future inheritance; it does not reinterpret overrides already inherited from older releases.
- The login-shell snapshot (`$SHELL -lic 'echo __OPENCHAMBER_ENV__; env -0'`, parsed from after the last marker line so text an rc file prints to stdout never fuses with the first variable) is taken synchronously at import time, so it blocks whatever process embeds the server for as long as the user's shell startup files take. An embedding host that already probed the shell hands its result over before importing the server through `login-shell-env.js` (`provideLoginShellEnvSnapshot(snapshot | null)`); the runtime then uses that and never probes, `null` included. Desktop does this on every platform. The handoff is a module slot, never an environment variable: the snapshot is the user's whole shell environment and `process.env` reaches every child.
- Returned API:
  - `applyLoginShellEnvSnapshot()`
  - `getLoginShellEnvSnapshot()`
  - `ensureOpencodeCliEnv()`
  - `applyOpencodeBinaryFromSettings()`
  - `resolveOpencodeCliPath()`
  - `resolveManagedOpenCodeLaunchSpec(opencodePath, options?)`: resolves the effective managed OpenCode launch target, unwrapping Windows package-manager shims to a direct native binary or explicit runtime+script when possible. VS Code sets `allowBundled: false` for detached shared-service startup because the bundled web server cannot serve as the standalone CLI.
  - `resolveGitBinaryForSpawn()`
  - `isExecutable(filePath)`
  - `searchPathFor(binaryName, searchPath?)`: resolves an executable from the supplied PATH value, defaulting to the process PATH.
  - `clearResolvedOpenCodeBinary()`

### Why the Windows snapshot reads the registry with reg.exe and not PowerShell

PowerShell's `Env:` drive returned only what it inherited from this process, so
the machine and user `Path` values in the registry were all it added. Starting
PowerShell opens every mapped drive, so with a network share offline it hung until
the timeout, once for each candidate, and the fallback had no registry PATH.
`reg.exe` (`windows-registry-path.ts`) touches no drive and is started by its
full path, because a search through PATH can itself reach a dead share. Desktop
runs the same queries asynchronously (`packages/electron/early-startup.mjs`).

### Why environment discovery keeps boundary checks

Settings only establish an object container; `opencodeBinary` stays unchecked
until its string guard, and an inherited setting remains ignored. Shell probes
can fail with a null status or stdout, so neither means a valid empty snapshot.
The environment dictionary retains string checks on PATH and existing values,
including inherited properties. An undefined snapshot cache means unprobed;
null means a completed probe with no snapshot and suppresses another probe.

## Public exports (env-config.js)
- `resolveOpenCodeEnvConfig(options?)`: resolves and validates OpenCode host/port/hostname environment configuration.
- Returned object fields:
  - `configuredOpenCodePort`
  - `configuredOpenCodeHost`
  - `effectivePort`
  - `configuredOpenCodeHostname`

## Public exports (hmr-state-runtime.js)
- `createHmrStateRuntime(dependencies)`: creates runtime for HMR state container initialization and runtime<->HMR state synchronization.
- Returned API:
  - `getOrCreateHmrState()`
  - `ensureUserProvidedOpenCodePassword(hmrState)`
  - `getUserProvidedOpenCodePassword(hmrState)`
  - `resolveOpenCodeAuthFromState({ hmrState, userProvidedOpenCodePassword })`
  - `syncStateFromRuntime(hmrState, runtime)`
  - `restoreRuntimeFromState({ hmrState, userProvidedOpenCodePassword })`

## Public exports (network-runtime.js)
- `createOpenCodeNetworkRuntime(dependencies)`: creates runtime for OpenCode network and URL concerns.
- Returned API:
  - `waitForReady(url, timeoutMs?)`
  - `normalizeApiPrefix(prefix)`
  - `buildOpenCodeUrl(path, prefixOverride?)`

## Entity routes (v2 shapes)

Everything OpenChamber persists into OpenCode config now speaks OpenCode 2.
This section is the contract the Settings UI builds on.

### Ownership: which directory is written

OpenCode 2 still discovers the v1 directories, so OpenChamber READS all of them
and WRITES only the v2 one:

| Entity | Read from | Written to |
|---|---|---|
| Agents | `.opencode/{agent,agents,mode,modes}/**/*.md` | `.opencode/agents/<name>.md` |
| Commands | `.opencode/{command,commands}/**/*.md` | `.opencode/commands/<name>.md` |
| Skills | `.opencode/{skill,skills}/<id>/SKILL.md`, plus `.claude/skills` and `.agents/skills` | `.opencode/skills/<id>/SKILL.md` |
| Plugin files | `.opencode/{plugin,plugins}/` — `.ts`/`.js` files and plugin package directories | `.opencode/plugins/<file>` |

The same holds for the global config directory. Like OpenCode 2, agents,
commands and skills are looked up in every `.opencode` from the working
directory up to the worktree root, so a definition in a parent directory of a
monorepo package counts; a nested id (`team/reviewer`) maps onto the path.
Only files in the v2 `plugins/` directory are editable through the plugins
page; a package directory or a v1 `plugin/` file is listed as a package that
OpenCode loads and OpenChamber does not touch. A symlink is listed as the file
or package it points at, the way OpenCode loads it. Broken links are skipped.
A file already in a plugin directory is listed, read, saved, deleted and
switched under its exact on-disk name, mixed case included
(`isExistingPluginFileName` in `plugin-paths.ts`), because OpenCode loads any
`.js` or `.ts` name there. Only a new file has to match the lowercase naming
rule.

The plugins page lists entries from every config file OpenCode takes plugins
from: both global files (`opencode.json` and `opencode.jsonc`),
`OPENCODE_CONFIG`, and the files found walking up from the project folder. Each
file adds its own entries and replaces nothing. A parent folder's file reaches
every project below it, so it counts as user scope. A spec in two files of one
scope is one entry, the later file's, and edits go to that file. New user
entries are written to `OPENCODE_CONFIG` when it is set, else to the primary
global file. User plugin
files stay in the global `plugins/` folder: OpenCode scans plugin folders only
in config directories, never next to the `OPENCODE_CONFIG` file. The VS Code
bridge (`opencodeConfig.ts`) keeps the same rules.

Plugin lists omit project configs already represented by a user config,
retaining user scope when the selected project is the global config folder.
Global/custom aliases keep custom precedence and resolve relative targets from
that config path. Distinct declaration IDs
retain their separate entries and options. Local entries include `resolvedPath`,
resolved from their declaring config; discovered records include canonical
`resolvedPath` alongside the original `absolutePath`. Runtime status matches
`absolutePath`, preserving symlink aliases reported by OpenCode. The shared UI
compares `resolvedPath` to hide redundant package
cards. Editable local file cards remain visible even when declared in config.
The shared UI asks registry validation about a local entry by `resolvedPath`,
so two declarations of one relative spec keep separate results. A relative spec
sent to the registry route itself resolves from the declaring config when the
route knows the entry. Mutation targets still use the spec as written.

A configured plugin spec is classified by `parsedKindForSpec`
(`plugin-spec.js`): an OpenCode 2 control entry is `control`, a filesystem path
or `file://` URL is `path`, a Git package spec is `git`, anything else is `npm`. A control entry
switches plugins OpenCode already knows: `-name` disables the plugin with that
id (`-*` and `-prefix.*` disable a group), and `*`, `prefix.*` and
`opencode.<name>` enable them again. It names no package, so the registry route
skips it, the card shows no load status, and it takes no options: OpenCode reads
`-name` as a control entry only as a bare string, and `{package: "-name"}` as a
package to install. The Git forms are the ones OpenCode 2 documents — the
hosted shortcuts (`github:`, `gitlab:`, `bitbucket:`, `gist:`), the `git+`
transports (`git+https://`, `git+ssh://`, `git+file://`) and bare `git://`,
each with an optional `#ref` and npm `::path:` subdirectory. A Git spec must
not reach the npm registry: the registry answers 405 to a name containing a
colon, which the UI reads as an unreachable registry, and a Git spec has no npm
version to check for updates. The registry route returns `git-ok` for such a
spec without querying npm; OpenCode resolves it itself.

The global config directory is what OpenCode 2 uses: `OPENCODE_CONFIG_DIR`
when set, else `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode`. Config
files are `opencode.json(c)` only: OpenCode 2 no longer discovers the v1-era
`config.json`, so OpenChamber neither reads nor writes it. In a project both
`<project>/opencode.json(c)` and `<project>/.opencode/opencode.json(c)` are
discovered by OpenCode, `.opencode/` winning; OpenChamber reads and writes the
highest-priority existing one (`.opencode/opencode.json` for a new file), so
an entry that lives only in a lower file is visible through the resolved
catalog but not editable here.

### Remote MCP OAuth

OpenCode's MCP client listens on `127.0.0.1` and, without configuration, registers
a loopback redirect. That is correct when the browser runs on the OpenCode
machine, and wrong when OpenChamber is opened from another one: the provider
sends the browser to the viewer's own `127.0.0.1`, and nothing reaches the
listener. A browser on loopback or with a direct https connection to
OpenChamber, with an OpenCode on the same machine as OpenChamber, finishes on
its own. Everywhere else the
user pastes the address the browser landed on into the waiting sign-in, which
OpenCode accepts since 2.2.6 (an attempt marked `paste`).

The work happens at the start of a sign-in (`mcp-oauth.js`, wired in
`proxy.js`), so an existing entry needs no edit and an entry nobody signs in to
is never changed. `POST /api/integration/mcp_*/connect/oauth` reads the server's
name from OpenCode's integration and then takes one of these paths:

| Situation | What happens |
| --- | --- |
| `oauth: false`, a local server, or a server with no config entry here | Forwarded untouched. |
| `redirect_uri` or `callback_port` written by a person | Forwarded untouched, whatever the origin and whatever OpenCode runs. It is that person's route. |
| OpenCode on another machine, nothing configured or a generated redirect | Started on OpenCode's own redirect, unbound and with the config unchanged, for the user to paste. |
| Relay client, nothing configured | Started on OpenCode's own redirect, unbound, for the user to paste. |
| Either of the two above, OpenCode without `paste` | The attempt is cancelled and the start answers 400 naming the problem, before consent. |
| Browser on loopback, nothing generated | Forwarded untouched, so CIMD and the ephemeral listener stay. This includes an SSH-forwarded address. |
| Browser on another machine over plain http, nothing generated | Started on OpenCode's own redirect, unbound and with the config unchanged, for the user to paste. OpenCode without `paste` gets the generated redirect of the next row instead, which works with a provider that accepts http. |
| Browser on another machine over https | `oauth.redirect_uri` becomes `<origin>/api/mcp/oauth/<name>/callback` and `oauth.callback_port` a free loopback port. The attempt is then bound. |
| Generated redirect already in place, any browser | The attempt is bound, so a loopback or relay browser follows the address generated last. |

Same-machine is decided from the address OpenChamber connects to: loopback or
one of this machine's interface addresses. A hostname that resolves here counts
as another machine, because the mistake then is a clear error and the other way
round is a callback sent to the wrong listener.

A plain-http origin on another machine gets no generated redirect. The MCP
authorization spec allows http redirects only on loopback, and Linear rejects
`http://192.168.x.x/...` at client registration, before consent. OpenCode's
own redirect is loopback, which those providers accept, so the browser lands
on a page that does not open and the user pastes its address. A redirect
generated earlier for that entry stays bound, as for the relay.

The relay is detected by `x-openchamber-relay-connection`, which the dispatcher
sets on every request it forwards. Its requests arrive with a loopback `host`,
so the origin alone would read as a local browser. The relay cannot give the
provider an address that reaches a NAT-hidden server, so a relay sign-in ends
with a paste.

### Why a pasted address and not a refusal where the redirect cannot return

Refusing before consent was the only honest answer while OpenCode could take
nothing but its listener's redirect: a started sign-in would wait for a
callback that never comes. Since 2.2.6 OpenCode validates a pasted redirect
address against the attempt's state, so these starts go through and the
waiting sign-in shows a paste field. The start checks `paste` on the attempt
OpenCode returns, which keeps the refusal for an older OpenCode without a
version probe. The automatic routes stay where they work, because they ask
the user for nothing. The callback route's error page tells the user to paste
its address, since a generated redirect that outlived its OpenCode lands
there.

**Ownership.** `mcp-oauth-assignments.json` in the data directory records each
generated redirect by port. Only an entry whose `redirect_uri` and
`callback_port` match a record is ours to move; path equality proves nothing,
since a reverse proxy can use the same path. The record is written before the
config, so a failed config write leaves a reserved port and never a generated
entry that reads as a person's. An unreadable file fails the sign-in. Records of
deleted servers stay and only reserve their ports.

**Ports.** Preparation runs one at a time in this process, and a new port
excludes every record in the store, in any project, the ports of the entries
visible from this folder, and those of live attempts. A generated port that a
listener or another entry holds at the next sign-in is replaced, which is the
recovery from a collision; a person's port is never replaced. Two OpenChamber
servers over one data directory are not coordinated beyond that bind check.

**A save during preparation.** Preparation rests on the entry the plan read. A
save that lands while a sign-in waits in the queue or allocates a port sends it
back to planning, so a custom redirect saved at that moment stays and the
sign-in goes to the proxy. After 3 rounds the start answers 503. The last check
and both writes run with no await between them.

**The directory.** The route reads the folder by OpenCode's rule: the
`location[directory]` query, then the `x-opencode-directory` header decoded once.
The SDK sends that header encoded with no marker, so it is decoded before
`resolveProjectDirectory` and encoded exactly once for upstream. A named folder
that does not resolve is refused, because global config would answer for it.

**Picking up the write.** OpenCode applies config through its file watcher. The
authorization URL OpenCode returns names the redirect it really uses, so an
attempt on another redirect is cancelled and started again for up to 8 seconds,
then the start answers 503. Each stale start can register a client with the
provider, so the wait between starts doubles.

**The callback.** `GET /api/mcp/oauth/:name/callback` is open without a session.
The state value in OpenCode's authorization URL binds an in-memory attempt to its
server, port, path, and expiry. Only a live state for that server reaches the
loopback listener, once. A missing, wrong, expired, cancelled or replayed state
gets a 400 with no loopback request, so an outside caller cannot fail the
legitimate attempt through OpenCode's own state check. The route reads neither
the current project nor config, so a client that changes project during consent
does not affect it. It forwards only the query keys an OAuth redirect carries,
and it does not follow a redirect from the listener. A restart of OpenChamber
ends the bound attempts, and their callbacks are refused.

A second start for the same server cancels the first attempt, because a fixed
port holds one listener.

**Costs of a generated redirect.**

- Setting `oauth.redirect_uri` turns off OpenCode's Client ID Metadata Document
  path. The provider must support dynamic client registration or have this URI
  pre-registered. This lasts after returning to localhost, because the entry
  keeps the generated redirect.
- OpenCode reuses a client registered by an earlier login, and that client's
  registered redirect is the old one. A provider that compares redirects exactly
  rejects the first sign-in after a move until the saved connection is removed.
- A UI save rebuilds the `oauth` block from what the page loaded, so a page left
  open can drop the generated fields. The next sign-in writes them again.

### v1 read fallback policy

Readers accept the v2 spelling first and fall back to the v1 spelling, because
v2 itself still decodes the legacy keys and users will have mixed files for a
while. When both exist for the same name, v2 wins — the precedence OpenCode's
normalizer applies.

| Entity | v2 | v1 still read |
|---|---|---|
| Agents | `agents` | `agent` |
| Commands | `commands` | `command` |
| Providers | `providers` | `provider` |
| MCP servers | `mcp.servers` | `mcp.<name>` (each file normalized on its own, then OpenCode's order: folder files from `getFolderConfigPaths` > custom > user; a raw merge would let a user-file `mcp.servers.<name>` shadow a project-file `mcp.<name>` override) |
| Plugins | `plugins` | `plugin` (including `[spec, options]` tuples) |
| Permissions | `permissions` rule array | `permission` map, `tools` map |

Writers emit v2 only. **Files are never moved.** Updating an entity that lives
in a v1 file rewrites it at its own path in v2 shape, and a v1 JSON entry moves
to the v2 section key inside the same file — unrelated v1 siblings are left
alone. Every mutation response reports the `path` that changed.

Two consequences worth knowing:

- An agent markdown file may not mix native and legacy frontmatter keys. One
  legacy key routes the whole file through OpenCode's v1 decoder
  (`config/plugin/agent.ts`), which would silently drop a `permissions` array.
  `fromAgentEntity` therefore emits native keys only.
- Migrating a v1 provider entry drops the fields v2 accepts but ignores
  (model `reasoning`, `attachment`, non-`deprecated` `status`, and unknown
  custom keys). That is the documented native conversion, not data loss through
  a bug. v1 model `interleaved` becomes `compatibility.reasoningField` the way
  OpenCode's own migration does; the v2-only provider `canonical` and model
  `compatibility` fields pass through every edit untouched.
- A v1 agent `color` may be a theme name (`primary`); v2 decodes only
  `#rrggbb` and OpenCode's migration maps anything else to `#aaaaaa`.
  `toAgentEntity` applies the same mapping so a rewritten file stays decodable.

### Why local plugin registry checks use the resolved path

A relative plugin spec is relative to the config file that declares it, so
checking it against the selected project reports a valid plugin as missing.
Local entries already carry `resolvedPath` from their declaring config, and the
shared UI asks the registry about that path. The route also resolves a relative
spec from its configured entry when a caller sends the spec as written, because
another client may not have the entry metadata. A spec not found in a config,
such as one being typed into the add dialog, keeps the request directory as its
base. Results stay keyed by the queried spec, so asking by spec still gives one
answer for a spec declared in two config files; asking by `resolvedPath` keeps
those cards separate.

### Plugin specs written by the plugins page

A plugin entry is written only when OpenCode 2 can load its spec
(`loadable-plugin-spec.js`, used by `plugins.js` and the VS Code bridge's
`opencodeConfig.ts`). The accepted forms follow OpenCode's own install check
(`Npm.isInstallablePackage` in `packages/util/src/npm.ts`): an npm name with
an optional version, tag or range, a Git spec (`github:owner/repo`,
`git+https://…`, `git+ssh://…#ref`, `git@host:owner/repo.git`, `owner/repo`),
a local path, or a control entry. Anything else is refused with `UNLOADABLE_SPEC`, which the route
answers as 400 with `code`, and the add dialog shows under the field. An
existing entry keeps its spec when only its options change, so a config that
already holds an unloadable spec stays editable.

#### Switching a plugin off

The switch is OpenChamber's, not OpenCode's: it keeps its state in
`<data-dir>/plugin-switches.json` and never writes a new switch into the user's
config. The managed OpenCode OpenChamber starts reads the denials from its own
config layer, so a plain `opencode` process, the TUI or an external server is
unaffected.

The resource is what OpenCode's plugin loader checks: for a package or Git entry
the spec up to its last `@` (`leakshield`, `@acme/plugin`,
`git+ssh://git@github.com/acme/plugin.git#plugin`), and the absolute path for a
local plugin file or package directory. The managed layer carries:

```jsonc
{ "policies": [{ "action": "integration.use", "resource": "plugin:leakshield", "effect": "deny" }] }
```

OpenCode drops a denied plugin however it was configured, so the entry and its
options stay where the user put them while the plugin does not load in
OpenChamber. The switch is OpenChamber-wide: the store keys only by resource, so
switching off a project-scope entry denies that plugin in every project the
managed OpenCode serves, and the page says so. A `file://` spec is matched by OpenCode as the path it
names, so the deny carries that path; any other `file:` spelling names nothing
OpenCode loads and gets no switch. Statements require OpenCode 2.0.29 or newer,
where `policies` is a top-level key.

The switch reads and writes the store, not a config file, so a rule the user
wrote is never removed; when one already denies the entry the page shows the
switch as blocked. A runtime OpenChamber did not start (`isExternalOpenCode`,
`OPENCODE_SKIP_START`) has no managed layer to apply the switch, so the plugin
routes report `unavailable` and refuse a change with `SWITCH_UNAVAILABLE`. When
the user owns `OPENCODE_CONFIG`, the managed runtime can only merge the policies
into `OPENCODE_CONFIG_CONTENT`, which the child reads at launch; the route answers
`requiresManualRestart`, and so does a rewrite that fails after the store write,
because the store is the durable state.

An unreadable store reports every switch `unreadable`. Every whole read of the
store is copied to `plugin-switches.json.last-good` beside it, and `denials()`
falls back to that copy, with a warning naming the store's path. A rewrite and a
fresh launch, after a restart too, keep the plugins as they last were, and the
page explains the switches stay put until the file is fixed or deleted.

### Why a broken store keeps the applied denials and does not stop the launch

Stopping OpenCode over one OpenChamber file took the whole app down for a plugin
setting. An empty list would load every plugin the user switched off. The managed
config file lives in a folder of the running server and goes with it, so the copy
sits beside the store, in the data folder. Without a copy there is no earlier
state, and the launch starts without denials.

OpenCode decides by the earliest-loaded config with a matching statement, so a
`plugin.use` allow that loads ahead of the denial beats it. The managed file loads
right after the global config files, and `OPENCODE_CONFIG_CONTENT` after every
file. `isPluginDenialOverridden` applies that order to the files OpenChamber can
read: the row reports `overridden`, and switching it off is refused with
`SWITCH_OVERRIDDEN` and writes nothing. Turning a stored switch back on stays
allowed. System and Console policies are outside those files; the page catches
them through `/api/config` (`packages/ui/src/components/sections/DOCUMENTATION.md`).

The switch is disabled until the policy read succeeds, and stays disabled when
the read fails: from the client, a denied plugin and an enabled one look the
same. Listing reads every config file OpenCode reads (both global files,
`OPENCODE_CONFIG`, and the folder configs above the project) and never creates
`.opencode`, so opening Settings in a project without a config, or in a
read-only checkout, still lists every plugin.

The VS Code extension applies the same rule from its own store and managed layer
in extension storage, through the same `plugin-switches.js` helpers; an external
OpenCode server (`openchamber.apiUrl`) reports every switch as unavailable.

#### Why rewrite a plain `https://` repository address and not refuse it

npm reads `https://github.com/owner/repo.git` as a Git repository, but
OpenCode 2.0.32 resolves it as a folder named after the URL and fails on every
start (measured: "Cannot find module '<cwd>/https:/github.com/…/server'").
The same repository as `git+https://…` installs and loads. The rewrite only
adds `git+`, and only for an address that names a repository without doubt: a
repository on GitHub, GitLab or Bitbucket, or any address ending in `.git`. A
page inside a repository (`/tree/main`) is refused, since the branch in its
path would be lost.

### Canonical entity shapes

One shape per entity, shared by the web routes and the VS Code bridge. The
conversions live in `config-v2.js`; `packages/vscode/src/opencode-config-v2.ts`
re-exports that module so both runtimes write identical files.

```jsonc
// PermissionRule — ordered array, last match wins.
// Actions: shell, subagent, edit, read, grep, glob, patch, webfetch, websearch,
// skill, question, external_directory, provider.use, "*"
{ "action": "shell", "resource": "git push *", "effect": "ask" }  // effect: allow | deny | ask

// AgentEntity
{
  "system": "Review for correctness.",   // markdown body for .md agents
  "description": "Reviewer",
  "model": "anthropic/claude-sonnet-4-5#high",
  "mode": "primary",                     // primary | subagent | all
  "hidden": false,
  "color": "#aabbcc",
  "steps": 12,
  "disabled": false,
  "request": { "headers": {}, "body": { "temperature": 0.4, "top_p": 0.9 } },
  "permissions": [ /* PermissionRule */ ]
}

// CommandEntity
{
  "template": "Review the current changes.",  // markdown body for .md commands
  "description": "Review",
  "agent": "reviewer",
  "model": "anthropic/claude-sonnet-4-5#high",
  "subagent": true
}

// McpEntity — `type` is required; v2 drops a v1 entry that only had `enabled`
{ "type": "local", "command": ["npx", "@playwright/mcp"], "cwd": "…",
  "environment": {}, "disabled": false, "codemode": true,
  "timeout": { "startup": 0, "catalog": 30000, "execution": 30000 } }
{ "type": "remote", "url": "https://mcp.example.com", "headers": {},
  "oauth": { "client_id": "…", "client_secret": "…", "scope": "…",
             "callback_port": 4242, "redirect_uri": "…" },
  "disabled": false, "timeout": { "catalog": 30000, "execution": 30000 } }

// ProviderEntity
{
  "canonical": "openai",                 // v2-only: built-in provider this entry inherits from
  "name": "Campus LLM",
  "package": "aisdk:@ai-sdk/openai-compatible",
  "env": ["CAMPUS_KEY"],
  "settings": { "baseURL": "https://llm.example.edu/v1" },
  "headers": {}, "body": {},
  "models": {
    "fast-model": {
      "modelID": "fast-model", "name": "Fast", "family": "…", "package": "aisdk:…",
      "compatibility": { "reasoningField": "reasoning_content", "requireReasoning": true, "maxTokensField": "max_tokens" },
      "settings": {}, "headers": {}, "body": {},
      "capabilities": { "tools": true, "input": ["text","image"], "output": ["text"] },
      "variants": [{ "id": "high", "settings": { "reasoningEffort": "high" } }],
      "cost": { "input": 1, "output": 2, "cache": { "read": 0.1, "write": 0.2 } },
      "limit": { "context": 200000, "output": 32000 },
      "disabled": false
    }
  }
}

// PluginEntity — serialized as a bare string when there are no options
{ "package": "./plugin/local.ts", "options": { "enabled": true } }
```

`model` is always the joined string `providerID/modelID#variant`. Split it with
`parseModelSelection(model)` → `{ providerID, modelID, variant? }` and join it
back with `formatModelSelection(selection)`. Both are exported from
`config-v2.js`.

### Request and response JSON per route

`GET /api/config/agents/:name` — metadata about where the agent is defined.
```jsonc
{
  "name": "reviewer",
  "scope": "project",              // project | user | null
  "isBuiltIn": false,
  "sources": {
    "md":   { "exists": true, "path": "…/.opencode/agent/reviewer.md", "scope": "project",
              "legacy": true,      // file uses v1-only frontmatter
              "fields": ["description", "model", "permissions"] },
    "json": { "exists": false, "path": "…/opencode.json", "scope": null,
              "sectionKey": null,  // "agents" or "agent" when the entry exists
              "legacy": false, "fields": [] },
    "projectMd": { "exists": true,  "path": "…" },
    "userMd":    { "exists": false, "path": "…" }
  }
}
```

`GET /api/config/agents/:name/config` — the canonical entity.
```jsonc
{
  "source": "md",                  // md | json | none
  "scope": "project",
  "path": "…/.opencode/agent/reviewer.md",
  "legacy": true,
  "config": { /* AgentEntity */ },
  "revision": "…",                 // identifies this exact definition; "none" without one
  "builtInMode": "subagent"        // only when just a built-in agent is underneath
}
```

`GET /api/config/agents/:name/permissions` — what applies to this agent.
```jsonc
{
  "global":    [ /* PermissionRule, from config `tools` + `permission` + `permissions` */ ],
  "agent":     [ /* PermissionRule, the agent's own rules */ ],
  "effective": [ { "action": "edit", "resource": "*", "effect": "allow", "source": "global" },
                 { "action": "edit", "resource": "*", "effect": "deny",  "source": "agent" } ],
  "source": "md",
  "path": "…",
  "revision": "…"
}
```
`effective` is in evaluation order: global rules first, agent rules last. Last
match wins, so a later rule overrides an earlier one.

`POST /api/config/agents/:name` — body is an `AgentEntity` plus
`scope: "user" | "project"`. Answers
`{ success: true, message, scope, path }`.

`PATCH /api/config/agents/:name` — body is a partial `AgentEntity`. `null`
removes a field, an omitted field is left alone. An optional `removeIfEmpty:
true` removes the override file or JSON entry when the update clears its last
field and `overrideRevision` is the revision on disk; otherwise the route
answers 409 with `conflict: true` and changes nothing. `permission` (a v1 map) and `prompt` (the v1 name for `system`) are still
accepted and translated. Answers
`{ success: true, message, source, scope, path, revision }`; `revision` is null
when the write did not start from `overrideRevision`.

`DELETE /api/config/agents/:name` — optional body `{ scope }`. Answers
`{ success: true, message }`.

`GET /api/config/commands/:name` — same `sources` envelope as agents.
`GET /api/config/commands/:name/config` — `{ source, scope, path, legacy, config }`
with a `CommandEntity`.
`GET /api/config/command-configs?name=a&name=b` — `{ commands: [{ name, entry }] }`,
each `entry` what the route above answers for that name. The client lists a
folder's commands with it in one request: read one by one they cost a round
trip each, which over the relay was a second for a dozen. Names pass the same
path check as `:name`; one unsafe name refuses the request, and an entry that
cannot be read is left out.
`POST` / `PATCH` / `DELETE /api/config/commands/:name` mirror the agent routes;
`subtask` is accepted as the v1 name for `subagent`.

`GET /api/config/mcp` — array of `McpEntity` extended with
`{ name, scope, sectionKey, legacy }`. Servers come from the global files,
`OPENCODE_CONFIG`, and every folder file OpenCode reads for the project,
parent folders included. `scope` is `project` only for the project folder's
own files; a parent folder's server reads as `user`. `PATCH` and `DELETE`
write the file whose definition OpenCode uses, a parent folder's file
included; a broken folder file is skipped, a broken global or custom file
fails the request.
`GET /api/config/mcp/:name` — one such entry, or 404.
`POST` / `PATCH` / `DELETE /api/config/mcp/:name` — body is an `McpEntity`
(plus `scope` on create). Answers `{ success: true, message, path }`.

`GET /api/mcp/oauth/:name/callback` — the provider's redirect target, open
without a UI session. A state value bound to a live attempt forwards `code`,
`state`, `error`, `error_description`, `error_uri` and `iss` to that attempt's
loopback listener and relays its status and body; anything else answers 400
without a loopback request. It answers 502 when the listener is gone. See
"Remote MCP OAuth".

`PUT /api/provider` — body accepts either spelling: v2 `{ package, settings,
headers }` or v1 `{ npm, options }`. The stored entry is always a
`ProviderEntity` under `providers`. Answers `{ providerId, path, config }`.
`GET /api/provider/:providerId/source` reports which layers define it.

## Public exports (config-entity-routes.js)
- `registerConfigEntityRoutes(app, dependencies)`: registers configuration entity routes:
  - Agents: `/api/config/agents/:name`, `/api/config/agents/:name/config`, `/api/config/agents/:name/permissions`
  - Commands: `/api/config/commands/:name` and `/api/config/commands/:name/config`
  - MCP servers: `/api/config/mcp` and `/api/config/mcp/:name`
  - Snippets: `/api/config/snippets`, `/api/config/snippets/:name`, and `/api/config/snippets/expand`
- Snippet writes keep every trigger unique. A new snippet, or a rename, under a name or alias another snippet already answers to fails with 409 and writes nothing, so a second file never shadows the first. `PATCH /api/config/snippets/:name` renames with `name` and moves between the global and project folder with `scope`; the file is renamed in place (copied and removed across volumes), and a case-only rename is a rename of the same file. `POST /api/config/snippets/expand` expands a prompt from `text`, or with `content` previews an unsaved snippet body exactly as `#name` would send it once saved. The VS Code extension host (`packages/vscode/src/opencodeConfig.ts`) carries the same rules, and its webview answers a taken name with 409 too.
- Agent/command/MCP write routes persist config to disk and return plain success. OpenCode 2 watches those files and rebuilds the affected entity itself, so there is nothing left to apply.

## Public exports (mcp-oauth.js)
- `createMcpOAuthSignIn(dependencies)`: the sign-in state for one server process. `registerCallbackRoute(app)` registers the public callback, and `registerStartRoutes(app, { readBody })` the start and cancel interception in front of the generic proxy.
- `registerAccountActivation(app)` (proxy dependency): registers the interception of OpenCode's credential activation at the same spot, after the readiness hold (`readiness-hold.ts`), so account switches from clients run in limit failover's account queue (`../guests/DOCUMENTATION.md`, *Why the server answers OpenCode's own activation route*).
- `isSameMachineUrl(url, addresses?)`: whether an OpenCode address is this machine.

## Public exports (config-mutation-response.js)
- `buildAppliedResponse(message, details?)`: success payload for a config mutation that is already live (`{ success: true, message }`, no restart flags). `details` carries the file the write landed in (`{ path, scope, source }`) so the caller can name the config file that changed, including a v1 file rewritten in place in v2 shape.
- `buildExternalManualRestartResponse(message)`: success payload when OpenCode is an external process and the operator must restart it manually (`requiresManualRestart: true`).

## Public exports (auth-state-runtime.js)
- `createOpenCodeAuthStateRuntime(dependencies)`: creates runtime for managed OpenCode auth password state and request headers.
- Returned API:
  - `getOpenCodeAuthHeaders()`
  - `isOpenCodeConnectionSecure()`
  - `ensureLocalOpenCodeServerPassword(options?)`

## Public exports (opencode-resolution-runtime.js)
- `createOpenCodeResolutionRuntime(dependencies)`: creates runtime for OpenCode binary/source snapshot resolution.
- Returned API:
  - `getOpenCodeResolutionSnapshot(settings)`: returns configured/resolved OpenCode binary details plus effective managed-launch fields (`launchBinary`, `launchArgs`, `launchWrapperType`) when applicable.

## Public exports (skills.ts)
- `getSkillSources(skillName, workingDirectory, discoveredSkill?)`: returns the skill's Markdown metadata and instructions, source paths and scopes, and supporting files, for the skill detail and file routes. The list route does not call it.

## Public exports (skill-routes.ts)
- `registerSkillRoutes(app, dependencies)`: registers skills-related routes:
  - Skills config CRUD and metadata under `/api/config/skills*`
  - `DELETE /api/config/skills/:name` removes every copy of the name, in the project and the user's skill folders. With `scope` (`user`|`project`) and `source` (`opencode`|`claude`|`agents`) in the query it removes only the copy there and fails when that copy is missing; the integrations catalog uninstalls this way so it never removes a same-named skill the user keeps elsewhere
  - Skill rename via `PATCH /api/config/skills/:name` with `{ renameTo }` (directory rename preserves `SKILL.md` body and supporting files; restricted to managed skill roots under `.opencode/skills|skill`, `.claude/skills`, and `.agents/skills`)
  - Skill list responses include authoritative `renamable` derived from the same managed-root policy used by rename
  - An OpenCode built-in skill (path `/builtin/<id>.md`, or `skill://<id>/SKILL.md` from 2.2.7) has no file: it is listed with the path `<built-in>`, and its detail returns the text OpenCode sent as read-only instructions. The VS Code bridge (`bridge-settings-runtime.ts`) applies the same rule
  - `GET /api/config/skills` answers one light row per skill: `id` (built-in skills), `name`, `path`, `scope`, `source`, `description`, `renamable`, and `sources.md.description`, a copy of the description for clients that read it there, such as a mobile app older than the server. Bodies, source probes and supporting files come from `GET /api/config/skills/:name`
  - The list waits for OpenCode at most a second once anything is known (`skill-list-read.ts`). A late or failed read answers with the disk scan plus what OpenCode last listed beyond it. It sets `openCodeSkillsUnavailable` when OpenCode failed or its last answer for the directory is over a minute old, so the client neither caches that list as fresh nor reads an absent skill as removed
  - `modelSkillIds` in the list reader's result names the skills OpenCode advertises to the model, read only from OpenCode's own answer: the listed rows also include skills found on disk alone, which cannot say what the model is told
  - Recursive skill walks and markdown reads use `fs.promises`. Discovery still uses synchronous config and root checks.
  - Create, edit and rename run one at a time per process, so an existence check cannot go stale before its own write; create also writes `SKILL.md` with `wx` and reports an existing file as "already exists" instead of overwriting it
  - `disableModelInvocation` (detail `sources.md`, create/update body) is "run only when called": it writes both `disable-model-invocation: true` and `metadata.opencode/autoinvoke: false` so every supported OpenCode 2.x and Claude Code honour it, reads back the way OpenCode resolves the pair (`opencode/autoinvoke` wins), and clearing it removes both keys while keeping other `metadata`. The VS Code runtime mirrors this in `opencodeConfig.ts`
  - `PUT /api/config/skill-switch` with `{ id, enabled, scope }` turns a skill off or back on for agents through `skill-switch.js`. Off writes one exact `skill.use` deny for `<id>` into the top-level `policies` of the skill's own scope (`getJsonWriteTarget`, so `OPENCODE_CONFIG` when set), unless that file's last exact statement for the id is already a deny: OpenCode applies the last matching statement, so a deny followed by an exact allow gets a new deny after it; on removes the exact deny for the id, as `skill.use` `<id>` or the legacy `integration.use` `skill:<id>` an older OpenChamber wrote, in `policies` and the deprecated `experimental.policies`, from every config file OpenCode reads for the directory, skipping files it cannot parse. Wildcards, allows and other statements are never touched. The answer lists the files it changed. The pure edit is `writeSkillDisabled` in `config-v2.js`, shared with the VS Code bridge (`api:config/skill-switch`). OpenCode watches these files, so nothing restarts
  - Skills catalog listing/source pagination, scan, and install routes
  - Supporting skill file read/write/delete routes
  - Directory resolution prefers an explicit request directory, then soft-falls
    back to the active project / `lastDirectory` so repository-local
    `.agents/skills` and `.opencode/skills` remain discoverable when the client
    omits `directory`. Requests without any project still list user-scoped skills.

Catalog cache reads establish the object container. The route still checks
metadata fields individually and passes cached skill fields through as read.
For supporting-file routes Express can supply a wildcard as an array. It is
converted to the same string the URL decoder received in JavaScript.

### Why the skill list is light and does not wait for OpenCode

The composer reads the list on every `$`, so the list carries the picker's fields only: 0.1 MB for 300 skills. Carrying each skill's body and per-skill source probes, which no list reader uses, makes it 7.9 MB. Waiting for OpenCode's own list on every request holds the picker for up to 8 seconds and then answers without the skills only OpenCode knows.

The disk scan is fresh on every request. OpenCode adds what the scan cannot find: built-in and MCP skills, and skills from paths only OpenCode's own config names, such as the ones OpenChamber and extensions ship. `skill-list-read.ts` remembers those rows per directory, without bodies, and a directory never read before starts from the user-level rows of the latest answer, because each new chat is a new directory. With something remembered, the list waits one second for OpenCode and then answers from memory; the late answer still updates the memory for the next request. An answer from memory counts as complete while OpenCode is only late and its last answer for that directory is under a minute old, so a machine where OpenCode always takes seconds still gets complete lists. Otherwise, and whenever OpenCode failed, it is marked `openCodeSkillsUnavailable`. With nothing remembered, which is the first list after the server starts, it waits for OpenCode. Before it asks OpenCode, the read waits for the directory's plugins (`waitForLocationPlugins`): a directory OpenCode has not started yet answers an empty skill list, then its built-ins, then the rest, and an early answer would both show a short list and overwrite the memory with it. A remembered file skill is listed only while its file exists.

Caching the whole list across requests was rejected: it would need invalidation for skill files edited outside OpenChamber, while the scan of a few hundred skills takes tens of milliseconds.

Skill detail keeps YAML `name` and `description` as read. Discovery still
requires a string name. Writes preserve YAML values and let the Markdown
writer interpolate the instruction body. Supporting file paths require
strings; file data can also be a Node array-buffer view.

## Public exports (proxy.js)
- `registerOpenCodeProxy(app, dependencies)`: registers OpenCode proxy routes and middleware.
- Owns:
  - SSE forwarders: `GET /api/global/event`, `GET /api/event`
    - Downstream heartbeats keep clients and intermediaries alive, while a separate upstream-only stall watchdog closes the downstream response when OpenCode stops producing bytes so clients reconnect instead of trusting synthetic heartbeats indefinitely. Each watchdog reset uses the current load-aware timeout, matching the shared event transport.
  - Session message forwarder: `POST /api/session/:sessionId/message`
  - Session list and detail: `GET /api/session`, `GET /api/session/:sessionID`
    - Both are sanitized to an allowlist of `SessionInfo` fields, then get the entries of `lib/openchamber-sessions/archive-store.js` folded in (archive state OpenChamber kept before OpenCode held it, until the migration pushes it, see `session-archive.js`), plus any `metadata` entry `lib/openchamber-sessions/session-metadata-store.js` has not migrated from the legacy file yet, plus the unread baseline (`lib/openchamber-sessions/unread-baseline.js`): a turn that ended before it is served with `time.viewed` up to its `time.idle`, so sessions that finished before OpenChamber read OpenCode's unread state do not all show as unread. An unknown answer from any of them leaves the upstream record untouched rather than reporting a session as un-archived, dropping its metadata, or marking turns seen.
  - Shelled message pages: `GET /api/session/:sessionID/message` with `x-openchamber-part-shells: v1[,<tool>…]` returns the page with finished tool results replaced by an `openchamberContentShell` metadata marker and with fields no client reads dropped (`message-shells.ts`); a result that was an OpenChamber tool envelope, from the tool itself or from an `execute` script, keeps `{ ok, action }` in the marker for the collapsed row. A successful `workflow.run` or `image.generate` envelope stays whole: the chat draws the run's card and the images from that result, and a shelled one left only the tool row after a reload. With or without the header the proxy adds the lead's published answers beside the steps on that page, after any cold window cut. `GET /api/session/:sessionID/message/:messageID` serves published answers by ID and never shells tool calls. `/health` and `/api/version` list `api.message-part-shells.v1` so clients send the header only to servers that honour it.
  - File changes and subagent calls stay whole even with a provider namespace or numeric suffix. An edit's output can be the only copy of its diff. Explicit names in the header still match exactly. Only an integer `native.exit` survives from a tool's native fields.
  - `api.cold-message-window.v1` reads the requested newest-first page of 200 records once. It keeps at least 100 records and the tenth newest prompt's synthetic context, marks deliberate cuts with `openchamberColdWindow: true`, and returns the continuation from the last retained record. Cursor reads are not trimmed.
  - Upstream bound for the session routes: `GET /api/session`, `GET /api/session/:sessionID` and the shelled `GET /api/session/:sessionID/message` read OpenCode with the generic proxy's deadline (`SESSION_UPSTREAM_TIMEOUT_MS` overrides it in tests) and cancel that read when the client hangs up. Cancelling on hang-up is what stops abandoned reads from piling up when the UI retries; a budget shorter than the UI's own 30s wait would turn a slow but working session open into a retry loop of 504s. The budget starts before the path canonicalization, so a client that leaves during that wait cancels the read too. A read that ran out of time answers `504 OpenCode upstream timed out`, the same answer the generic proxy gives; a client that hung up gets nothing, because there is nobody left to answer. These routes read OpenCode themselves instead of reaching the generic proxy, so they apply its deadline explicitly.
  - Upstream paths are the request paths. OpenCode 2.x serves everything under `/api/*` itself, so the mount prefix Express strips is put back instead of being rewritten away.
  - There is no interactive OAuth forwarder any more: v2 connects providers through `/api/integration/*`, whose OAuth steps return immediately and are polled, so no route needs a longer deadline than the ordinary one.
  - Generic `/api/*` forwarding with hop-by-hop header filtering
  - Session list forwarding on every platform, preserving V2 query filters and pagination cursors. Global reads use OpenCode's cross-directory list rather than merging per-project pages on Windows.
  - OpenCode readiness gate for proxied `/api` requests
  - Worktree checkout gate before directory-scoped upstream reads and writes
  - Folder trust gate (`../opencode-trust`): a request for a folder whose OpenCode configuration runs code answers 403 `opencode_trust_required` until the user trusts it, and `GET`/`POST /api/opencode/trust` serve the prompt. Registered ahead of the readiness hold, since the answer needs no running OpenCode. A session move names its destination in the body, which reaches the proxy unread; the gate parses that body (`express.json`, 64 KB) and `replayParsedBody` sends it upstream.

Git bootstrap must reach `git-ready` before OpenCode can cache a new worktree's
project identity or config. Setup scripts may still be running; the optional UI
setup wait remains separate. A timed-out checkout returns 503 without
forwarding. A failed checkout returns 503 to every request that would start
the folder's OpenCode location; the reads OpenCode answers without one
(`isGlobalRead` in `../opencode-trust`, which the trust gate also uses: the
session list, session and message reads, events) pass, so the worktree's
sessions stay listed while the user repairs it. Mutations stay closed:
moving a session starts both its source and destination locations. The gate
checks the destination from the body (`readMoveDestination` in
`../opencode-trust`) and reads the session's current folder fresh, so moves
into or out of a failed checkout remain closed. A repair that completes the
checkout (`onCheckoutHydrated`) evicts the folder's locations before the record
turns ready, so OpenCode opens the repaired folder afresh. The shared draft
creator keeps the project directory selected until creation returns, because
preview paths have no bootstrap state. A directory with no bootstrap state was
never populated by this server and passes at once. A folder that no longer
exists never holds the gate either: a cached failure answers only while one
`lstat` still finds the folder. The gate
reads memory (`getWorktreeBootstrapGateStatus` in `../git/service.js`): the
durable bootstrap store takes a cross-process file lock per read, which must not
sit on every proxied request. The first request for a folder in each server
process loads that folder's saved record once, so a checkout that failed before
a restart is refused from the first request; concurrent first requests share
the one read. A store that cannot be read leaves the folder to memory, since
failing closed there would close every folder.

This server gate covers web, Electron, hosted mobile, and Capacitor connections.
The VS Code extension owns its separate Git and proxy implementation.

### Why directory normalization preserves unsafe header values

Marked directory headers decode before worktree and folder-trust checks only when Node's `http.validateHeaderValue` accepts the result. Values Node cannot carry stay encoded with their `uri` marker for OpenCode, while the guards read the decoded folder separately. Malformed escapes keep their raw value and lose the marker, matching the existing fallback and allowing trust checks for literal-percent folder names. The generic proxy must not decode again or remove a retained marker.

### Why a failed checkout stays closed to OpenCode

Forwarding every request for a failed checkout was weighed and rejected: the
first location-scoped request would let OpenCode cache the half-populated
folder's project identity and config, and sessions created after a repair
would keep them. Keeping only location-starting requests out leaves the
recovery path (session list, binding reads, Download again, archive) working
without that risk.

### Why the proxy drops browser fetch metadata and not adds origins to OpenCode's CORS list

Since 2.2.6 OpenCode answers 403 to an `/api` request whose `Sec-Fetch-Site`
is `cross-site` or `same-site` unless its `Origin` is on OpenCode's CORS list.
Packaged clients reach this server cross-site (`openchamber-ui://app`,
`capacitor://localhost`, `https://localhost`), so every proxied call failed.
OpenChamber vets its own clients before proxying, and to OpenCode the request
comes from this server, so both forwarding paths drop `sec-fetch-*`
(`proxy-headers.js`). Passing `--cors` for each packaged origin was weighed and
rejected: it fails for an external OpenCode OpenChamber does not launch.

### Why the proxy deadline is configurable

Slow gateways can exceed the default 240000 ms deadline. Operators can set
`OPENCHAMBER_PROXY_TIMEOUT_MS` to an integer from `0` to `2147483647`.
Invalid values warn at startup and keep the default. The upper bound prevents
Node socket timers from overflowing to 1 ms; integers also satisfy
`AbortSignal.timeout`. Zero disables the response deadline and proxy socket
timers, allowing unbounded waits while retaining client-disconnect cancellation.
The generic proxy watches response closure before upstream headers arrive and
destroys abandoned outgoing requests even after the incoming body is complete.
That listener is removed when the outgoing request closes.
Other client and upstream timeouts, SSE watchdogs, and readiness deadlines
remain unchanged. Web, Electron's server, hosted mobile, and Capacitor use this
setting; VS Code's separate extension bridge does not.

## Public exports (watcher.js)
- `createOpenCodeWatcherRuntime(dependencies)`: creates global event watcher runtime backed by the shared upstream SSE reader.
- Returned API:
  - `start()`
  - `stop()`
- Behavior:
  - Waits for OpenCode readiness before attaching the watcher. Calling `stop()` while readiness is pending cancels that startup immediately without subscribing, starting the hub/reader, or delivering events when readiness later settles; concurrent `start()` calls share the active startup, failed readiness clears state for retry, and a later `start()` after `stop()` starts a fresh lifecycle.
  - Event, status, and deferred `onConnect` callbacks check that their lifecycle generation is still active before running, so events emitted after `stop()` or mid-fanout are dropped.
  - In production wiring, subscribes to the shared global message-stream hub instead of opening its own `/api/event` connection.
  - Can still create its own `/api/event` reader when no shared hub is provided, which keeps module tests and isolated reuse simple.
  - Reuses event-stream parsing, `Last-Event-ID`, stall timeout, and reconnect behavior.
  - Translates each v2 wire event through `lib/event-stream/translate-v2.js` before handing it to notification/session side effects, so those consumers keep speaking the server's own event vocabulary.
  - Calls `onPayload(payload, { spaceId })`: `spaceId` is the isolated space an event came from, `null` for the host's own. A space's session exists only in the OpenCode inside that space, so a consumer that reads a session must read it there.
  - Calls the optional `onConnect()` on each connect of the stream, and once at start when the shared hub is already connected. `index.js` reads OpenCode's running list there and hands it to `adoptRunningSessions`. A failure is logged and does not touch the stream.
  - Calls the optional `onDisconnect()` on every stream loss (a disconnect or a stream error), so a consumer that must not act on a stale picture, such as chat-directory cleanup, can stop until the next connect.
  - Calls the optional `onWirePayload(payload, { spaceId })` with each untranslated wire payload before translation, for consumers that need events the translation drops.

## Storage and configuration
- Provider auth: read from the running OpenCode over `GET /api/credential` (2.0.20+); OpenCode 2.x owns credentials.
- Session archive state: on OpenCode's record (`PATCH /api/session/{id}` with `archived`) through `lib/openchamber-sessions/session-archive.js`. Since 2.2 that PATCH writes the record without building the session's location, so it works for a session whose directory is gone and starts no MCP servers. `sessions-archive.json` under the OpenChamber data dir only drains: it holds entries written before 2.1, and for sessions of deleted directories before 2.2, until the migration after OpenCode starts pushes them; archiving or restoring a session drops its entry.
- Unread baseline: `sessions-unread.json` (`{ since }`) under the OpenChamber data dir, created once on the first start that reads it and never replaced; an unreadable file is left alone and the proxy serves records as they are. The VS Code extension reads and creates the same file.
- Turn length: `lib/openchamber-sessions/turn-duration.js` watches the translated event stream and, when a top-level session's turn ends, writes `openchamber.turn = { endedAt, durationMs }` into its metadata, both in OpenCode's event time. Only a turn seen from its first busy event is recorded; starts are in memory and a stream reconnect forgets them, since it may have hidden an end. The UI shows the length while the session is unread.
- Session metadata (goal progress, the assist recap, the obligatory-context cursor, pinned notes) lives on the OpenCode session record, written with `PATCH /api/session/{id}`. OpenCode 2.0.15 added metadata writes through this API; `compatibility.js` enforces a minimum of 2.2.4. OpenCode replaces the whole object, so `sessionMetadataStore.setSessionMetadata` reads the record, applies the JSON Merge Patch and writes the result, one write per session at a time; a record that cannot be read stops the write. Since 2.2 the write also works for a session whose folder is gone. Every reader and writer (routes, goal loop, session assist, session knowledge, obligatory context, notifications) goes through `sessionMetadataStore.get` / `setSessionMetadata`. Older OpenChamber versions kept this state in `sessions-metadata.json` under the data dir. Its entries are the newest metadata their sessions have: the proxy lays them over OpenCode's records (`stored-session-state.ts`, which also shows a permission mode still saved in settings on a session without one, `../permission-auto-accept/DOCUMENTATION.md`) and a session's next write pushes its entry (a failed write keeps it for the next one). Nothing pushes them on start: a metadata write stamps the session's `time.updated` (`../openchamber-sessions/DOCUMENTATION.md`). The emptied file is renamed to `sessions-metadata.json.migrated`. Archive changes run one at a time per session, so the archive migration sweep cannot overwrite a user's newer archive or unarchive.
- User config: `<config dir>/opencode.json(c)` where the config dir is `OPENCODE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode`. The v1 `config.json` is not read.
- Project config: `<workingDirectory>/.opencode/opencode.json(c)` first, else `<workingDirectory>/opencode.json(c)`.
- Custom config: `OPENCODE_CONFIG` env var path.
- Origins (`../security/request-security.js`): CORS with credentials and socket upgrades trust the request's own host, `publicOrigin`, and the packaged clients (`openchamber-ui://app`, `capacitor://localhost`, `https://localhost`). Any other loopback port is trusted only on a development server (`OPENCHAMBER_ELECTRON_DEV=1` or `OPENCHAMBER_ALLOW_DEV_ORIGINS=1`, which the dev scripts set). Without a UI password a socket that names an `Origin` must still come from one of these (`isPasswordlessSocketOriginAllowed`): nothing else would stop a website open in the user's browser from reaching the terminal on the loopback port. Clients that send no `Origin` are not pages and pass.
- Rate limit config: `OPENCHAMBER_RATE_LIMIT_MAX_ATTEMPTS`, `OPENCHAMBER_RATE_LIMIT_NO_IP_MAX_ATTEMPTS` env vars. Login and tunnel-connect limits key on the client that `../security/client-address.ts` resolves: `X-Forwarded-For` counts only through loopback peers and addresses in `OPENCHAMBER_TRUSTED_PROXIES` (comma-separated addresses or CIDR ranges); relay-dispatched sign-ins share one bucket. They do not use `req.ip`: `server/runtime.ts` sets `trust proxy` to loopback, link-local and private ranges, which would let a LAN peer open a fresh bucket per attempt.

## Notes for contributors
- This module serves as foundation for OpenCode-related server utilities.
- Route ownership moved to module-level `routes.js`; `index.js` wires dependencies only.
- All file writes include automatic backup before modification.
- Config merging follows priority: custom > project > user.
- UI auth uses scrypt for password hashing with constant-time comparison.
- Tunnel auth treats `host.docker.internal` as local-only when the socket remote IP is private/loopback.

The behavior `GET /api/behavior/agents-md` response includes `path`, the effective
server-side filename, whether or not the file exists. Settings displays this
path without deriving a directory from the browser environment. A `PUT` may send
`expectedContent` (the content the editor loaded, `null` for no file); when the
file on disk no longer matches, the write is refused with `409` and code
`AGENTS_MD_CONFLICT` instead of overwriting an edit made elsewhere.

## Managed OpenCode config layer (managed-config-file.js)

OpenChamber injects its own OpenCode plugins through a file it owns rather than
through the process environment, because an environment variable cannot change
under a running child.

- Contract: the managed child gets `OPENCODE_CONFIG=<data-dir>/run/instances/<instance-id>/opencode.managed.json`.
  Each server writes the file and the agent-tool plugin in its own folder
  (`instance-dir.js`): several servers can share one data dir, and with shared
  paths each overwrote the other's files, so an agent saw tools from one server
  while its calls went to another (#4470). On start a server removes the
  folders of servers whose pid is gone; a live server's folder is never touched.
  The pid check assumes every server on the data dir runs in one PID
  namespace: two containers sharing a data dir through a bind mount see each
  other's pids as gone, so a starting server can remove a live peer's folder,
  and that peer's OpenCode loses its managed tools until the next settings
  write or restart.
  The old shared `<data-dir>/agent-tool/` and `<data-dir>/opencode.managed.json`
  stay on disk on purpose: an older OpenChamber running on the same data dir
  still reads and writes them, so deleting them as stale breaks that server's
  agent tools.
  The file's `plugins` list is `-opencode.browser` first, then the absolute
  directory of every OpenChamber plugin currently switched on, then the plugin
  entries of active extensions (`contributes.opencodePlugin`, listed by
  `guests/agent-context.ts` `pluginEntries` as either a directory path string
  or `{ package, options }` when effective plugin options are non-empty):
  OpenCode loads in list order, so an extension never shadows a managed tool,
  and `isDeepStrictEqual` on `writtenExtensionPlugins` schedules the reload
  touch whenever an extension's options change. OpenCode's
  built-in browser tools need OpenCode's own desktop app to attach a browser;
  OpenChamber does not, so they would always fail with `browser.disconnected`
  and steer agents away from `openchamber_web`. A project config listing
  `opencode.browser` re-enables it. `-opencode.tool.codemode-agents` always
  follows: OpenCode 2.4.3's `agent()` and `llm()` in Code Mode (behind its
  `codemode_agents` flag) start agents from a script, a second way to fan work
  out beside `openchamber_workflow` that OpenChamber does not show or approve.
  An OpenCode without that plugin ignores the entry. While `openchamber_image` is on,
  `-opencode.tool.image-generate` follows it: OpenCode's own opt-in image tool
  would give the agent a second image tool on a model the user did not pick
  in Settings. While `openchamber_schedule` or the `openchamber` tool is on,
  `-opencode.tool.automation` is in the list too: OpenCode's opt-in automations
  (2.3.1) would be a second scheduler that OpenChamber's Scheduled tasks do not
  show, and a second way for an agent to wake its own session that skips
  `wait.start` (`../extension-waits`): such a wake writes into the session past
  OpenChamber's delivery, and the composer shows no wait with a Stop. An agent
  that had both tools set its overnight wakes as automations. Only the tool
  goes: script waits run on OpenCode's automation engine over HTTP, which stays.
  The fallback path merges the same entries. Its layer sits above the user's
  global `opencode.json` and below their project config.
- A session title model picked in Settings is the file's `agents.title.model`
  (`../small-model/DOCUMENTATION.md`, *Session title model*). The fallback path
  below leaves it out, and the Settings row says so.
- `OPENCODE_CONFIG_CONTENT` is passed through untouched, so whatever the user
  put there still applies.
- `OPENCHAMBER_AGENT_TOOL_URL` and a fresh `OPENCHAMBER_AGENT_TOOL_TOKEN` are
  always in the child environment, including while every managed tool is off —
  a tool switched on later then reaches a process that can already call back.
- `persistSettings` rewrites the file (temp + rename) whenever
  `agentControlToolEnabled`, `agentScheduleToolEnabled`, `agentWebToolEnabled`, `agentMemoryToolEnabled`,
  `agentKnowledgeToolEnabled`, `agentNotifyToolEnabled`, `agentRenderToolEnabled`, `agentSecretToolEnabled`, `agentUsageToolEnabled`, `agentTerminalToolEnabled`, `agentActionsToolEnabled` or `agentWorkflowToolEnabled` changes, and the guest change listener rewrites it after an extension is installed, approved, paused, resumed, updated or removed. Plugin directories are written before the
  file names them, and a disabled plugin is removed from the list. OpenCode
  reloads within a couple of seconds; no restart is involved. Writes run one at
  a time: the catalog is read before the file is written, so two refreshes
  could land in read order and bring back the folder of an extension that
  was just paused; a refresh requested during a write runs the whole
  read-then-write once more instead, so the file always ends with the newest
  catalog (`refreshManagedConfigFile` and `buildManagedChildEnv` share that
  runner). A policy change while the app runs also rewrites it
  (`watchEnterprisePolicy` in `../enterprise-mode.js`, started by `index.js`):
  without that, a folder the policy now refuses would stay loaded until the
  next catalog event. A folder listed here and in the user's global config at
  once is loaded once by OpenCode 2.2.5 (checked live), so nothing is filtered.
- A changed extension plugin list schedules one file touch after 5 seconds to
  recover a missed watcher notification (file delivery only). So does an
  extension's plugin options save (`refreshManagedConfigFile({ pluginOptions:
  true })`): a new secret value changes a file the config references, not the
  list. A newer list replaces the pending touch. When the list is already loaded, OpenCode
  rereads the unchanged file without reloading plugins or restarting any
  location. The touch and the list it compares against belong to the
  directory the write went to: after adoption that is the adopted OpenCode's
  original config, which its watcher still follows, and the unused new
  instance's file is never touched. Adoption carries over the baseline the
  config comparison saw (the comparison runs between config writes). When a
  refresh wrote the unused instance directory after that comparison, adoption
  rewrites the adopted config, and that write schedules the touch. A pending
  touch is dropped when the target moves (adoption, a new child start) and
  as soon as shutdown begins, before any cleanup step.
- Fallback: when the user's own environment already sets `OPENCODE_CONFIG`,
  OpenChamber does not take it over. It merges its plugin directories, the
  extensions' plugin folders among them, into `OPENCODE_CONFIG_CONTENT`
  instead, which is fixed until OpenCode restarts: an extension change needs an
  OpenCode restart to take effect there. A managed-tool toggle does not, since
  a refresh still writes the changed plugin files OpenCode watches, one write at a
  time with the start's own. The extension
  card then says so and offers "Add to global config" (`guests/DOCUMENTATION.md`),
  which writes the folder into the user's global `opencode.json(c)` through
  `plugins.js` `addGlobalPluginEntry`; OpenCode watches that file, so the
  plugin loads without a restart, in every OpenCode on the machine.
- An external OpenCode (connected by URL, not spawned) reads neither the file
  nor the content; `refreshManagedConfigFile` still writes the file, which is
  harmless. The card's delivery state (`guests/opencode-plugin.js`) tells the
  user, and the same button is the way in.

### Why the shared service is replaced when it is older than the installed CLI

With the shared service setting on, `shared-service.ts` reads the version of
the OpenCode CLI on disk and passes `Service.ensure` a predicate that accepts
a running service of that version or newer. `opencode update` swaps the binary
but leaves the running `serve --service` on the old version, so reusing any
service it finds kept OpenChamber on the old OpenCode until the user stopped
the daemon by hand, while the About page and the update toast asked for a
restart that did nothing. OpenCode's own TUI and desktop replace the service on
a version mismatch the same way, and the replacement hands persistent terminals
and open turns to the new process. A newer service is kept so OpenChamber never
downgrades what other clients run. Only release versions are compared: preview
builds such as `0.0.0-next-10` do not order as semver, so a preview on either
side is never replaced. The
version probe and the service command both go through the managed launch
resolver, so a Windows `opencode.cmd` shim becomes the native executable: the
client spawns the service without a shell, and a service stopped for
replacement could not be started again from a shim. When
the CLI version cannot be read, in enterprise mode, or when a failed switch to
the managed server rolls back to the shared one, OpenChamber never restarts
the registered service: it reuses it when its version is supported (see the
next entry).

The same replacement makes the update toast work in shared mode. The upgrade
capability reports `supported` while OpenChamber is connected through the
shared service and outside enterprise mode, `/api/opencode/upgrade` runs
`opencode upgrade` with the CLI that launches the service, and the toast's
Reload goes through `restartOpenCode`, whose reconnect replaces the now older
service. A config reload that replaced the service answers `requiresReload`, so
the UI refreshes; one that reused it still asks the user to restart the
connected server, because the running service has not reread its config. The
CLI upgrade skips the Windows stop-and-start step: OpenChamber cannot stop a
service it shares, and OpenCode's own upgrade keeps `serve --service` alive
while it replaces the executable.

The lifecycle's `restartOpenCode` answers whether the restart it performed or
joined replaced the service; `refreshOpenCodeAfterConfigChange` is the only
consumer, and the server's own `restartOpenCode` export stays `Promise<void>`.
One restart owns the slot at a time. A caller that waited on a bootstrap retry
or another restart checks the slot again before claiming it: a plain reload
joins the restart that got there first, and a `whileStopped` caller waits and
runs its task in a restart of its own, also when that restart moves from the
managed server to the shared service: the task then runs after the managed
server stops. A flag shared across restarts was
rejected because an overlapping restart could overwrite another call's answer.

### Why an unsupported shared service is left alone and not replaced

Before OpenChamber attaches to a shared service, `shared-service.ts` reads the
service's version (from `/api/info`, or from the legacy `/global/health` that a
1.x daemon answers on) and applies `isSupportedOpenCodeVersion`, the same check
readiness runs. A service that fails it (another app's preview
build such as `0.0.0-dev-1383`, which registers in the standard `service.json`,
or a 1.x daemon) throws `UnsupportedSharedServiceError`; the lifecycle logs it
and starts the managed OpenCode at startup and on every restart, with the
setting still on, so a later restart attaches again once a supported service is
registered. Attaching first and letting readiness reject it left the app on an
error screen that no binary path could fix. Replacing the service with the
installed CLI was rejected: it stops a daemon another app started and runs its
sessions on a different OpenCode build. A version that cannot be read is
attached as before and left to the readiness check.

VS Code reuses `sharedOpenCodeServiceEnvironment` to remove the same instance
credentials and config overrides from its detached daemon launch. It owns its
own lifecycle and does not call the web server's service replacement code.

### Shell descriptions (`shell-description-plugin.ts`)

OpenCode's shell tool has no field for what a command does, so this always-on
plugin adds an optional `description` to its input and asks the model for it in
the user's language. The text travels in the saved tool call; the UI shows it on
shell rows and in the background commands strip.

- The plugin extends the tool's own Effect schema through `mapFields`, reusing
  the optional string of `workdir`: a plugin folder has no dependencies to build
  a schema with. `execute` stays untouched, because OpenCode replaces the tool's
  durable phases as soon as a plugin wraps it.
- It must never cost a command. A tool whose schema it cannot extend stays as it
  was, and an `execute.before` hook drops a `description` that is not text, which
  would otherwise fail the call's validation. OpenCode reads the shell's inputs by
  name, so the field reaches neither the command nor a permission rule.
- Code Mode has its own shell input schema, which stays without the field.
- Free Zen models need OpenCode's original shell input. Adding `description`
  alone made DeepSeek V4.1 Flash Free return HTTP 429 `FreeUsageLimitError`
  in both the official CLI and the bundled server. The hooks in
  `MODEL_REQUEST_HOOKS` (`context`, `compaction` and `generate`) remove only
  our field from OpenCode's per-request copy, using the title plugin's price
  check. A model switch leaves the registered tool intact.
- Managed OpenCode loads it as its own plugin folder, the external bridge calls
  the same helpers while it is active, and the VS Code extension writes the folder
  into its managed config (`packages/vscode/src/plugin-switches.ts`).

### Why the free Zen shell cleanup runs on every model request hook and not only on `context`

A compaction request sent our `description` to the free Zen gateway and got the
same 429 as a turn. A cleanup on `context` alone fixed turns and left
compaction failing on a free model. The `compaction` and `generate` drafts
expose the same `tools` shape as `context`, so the cleanup registers on every
hook in `MODEL_REQUEST_HOOKS`, as the other plugins that edit the tool list do.

### External local OpenCode plugin bridge (`external-plugin-bridge.ts`)

When OpenChamber connects to an externally started local OpenCode server (such
as `opencode serve --service` or an enterprise-managed local daemon), OpenChamber
does not spawn OpenCode and cannot pass `OPENCODE_CONFIG` or callback env vars.

- **Ownership:** `external-plugin-bridge.ts` materializes one stable plugin
  folder at `<dataDir>/plugins/openchamber/` combining OpenChamber's agent tools,
  limit-failover `retry` hook, `prompt`/compaction hooks, the
  `permission.evaluate` hook, `session-title` transforms and the shell `description` input, plus an atomic `<dataDir>/runtime-bridge.json` file (mode `0600`)
  holding `{ version, pid, instance, url, token, failoverEnabled, tools }`.
  `instance` is the start identity of `pid` (`readProcessInstance` in
  `../scheduled-tasks/process-instance.ts`).
- **Invariants:**
  - The external plugin stays completely dormant (`ctx.tool.transform`,
    `ctx.agent.transform`, and hooks are no-ops) whenever
    `OPENCHAMBER_AGENT_TOOL_URL` is set in the OpenCode process env (managed
    child), when `runtime-bridge.json` is absent, when the recorded `pid` is
    not alive, or when that `pid` no longer has the recorded `instance`. The
    plugin computes the identity itself, when it first sees a bridge file and
    once a minute while it is active; a file without `instance` or an identity
    it cannot read is judged by the pid alone.
  - The bridge file belongs to the OpenChamber whose `pid` still has the
    recorded `instance`. A starting server leaves such a file alone, so two
    running OpenChambers on one data folder do not take it from each other,
    and replaces any other: a dead pid, a pid the OS gave to another process,
    or a file without `instance`. An identity that cannot be read counts as
    live: when the owner could not record its own (`instance: null`), a live
    pid keeps the file, and so does an owner whose pid cannot be inspected.
  - While active, `ctx.tool.transform` registers enabled OpenChamber tools and
    removes replaced built-in OpenCode tools (`browser.*`,
    `generate_image` (`experimental_image_generate` before 2.4), `automation_*`, `opencode_worktree_create`,
    `opencode_models`) dynamically without writing `-opencode.*` entries into
    the user's global `opencode.json`.
  - Watching `<dataDir>` for `runtime-bridge.json` changes and checking `pid`
    liveness refreshes the tools when OpenChamber starts, updates tool
    settings, or exits: a registration that returns `dispose` is unregistered
    and the transform is registered again with `ctx.tool.transform`;
    `ctx.tool.reload()` is the fallback when the host returns no disposable
    registration. Skills, commands and agents reload through their own
    `reload()` when they change, so built-in OpenCode tools and native session
    titles return when OpenChamber closes.
  - OpenChamber never silently edits the user's global `opencode.json`:
    `GET/POST/DELETE /api/config/external-opencode-plugin(/global-config)` and
    `ExternalOpenCodePluginBanner` in Settings let the user explicitly add or
    remove the plugin path or copy it for enterprise-managed configs. The entry
    goes into `opencode.json`, or into an `opencode.jsonc` beside it when only
    that file already lists plugins, so the user's list stays in one file.
  - Each location's plugin registers the `openchamber` RPC with one method,
    `prove`: given a nonce it answers the HMAC-SHA256 of it under the bridge
    token, and an empty proof while no bridge is live.
    `isBridgePluginLoaded` asks it before a session is told about the tools
    (`../session-knowledge/DOCUMENTATION.md`, *Whether the agent has the
    tools*); the token never leaves the plugin.
  - `GET /api/config/external-opencode-plugin?directory=` answers the same
    check as `loadedInDirectory` (null when not asked or unknown), so the
    Settings banner can say when the config lists the plugin but OpenCode has
    not loaded it for the open project, and offers nothing when OpenCode loaded
    it without an entry in the global config (its `plugins/` folder, a project
    config). The check runs whether or not the global config lists the plugin,
    since the plugin answers wherever OpenCode found it. The UI passes the
    directory the user works in and nothing else, since every check starts
    that location; the route waits out a worktree removal in progress there
    first, as the proxy does. The banner reads the registration without a
    directory first and the folder check second, so a cold location never
    holds back Remove or Copy path for a registered plugin; without an entry
    the Add offer waits for the folder check, because it decides whether there
    is anything to add. It reads both again when the window regains focus.
  - Adding or removing the entry answers 409 `config-read-only` with the file's
    `path` when `writeConfig` refuses a config it may not write, so the toast
    names that file.
- **Why one bridge file + dynamic `tools.remove` instead of per-message metadata
  isolation:** Filtering per turn via message metadata breaks Code Mode catalog
  hiding and requires tagging every background prompt sender. Treating the
  external local OpenCode as shared while OpenChamber is running and restoring
  native behavior as soon as OpenChamber exits keeps the contract simple and
  reliable.
- **Why a start identity next to the pid and not a refresh time like the relay
  host claim:** a refresh time needs the owner to rewrite or touch the file
  every few seconds, and after a laptop wakes the file looks stale until the
  next refresh, which would unload the tools in the middle of a turn. The bridge
  file is written on start and on settings changes only, so it carries what
  cannot go stale: which process wrote it. The plugin repeats the identity
  format of `process-instance.ts` in its own source, because it runs inside
  OpenCode; a change to that format needs a new field, since a plugin already
  loaded in a running OpenCode keeps comparing the old one.

### Session title prompt

OpenCode names a new session with its hidden `title` agent. Its built-in prompt
keeps file names and issue numbers and tends to restate the request, so the
first title often reads like a summary of the prompt and gets cut off in the
sidebar. `session-title-plugin.ts` replaces that agent's `system` prompt with
the folder-label style the UI's own regeneration uses
(`packages/ui/src/lib/sessionTitle.ts`). The two prompts change together
unless a decision below says why one differs.

- The plugin is listed on every managed launch, with no setting. A registered
  external local OpenCode plugin bridge (`external-plugin-bridge.ts`) applies
  the same title hook while it is active, that is while OpenChamber runs and
  the bridge file points at it. The VS Code extension's own OpenCode launch and
  an external OpenCode without the bridge get no title plugin from
  OpenChamber, so they keep OpenCode's prompt.
- An `agents.title.system` the user set, in global or project config or an
  agent file, still wins. OpenCode activates configured plugins after its
  built-in agents and before its config agents, so the config writes the
  prompt after this plugin.
- For a free Zen title model, the hook restores OpenCode's original system
  prompt and adds OpenChamber's style as a user text part. Zen's free tier
  answers no title to a replaced system prompt, and does with the original
  prompt and the same style in the input (checked on 2.2.7; on 2.3.0 with
  `big-pickle` and `deepseek-v4.1-flash-free`; on 2.3.2 with `big-pickle` in
  the app). This applies only when the request still carries OpenChamber's
  prompt; a user-configured prompt stays untouched.
- A free Zen model is an `opencode` model that OpenCode's catalog
  (`ctx.model.list()`) prices at zero in every price tier. The name alone is not
  enough: `big-pickle` is free without a `-free` suffix, and matching the suffix
  left its sessions untitled. When the catalog gives no price (a failed read,
  or a model the list leaves out), the `-free` suffix decides, so those models
  keep their titles.
- OpenCode titles from the first user message's text only. Context the user
  attached (a file comment, a browser annotation, PR checks) is admitted as
  synthetic messages right before that message (`sendMessage` in
  `packages/ui/src/lib/opencode/client.ts`), so a session started with context
  and no words was titled "Empty message". The plugin's `title` hook reads the
  session context, and when the first user message is shorter than 20
  characters it adds the synthetic messages admitted before it, at most 2000
  characters, as a second text part of the title request's user message. A
  first message that already names the topic gets the request unchanged. A
  failed context read leaves the request as OpenCode built it.

#### Why an agent transform and not the `session.title` hook for the prompt

The hook runs after config is applied, so an unconditional replacement would
overwrite a user's own `agents.title.system`. The agent transform leaves that
choice on top. The free-model exception compares the request with the exact
OpenChamber prompt before moving the style to the input; other requests retain
the transform's system prompt.

#### Why the attached context goes to the title model and not into `result`

The hook could set `result` and skip the model, for example by naming the
session after the comment's file. The model names the topic in the user's
language and the folder-label style the prompt sets; a title built from the
context's first line would read like a path or a quote. The context joins the
same user message as a text part, because some providers reject two user
messages in a row. The part only says the context came with the first message
and gives no naming instruction: OpenCode's regeneration of a titled session
sends the original request with the recent conversation, and an instruction to
name the session after the context pulled that title back to the old topic.

#### Why the prompt pins the title language and carries a non-English example

The title runs on a small model, which follows the example language more
reliably than an abstract instruction. The examples were mostly English with
one Ukrainian, and a Chinese first message still produced English titles (drift
varied per request on the same input). The prompt now states that only the
user's message decides the language and adds a Chinese example, the same
pinning idiom `packages/ui/src/lib/smallModel.ts` uses for its notes.

#### Why the language rule says when a path's words count

A first message of one English word and a path, such as
`Read ~/.config/openchamber/projects/<id>/plans/<plan>.md`, often got a Chinese
title on GitHub Copilot's `gpt-6-luna`, taken from the Chinese example about a
project's plans (#7225). The prompt now tells the model that the words inside
a path or file name count only when the message has no other words, with three
examples: an English word before a path, a Chinese word before a path, and a
path alone. This is an instruction, not a guarantee: it asks the model to take
the language of the words around a path, and the language of the path's words
when the message is only a path.

The rule was measured on `gpt-6-luna` through a managed OpenCode 2.3.1, with
English, Chinese and Ukrainian words before plan paths, paths alone, and plain
sentences (#7227). There, an English example of a command and a path also
fixed the English messages, but it pulled a Ukrainian word before an English
path toward English about one time in ten. A rule without the path-alone
example fixed them too, but a message that was only an English path then got
a Chinese title about one time in fifteen; that is why the path-alone example
stays. The free Zen title models, where the plugin moves the prompt
into the user turn, were not measured. The Chinese example stays, because
without it a Chinese first message got English titles (#5654).

The Rename with AI prompt (`packages/ui/src/lib/sessionTitle.ts`) keeps its
own rule, because it names the session from finished turns rather than from
the first message alone. With a `Read <path>` turn and an English reply it gave
English titles in 40 of 40 runs on `gpt-6-luna` and `gemini-3.8-flash`, a
Chinese current title included.

#### Why the prompt is short and every example fits four words

The title runs on a small model that imitates the example shape more than a
rule buried in a long prompt. A five-word Ukrainian example modelled the wrong
length, and "Статус бага режиму плану OpenChamber" came back at five words
even though the prompt said two to four. Its fifth word was the name of the
project the session worked in, which the session list already shows, so the
prompt tells the model to leave that name out. The prompt is now a short rule
list, every example output fits the limit, one example drops the project name
from a long question, and the last line aims at two or three words. The
title model usually runs without reasoning and writes the title in one pass, so
the prompt never asks it to count or trim what it wrote.

The small model still sometimes returns five words on a long first message; the
word limit is a prompt instruction, not a code cap. Only a post-processing cap
or a stronger title model would make it exact, and both are product decisions.

The embedded server controller exposes `getManagedOpenCodePreflight()` for
desktop bootstrap. It shares the lifecycle's current CLI validation promise,
including while validation is in flight. It returns false before validation
starts, after failure, during shutdown, or for external OpenCode. Restart clears
the previous result, and readers discard results from a replaced preflight.
This checks CLI compatibility, not server health; the normal startup flow still
owns connection readiness. Explicit user compatibility checks remain fresh.
