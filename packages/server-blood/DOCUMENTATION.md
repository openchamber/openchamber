# Loopback server

## Develop on Linux x86-64

Run these commands from the repository root. Start with the narrowest test
that observes the change. Pass related targets together. Check the picked
count and use `--engine native` for filesystem, process and FFI behavior.

```sh
bun run test:blood domains/ocreplay/ring_tests.blood domains/oclivemembers/live_tests.blood --engine native
bun run verify:blood unread activity quiet admission
```

`test:blood` runs Blood 0.0.30 directly. Domain paths use
[their own workspace](domains/workspace.blood) so a broken server edit
cannot block them. Keep both locks identical when changing dependencies.
`verify:blood` builds the current server once and runs the named checks
with private profiles and loopback networking. To reuse that same binary
for several checks before the next edit:

```sh
binary=$(bun run build:blood)
cd packages/server-blood
bash process-check.sh "$binary" unread activity quiet admission
```

`bun run dev:blood` starts Vite and the API on every system. On Linux with the
build kit it compiles this checkout, makes a temporary profile and prints a
new password for it. Set `OPENCHAMBER_LOCAL_UI_PASSWORD` to at least 32
bytes to choose the password. `rs` rebuilds from disk and restarts with the
same profile.

Blood does not compile on macOS, Windows or Linux without the kit. There
`bun run dev:blood` runs a prebuilt server: the folder named in
`OPENCHAMBER_HMR_BLOOD`, else the `@openchamber/web-<system>-<cpu>` package
from npm in the version of the checkout or the newest one, else the server
inside the installed OpenChamber app. Without any of them it stops and says
what to install. Changes to the server sources show up only in a Linux
build. This server keeps settings and chats in `~/.config/openchamber-dev`,
because one profile belongs to one running server. Set
`OPENCHAMBER_DATA_DIR` to choose another folder.

For the API alone use `bun run start:blood`. Set `OPENCHAMBER_HMR_API_PORT`
and `OPENCHAMBER_HMR_UI_PORT` separately for concurrent instances. On Linux
`OPENCHAMBER_HMR_BLOOD` selects an unpacked release under `/tmp/opencode`
and skips checkout builds, including on restart.

## Dependencies and cache

Use the [Linux toolchain and offline inputs](distribution/DOCUMENTATION.md).
`BLOOD` selects an absolute compiler path, otherwise `dev.sh` looks in
`~/.local/opt/blood-0.0.30` and then PATH. Set `OC_BLOOD_KIT` to the kit
containing `blood/pkgs` with receipts, `sdk` and `sysroot/usr`. Its default
is `~/.local/share/openchamber-build/linux-x64-v4`. The paired workflow
engine requires Bun 1.4.5 in `~/.local/opt/bun-1.4.5` or PATH and local
psychoscript 0.20.0 and acorn 8.16.0
in `node_modules/.bun` or `BUN_INSTALL_CACHE_DIR`. The latter defaults to
`$XDG_CACHE_HOME/openchamber/bun` when present, then Bun's install cache.
The first build compiles the workflow host, engine, npm owner, Go transport
and Kokoro adapter. The local server defaults to Account off. See
[distribution](distribution/DOCUMENTATION.md) for private Core and static UI builds.

For the isolated Account check, `bun run build:blood --account-loopback`
produces `server-account` alongside the ordinary `server`. Only this image
uses the local issuer at `127.0.0.1:28705`. Pass its path to
`bash packages/server-blood/process-check.sh <server-account> account` with
`OCPROCESS_TEST_BINARY` set to the bundled Core `serve.mjs`. The check
mounts a private home in its network and mount namespaces, starts two
servers and tests admission, sync, conflict resolution and revocation.
Runtime environment variables never select an issuer.

For reviewed SDKs, pass absolute package paths in release order. The same
installer as the release build pins the catalog into `server-guests`. The
ordinary `server` does not use this catalog. From the repository root:

```sh
sdk=$PWD/packages/server-blood-checks/contracts/quiet-panel
binary=$(OC_GUEST_RELEASE_POLICY="$sdk/policy.json" bun run build:blood --guest-packages "$sdk/first" "$sdk/second")
bash packages/server-blood/process-check.sh "$binary" extensions
```

The check installs an offline snapshot by URL and starts both versions of
its service. A private mount blocks the registry rename during the first
update. The check then restarts, retries, approves the added permission,
revokes it during a request, removes the package and checks enterprise mode.

Local managed Core uses a separate Sync lease tied to its private global
config directory and the signed-in profile. It renews on demand, including
on the first sync request after restart. The lease cannot authorize a
supervisor operation or sync credentials. Loss of the account channel
cancels its in-flight requests. Supervised hosts retain their own binding
and consent checks.

`OC_BLOOD_SLOT` is optional. Leave it empty and `dev.sh` takes the first
free slot of `default` and `auto-2` to `auto-8`, and waits while all are
busy. Set it to a name, for example `export OC_BLOOD_SLOT=alice`, and a
busy slot fails at once. Each slot owns stores and outputs under
`${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/blood/<checkout-hash>/<slot>`.
Keep a named slot across edits. Stop its processes before removing that
slot to reclaim space. A new slot starts from a slot that passed a whole
check, also from another checkout of the same user. The donor is not in
use and stays locked while it is seeded. `dev.sh` copies `libexec` and
hardlinks the donor's Blood stores (`tests`, `server-store`, `domains`);
Blood detaches a shared pack before writing it, so the donor stays intact
and the new slot keeps only its own changes. Set `OC_BLOOD_LINKED_SEED=0`
to copy `tests` instead and leave `server-store` and `domains` empty as
before. `tests.checked` holds the compiler identity. Blood compares
content, so a store copied from another path is valid. A slot never waits
for a package build. Blood's package
cache and the Go build cache are shared across slots. With the offline
kit, `dev.sh` seeds packages and provenance receipts in
`${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/blood-cache` and points Blood
there. Blood can skip a group-writable `~/.cache/blood` and look in `/tmp`
for receipts that only exist in the persistent cache.

Until a test store passes one whole check, Blood checks the entire server
again for every added or renamed function, 45 seconds instead of 2.
`dev.sh` runs that check once as a whole and records the compiler identity
in `tests.checked`. Development links use `ld.lld` when it is installed.
`dev.sh` and `parity/daily.sh` preload `nosync.sh`, whose `fsync` and
`fdatasync` do nothing. Development and test runs use it only. Release
builds do not.

`stores.sh` bounds all slots of the machine. `dev.sh` starts it in the
background at most every 10 minutes. It skips slots that are locked or were
taken in the last 15 minutes, and removes:

- slots whose checkout is gone (`openchamber/trees` names the checkout of each store)
- extra slots and slots of another compiler after 2 hours, `default` after a day
- the longest unused extra slots of a checkout above 6 GB
- `tests/k2-tests` of idle slots, up to 2 GB that an edit and one test do not read
- `lab/blood.sh` stores after a day

The newest whole store stays for a week, because new slots start from it. A
new slot runs its own whole check once: a copy does not count as checked.

Before a command, `dev.sh` trims the one store that command uses
(`domains`, `tests` or `server-store`) once it exceeds 2000 MB, down to
1 GiB of objects. A server rebuild after an edit reads about 300 MiB of
them, so repeat runs stay warm. `k2-cache/build` is not counted because
Blood never prunes it. A failed trim prints a warning and the command
still runs. Never run `blood cache prune` against the shared `blood-cache`
while others build.

`domains/http/` contains the MIT-licensed Blood v0.0.30 HTTP package at
`c28f09053cb2fdabfd3bd6ee6aa8222ad3614309` with local router, exchange and
connection changes. It is a fork merged three ways with upstream and keeps
a local `from_fetch_headers`. Both development and release use it directly.
The trie
still rejects invalid encoded final parameters before dispatch. Only GET
skill files opts into the JSON 400. A blank encoded theme ID on DELETE stays
unmatched, but the authenticated head gate can return the web error without
invoking deletion.

### TLS and secrets

Blood's own TLS and `std.crypto` are not audited. The server uses AWS-LC
instead, linked in statically from archives pinned by hash:

- `domains/octls` is the HTTPS client for everything the server asks over the
  network. It is a fork of Blood's `pkg/tls/awslc` with TLS 1.2 added and the
  rules of the old server: no RSA key under 2048 bits, no signature with SHA-1,
  a trusted self-signed certificate is accepted, `NODE_EXTRA_CA_CERTS` adds to
  the certificates of the system. `main` provides it once for the whole
  program. A server that speaks TLS 1.2 with DHE key exchange only cannot be
  reached, because AWS-LC has no DHE.
- `domains/occrypt` holds the same archives and what guards a secret: comparing
  tokens, digests of tokens, HMAC and AES-256-GCM.

`std.crypto.sha256` and `sha1` remain for names of files, cache entries and
revisions. `distribution/sources.sh`, which every release and
`lab/blood.sh` go through, refuses `tls.Unaudited` and the rest of
`std.crypto`. OpenSSL stays for passkeys, browser sessions and libgit2. The Go
parts use the Go library, including every request through a proxy.

`distribution/awslc.sh` puts the archive into the package cache for a build
without network. Otherwise Blood downloads it.

## Running the server

Run the checkout binary or `bin/openchamber-server --port 0` from an
unpacked release with the profile and project below.

Port 0 (the default) asks the OS for a free port. Read the bound URL from stderr.
The listener defaults to IPv4 loopback. `--host`, `--hostname`, `--lan` and
`OPENCHAMBER_HOST` accept a name, an IPv4 or an IPv6 address in the foreground,
in the background and in a saved startup service. Without a UI password any
other address than loopback needs `OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true`.
Machine policy can forbid it. Docker publishing and explicit desktop LAN access
follow the same rule. Desktop accepts a nonblank saved password. Only
the current desktop window can save LAN or password changes, which take effect
after restart. HTTP LAN browsers use an IPv4 address and the bound port. When
Fetch Metadata is absent, session requests need the matching Origin or a
same-origin Referer for reads. Login and logout require Origin.

The Android WebView uses the exact `https://localhost` origin for health,
pairing, device API calls and socket upgrades. It uses a paired bearer or
a short-lived URL grant, never a browser cookie or local owner bearer.
Preflights return the packaged client's fixed header list. Each actual
request still passes Host, route and session checks.
SIGINT and SIGTERM stop acceptance and give
HTTP requests up to two seconds to drain. Event streams do not count: they end
with the last answer, or 500 ms after it when it was a write (`server/stream_ends.blood`).
After an accepted message a proxied stream also waits until it has shown it, up to 1.9 s after the stop began.
A proxied stream ends only after a whole event. If its reader is behind, it gets the
waiting events first, within the same two seconds. Events of folders that are not open
count as waiting too, since others can follow them. The smoke check runs the compiled
binary, calls the UI's startup diagnostics and creates disposable Git and PTY
fixtures. Run `bash process-check.sh /absolute/path/to/binary smoke` from here.

Use `relay` for held SSE and WebSocket deltas or `relay-recover` for
replay through the UI client after a disconnect. `relay-wss` connects two UI
clients and a second server through a local encrypted relay. `control` checks agent
and owner access, including revocation during a paginated read. The
`managed`, `credential`, `prompt`, `move` and `chat` checks also need
`OCPROCESS_TEST_BINARY` set to an absolute OpenCode executable path.
Run `chat` with `CHAT_OUTAGE=1` to kill managed Core mid-reply in Chrome.
The check compares the app's global stream with two folder subscriptions,
waits for heartbeats and continues in the same chat without a reload.

### A profile that stays

The standalone Linux CLI selects `OPENCHAMBER_LOCAL_PERSISTENT=1` unless
given an explicit disposable profile. A direct server launch defaults to
disposable. With persistence enabled the
profile is where web keeps it: `OPENCHAMBER_DATA_DIR`, otherwise
`~/.config/openchamber`. OpenCode runs in the user's own HOME and XDG folders,
so chats, sign-ins and settings are shared with the user's other OpenCode.
`server/durable.blood` holds the rules. A refusal prints a reason and exits 78:

- The profile must belong to the user with mode 0700. No folder on the way may
  be a link, belong to a stranger or be writable by others. Missing folders are
  made with mode 0700. An older web profile with mode 0755 needs `chmod 700`.
- `/tmp`, supervised profiles, external OpenCode and handoff launches are refused.
- Several Blood servers may share a profile, as the open app and `openchamber
  serve` do (`server/places.blood`). The first holds `server.lock` and uses the
  plain names. The next ones hold `server-2.lock`, `server-3.lock` and so on.
  What one process owns has that name in front (`own_name`, `own_path`) or lies
  in the folder `server-2` (`own_root`): the message queue, waits, pages for
  later answers, automatic reviews, results to deliver, its OpenCode and the
  files that name its port. A new file of that kind has to use them too.
  Everything else is shared and read again under a lock before a change.
- Each start joins what servers that are gone left in other places into its own
  files, under their lock and before it reads its queue. State that cannot be
  joined stays where it is and the log names it.
- Squads, results of other machines, memory dreaming and the Relay connection
  must happen once. The server with `leader.lock` does them (`leads`). Another
  one tries the lock every second and goes on when the leader is gone.
  `leader.wake` calls the leader. Workflow runs, recurring tasks and moves of
  chats name the process that works on them, and trigger claims are files.
- A server of a build before places signs no `server.json` and takes no turns,
  so a start beside it is refused with "Another server already uses".
- After an update such a server, or the old web one, may still run. The desktop
  app restarts the ones `openchamber serve` put in the background with its own
  command before it starts (`restartOlderServers`), on their port, in their folder and
  with their password. One in a terminal stays, and the app names it in a dialog. On
  Windows and in an AppImage the app only names them. In a terminal
  `openchamber serve` names the server and `openchamber restart` replaces it.
- A shared file turn covers reading and writing that file. Git, requests and
  waits belong before or after it: another server goes on without the turn after
  five seconds. Only the single use of an extension's refresh token is waited
  for under its own turn.
- On Linux web takes the same exclusive
  `server.lock` with `/usr/bin/flock` when the file exists. Before first use web publishes
  `run/instances/PID-*` and checks again for the lock. Blood checks those
  instances after taking the lock, on macOS and Windows by the start time of
  the process. Older web builds only publish the instance,
  so they must stay stopped while Blood runs.
- An OpenCode that a killed web server left is ended before a new one starts. Web
  writes down its boot and start time in `managed-opencode`. Linux web refuses
  a switch while a process still works in the profile's `opencode` directory.
  Restart Blood to reclaim the child and stop it cleanly before switching.
- The interface comes only from `dist` beside this server's own `libexec`.

- The home holds the chats of every project. This server lists and reads them,
  but changes only chats of its own folder, because OpenCode would run any other
  one with the plugins of a folder nobody checked here. A new chat under a parent
  of another folder is refused too, because OpenCode puts a child beside its parent.
  This rule allows three things for chats of other folders: reading them, marking
  them as viewed and stopping a running turn. None of these starts anything there.
- Private queue state, send receipts, the search index, session warming and
  auto-review are kept per project folder, as `NAME.KEY.json` with `project_key`.
  Until this project has a warming or review file of its own, its rows are read
  from the common file of web, only those that name exactly this folder. The first
  change writes the own file. The common one is never changed, and later changes
  in web do not arrive here.
- `message-queue.json` carries unsent ordinary sessions to web. Before posting,
  Blood moves the entire session to its private checkpoint, including the tail.
  A `.pending` checkpoint records both shared-file digests so an interrupted
  replacement can be resolved before dispatch. A different digest blocks writes.
  An unchanged native entry headed by an unreserved compact can resume its
  tail automatically. Main persists an action ID before compact and drops
  the native entry marker on every write. Other prompts without an upstream
  ID may already have been sent. Blood keeps ordinary ones available for
  manual take with attachments and moves scheduled ones to the scheduler's
  Run now confirmation journal. Neither goes back to a reader that would
  auto-send. A missing directory needs a matching
  live session. Linux can settle one pending keyed reservation from a web build
  with receipts when the exact user message and launch project match.

OpenCode gets the launcher's environment as with web, without `OPENCHAMBER_*` in
any letter case and relative PATH entries. Of `OPENCODE_*` only the user's own
settings pass, such as `OPENCODE_API_KEY` (`DURABLE_OPENCODE` in
`server/durable.blood`). `OPENCODE_CONFIG`, `OPENCODE_CONFIG_DIR`,
`OPENCODE_CONFIG_CONTENT` and `OPENCODE_DB` are named on stderr, because the
project check could not see what they add. Durable Git transfers require
`OPENCHAMBER_LOCAL_GIT_WRITES=1`, `GIT_CONFIG_NOSYSTEM=1` and an exact
`OPENCHAMBER_LOCAL_GIT_LIVE_URL` matching the loopback HTTP remote.
The existing grant requires a clean `HOME` under the checkout and
`XDG_CONFIG_HOME` under the checkout or in the profile. An ordinary
external `HOME` remains ineligible.

### After a killed server

A server that is killed leaves its OpenCode running. The next one on the same
profile, disposable or not, goes on with it: the answer that was being written
continues and nothing is sent again (`server/opencode_left.blood`, Linux only).

- The proof is the random password of that launch. `openchamber-owner.json` in
  the profile's `opencode` folder has its hash, the process has the password in
  its environment. A process number or a port proves nothing.
- It is taken over only if it answers and the launch would be the same now:
  program file, project folder, plugins and switches, saved variables, home,
  XDG folders and proxies. Otherwise it is ended first. A turn it was working on
  stops there, as after any restart of OpenCode.
- The tools of its agents work again without a new session. A call that was cut
  off is reported as unknown and not repeated
  ([private channel](domains/ocinvocation/DOCUMENTATION.md)).
- A process that works in that folder like an OpenCode, or has the history of a
  disposable profile open, and is not proven is left alone. The start is refused
  with code 78 and its number. This includes one left by a version without the
  proof. The user's own OpenCode on a shared home is neither.

### A second project

The launch folder is open by itself. Every other folder needs an answer typed in
a terminal on this machine, with the environment of the server:

```bash
openchamber-server project allow /absolute/folder   # asks, then waits for "yes"
openchamber-server project list
openchamber-server project revoke /absolute/folder
```

`server/project_access.blood` keeps the answers in `project-access.json` of the
profile. Settings, requests and Account never write it. A project row in settings
names a folder and grants nothing. A process of the same user can still write the
file, as it can read the folders themselves.

- A grant names the folder by inode and birth time. A folder that was replaced,
  moved or turned into a link is closed until it is confirmed again. A damaged,
  shared or copied file opens nothing. Folders may not overlap each other, the
  launch folder or the profile.
- A draft in Chats uses a private `chats/YYYY-MM-DD/session-<id>` directory
  under the profile. The server creates it relative to the verified profile
  handle without following links. Only that leaf is a chat workspace. It has
  no project grant, and selecting it does not open its parents or siblings.
  Before the first send the shared root supplies composer defaults and the
  list of managed chats. It never accepts a session or a general file operation.
- Changes need no restart. Requests read the file each time, events follow within
  a quarter of a second. A turn that already runs in a closed folder goes on, but
  nobody sees it here.
- An event goes out in pieces as its reader takes them (`server/stream_pieces.blood`). Until then OpenCode
  is not read further for that reader, and closing a folder drops its waiting events. When the server has
  forgotten the folder of such a chat, only that reader pauses until OpenCode names it. After 5 seconds without
  an answer for one event its stream ends. Each event that has to wait gets its own 5 seconds.
- `PUT /api/config/settings` with an unconfirmed folder answers 403
  `project_confirmation_required` and names the folder. Web accepts any folder.
  `homeDirectory` and `lastDirectory` stay in the local instance settings.
  Neither field grants access.
- The signed-in browser or a paired device addresses project context by project ID. The server
  matches the ID to the launch folder or a live grant and checks the matching
  settings row before reading or writing notes, todos or plans. A second folder
  keeps its own context and receives no Git write grant from the launch folder.
- Commands, MCP status and integrations come from OpenCode in the selected
  confirmed folder. Starting a disabled MCP server requires activation trust.
  Enterprise mode blocks new provider connections, including OAuth completion,
  but permits sign-in to MCP integrations identified by OpenCode.
- `project_route` lists what works in a confirmed folder: chats, session tasks, models, skill lists, trust,
  reading files, search, Git status, diffs and log. The UI sends the first folder
  as `directory` for `/api/git/status/batch` and `/api/git/projects`. Each row
  needs its own confirmed root. A closed folder gets an error in its row.
  `/api/git/project-worktrees` still requires the launch folder.
- In a persistent standalone profile, `project allow` also opens the folder's
  message queue. Each queue keeps its own pending items and receipts across
  restarts. Revocation blocks access and delivery until the folder is confirmed
  again. The supervisor picker confirms metadata only. It cannot grant access
  to sessions or queues.
- Other routes answer 403 `project_route_unavailable`. Terminals, file changes,
  Git writes, schedules and the chat index use the launch folder. Terminals
  do not survive restart.

OpenCode answers for every chat in its database, whatever folder the header names.
For the OpenCode this server started, lists, single chats, writes and events
are therefore checked against the folder of the chat. Chats of a linked worktree
count as its main checkout. `session_directory_not_authorized` means that the chat
belongs elsewhere. An event of a chat with an unknown folder waits until
OpenCode names it. After an error it is asked again in 250 ms, then after pauses that double up to 4 seconds.
So does the first change of a chat after a start, which is not sent before.

- A list reads further pages of OpenCode until it has the rows that were asked for,
  since the chats of closed folders take places in every page.
- A child chat needs the folder of its parent, because OpenCode puts it there.
- `session.deleted` names no folder and OpenCode has no answer for the chat any more.
  For a chat that was never placed the event passes. It holds only the ID.

### Passkeys and browser sessions

`GET /auth/passkey/status` is public after local Host and Origin checks.
Without a UI password it returns disabled without opening either private file.
With browser login configured, `ocpasskey.status_readonly` holds
`.ui-passkeys.lock`, not the profile lock that an archive keeps, while `ocuisecret` reads the existing `jwt-secret` and derives the web
password binding, then counts keys for the request RP. Missing keys mean zero.
An unavailable secret, environment override, invalid store or binding mismatch
returns 503. The endpoint never creates a secret, changes keys or issues a
session. `passkey.mjs` checks restart and recovery with a disposable profile.

The browser uses `/auth/passkey/register/{options,verify}` and
`/auth/passkey/authenticate/{options,verify}`. Each POST requires the exact
local origin and same-origin fetch metadata. Only a current browser session
can register, list, rename or delete credentials. Only registration can
initialize a missing secret. Registration challenges belong to their issuing
session. Authentication creates a session only after a verified assertion
and a successful store write. Never run another writer against this profile.

`POST /auth/logout` clears the current session and its streams and challenges.
`POST /api/auth/reset` rotates the signing secret and clears all keys and
browser sessions. Both require a browser cookie and the same origin. A failed
rotation returns 503. If the commit occurred or its outcome is uncertain, the
controller also revokes all old sessions. An uncertain outcome blocks browser
access until successful recovery. Startup checks the journal under the profile
lock. Reads never repair a pending journal.

`bash verify.sh warming` checks warming. For a Chrome virtual authenticator
in two contexts, set `OC_UI_DIST`, `CHROME_BIN` and `PLAYWRIGHT_MODULE`
and run `bash verify.sh browser-sessions`. The clock and write-failure tests
use `browser-clock.c.in` and `browser-fault.c.in`.
Only the disposable server child loads these test adapters.

### Private page links

Only the managed `openchamber_render` call can prepare a share. A top-level
session supplies recipient names and HTML. The tool result contains labels
and preparation status. The chat card posts the self-contained document and
reads the link and PIN from the session and call it belongs to. Each recipient
gets a separate sealed document. A retry skips recipients already uploaded.

The viewer accepts HTTPS links from the configured relay or the hosted
viewer alias. Enterprise mode accepts only its pinned base. The relay sees
an authentication proof, never the fragment or the PIN. A failed PIN does
not open the local document. Withdrawing an active link requires the relay
to confirm cancellation for that exact ID. This stops new readers but
cannot remove a copy someone already opened.

`process-check.sh <server> pin-pages private-publication` runs both private
flows offline. Set `OC_UI_DIST`, `CHROME_BIN`, `PLAYWRIGHT_MODULE` and
`OCPROCESS_TEST_BINARY`. The test trusts its loopback relay certificate
only in its mount namespace.

### Walkthrough links

The standalone owner manages walkthroughs at `POST /api/openchamber/share-pages/walkthrough`.
This is a read-only document link, independent of Account recipient delivery.
The profile keeps the link key and optional six-digit PIN in
`share-pages/walkthroughs.json`, indexed by the SHA-256 digest of the UI scope.
Every lookup removes expired entries across scopes on disk. Cleanup and writes
lock the same directory and reload the file under lock, outside relay calls.
An update keeps the existing key, access, expiry and relay. A concurrent operation
on the same scope or an old link ID returns 409. An unavailable status does not
erase the last link. A failed create checkpoint triggers a best-effort close.

Blood selects the policy pin before the saved relay and rejects unpinned
enterprise sharing. The native relay transport checks the policy revision
again before sending, signs with the existing relay identity, and sends only
the sealed document and access metadata. The fragment and PIN stay off the
wire. `process-check.sh <server> publication` uses the browser check's private
profile and offline namespace, a local relay and a separate reader context.

### Session warming

The four `/api/session-warming` routes share one `ocwarming.Scoped` owner.
The host verifies the profile and root before restoring state. A foreign
saved directory, even on a disabled row, prevents startup of that owner.
The host checks live session visibility before dispatch, sends requests only
to the configured local OpenCode, and feeds activity and reconnects back into
the owner. Global mode and duration edits share the settings writer lock.
The adapter returns a fixed error on save failure and never exposes a private
configuration path.

### Agent memory

The five `/api/agent-memory` operations share the profile settings lock
with Knowledge summary reads. Each reads a fresh feature setting. Missing
or disabled settings return 404. Unreadable or malformed settings return 503.
Only the owner can read or change memory. Project storage uses the pinned
root's `ocknowledge.project_id`; the caller cannot supply a storage alias.
Global entries belong to the profile and survive a change of root.

Edits, deletions and undo pass directly to `ocmemory.apply`. Memory text
is data. A change emits `openchamber:agent-memory-changed` with the scope
and, for project changes, the project ID. The event carries no entry text.
The `memory-*` scenes in `parity/chat/knowledge/memory.ts` cover the panel
and Knowledge counts after changes, undo and a restart.

### Profile reads and private execution

Only the authenticated owner can read `/api/notifications/channels` and
`/api/usage-history`. The launcher starts with no guest grants and no delivery
transport. Usage reads use the private history file and inclusive date bounds.
The owner's bodyless `POST /api/usage-history/sync` refreshes history for
projects whose canonical paths match the launcher's authorized roots.
Concurrent callers share the refresh. This launcher has no project aliases
or background usage collector.

The private execution registry belongs to one child generation. A trusted
source must supply the live process binding, cancellation and session scope.
The host rechecks them under the registry lock just before projecting model
preferences. The inert fixture exercises this path. The default launcher
does not install a trusted source. HTTP cannot create an invocation.

### Watch and the shared database

The server owns a single `ocorchestrator.Host` per validated profile.
Watch, Lead and Squad have separate lazy connection slots. One mutex
serializes the callbacks. No upstream request runs inside a DB callback.
After the listener drains and workers join, `Host.shutdown` cancels the
deadline before closing the connections. Lead and Squad do not start
schedulers here.

`GET /api/openchamber/sessions/{id}/watch` requires the local owner Bearer,
a trusted directory and a fresh local session. The response is private,
newest first. `watchId`, `cursor` and `limit` are optional. Missing storage
returns an empty page without creating SQLite. Open or query failures
return 503. Tool reads use the opposite order and an exclusive cursor.

### Lead handover

Only a verified tool invocation supplies the assistant anchor. The host
authorizes handover separately as a user command, and review and compaction
as callbacks. They have no HTTP entry point here.

The private driver serializes Lead work and synchronous host requests.
Host callbacks cannot reenter the DB. A shared profile lock spans the
handover, SEND checkpoint and publication metadata changes. On idle and
startup the driver reconciles pending publication anchors before draining
SEND. An unreadable handover baseline stores a time fence. The first
eligible idle replaces that fence after acknowledgement. Lead reports
use `Host.report` to record the fact before Watch admission.

### Managed local Squads

The registered tool on the managed local Core channel uses
`Host.access(.Squad, mode)` and `ocsquad.apply`. Only owner creation
can create the database. Each scheduler pass runs under the profile writer
lock for one owner and root. Reservations from other owners still count
against shared resources. Their messages and tickets stay with their owners.

The private plugin supplies execution frames. The server binds a worker
to its current Core session, tool permissions and pool fence, then checks
the running attempt in the same transaction as the report. It checks placement at
reservation and again at admission. A final report revokes worker access,
but the reservation survives until the matching turn ends. On reconnect
the scheduler reads pending deliveries and running tickets.
An unacknowledged result keeps its delivery ID across restarts.

`local_squad_tick` performs one whole pass in
`server/squad_run.blood`: it attends admitted attempts, continues or starts
reserved ones, reserves more work and delivers notes. It returns
`{again,running,nextDueAt}`. The dispatch loop runs it at startup,
after a change and at `nextDueAt` (Unix milliseconds, null if disarmed).
It also checks for missed changes and restored permissions. The time is
five seconds away while an attempt runs and ten after a refusal. A queue that
waits for the owner has none. Status 403 means that the `scheduler` grant is gone:
it carries no time, and claims stay as they are. `LocalSquad` checks the
live owner's access before each of these `LeadAux` requests:

* `start` with `{id,title,agent,model,directory,readOnly,metadata}` creates the
  chat under that ID and verifies the returned identity, model and permissions.
* `follow` with `{poolId,poolFence}` moves a worker chat to the new claim.
  Return 404 for a deleted chat and 409 for a chat of another Squad.
* `prompt` with `{id,text}` admits the stored assignment. Repeats use the same ID.
* `turn` with `{afterIdleId}` returns the reading that `ocsquad.watch` and
  `ocsquad.observe` need.
* `stop` interrupts the chat and its children and cancels their background work.

As in web, a failed `start` or `follow` ends the attempt with a question to the
owner. Wait up to ten seconds for a starting OpenCode before answering them and
send the reason as a text body. After a timeout or a server error of `prompt` the
next pass repeats the same ID once more, and a restarted scheduler may do so
again. After that, and after any other refusal, Blood reads `turn`: it asks the
owner only when the chat is idle and has no such message, and otherwise keeps
repeating the ID. A failed `turn` or `stop` keeps the claim.
After fifteen silent minutes the owner gets one notice. The same happens when a
Squad has ready tasks and starts none of them for fifteen minutes.

The managed local scheduler requires the private profile, writer lock,
current project, enabled control tool and live owner permissions. The
supervised and remote runtimes cannot use this path.

Run `CHAT_SQUAD=1` with the `chat` process check against a managed build.
The local provider requests a revision through verification. After owner
acceptance a dependent worker reads the second result and asks for a
decision. The owner reads shared facts after a server restart, answers,
reads the final result and closes a partial result. The dependent starts
only after an explicit decision. The owner then stops that worker.
The check also verifies that a worker cannot stop the Squad and a second
lead receives none of its messages.

### Private Team reads

Only a separate user grant can request
`lead.poolDetails` or the private per-task message page. The host checks
the current lead before and after the read, checks the pool owner again
and sends `octeam` JSON verbatim, including UTF-16 preview boundaries.
The session tool `lead.team` reads active Squad summaries and Lead reports
through separate slots of one host. Filter the roster before aggregating
usage. A read does not reconnect the scheduler or claim an attempt.

### Answer and auto-review HTTP

The standalone listener with a managed Core acquires `wait.lock` even when
the guest registry is empty. A configured guest host shares that writer.
One Answer runtime serializes 290 and 292. A local owner can answer
a stored page matching the session, call and pinned directory. The listener
commits the answer, message ID and `deliveryUnknown` together before a single
synthetic POST. It checks session membership again before sending. A lost
acknowledgment permits one exact message lookup, never another POST. An
unconfirmed page stays `undelivered` across restarts.

The local managed plugin registers `openchamber_render` on its private Core
channel. Only a live, admitted invocation can open a page. An `awaitAnswer`
call waits on a private ticket so other tool calls can still use the channel.
The browser can answer by session and call ID but cannot obtain the ticket.
A new Core generation retires all live tickets. `answerLater` uses the stored
page path above. Page updates go to both browser and session tool streams.
HTTP control calls cannot register waits or share pages through this path.
Hub reads require
an authorized named session and cannot access secrets. Oversized requests
receive `Cache-Control: no-store` even when HTTP/1 rejects the body before
the route handler runs.

Routes 295–297 require owner access. The worker checks project scope and
both live review links before creating a run. Only a new owner POST on the
standalone managed listener with `schedule.lock` can activate the timer.
This covers a browser or local owner on that listener, with or without a UI
password. A supervised listener and an external Core only register runs. The
private project file records activation. Older registrations and shared imports stay dormant.

The timer needs a connected feed and checks the pinned project, both live
links, visibility and activity before delivery. Any other active session
delays delivery because the timer cannot inspect unrelated children. A
staged revert, archived session or overlay blocks delivery. It uses the
existing session selection and instructions. It does not change models,
commit reverts, sync knowledge, grant tools or release the message queue.
The checkpoint precedes the first synthetic. Restart reuses its IDs.
DELETE invalidates pending work but cannot retract an admitted request.
The event loop drains committed changes under the pages lock.

### Waits on paired machines

`GET /api/extension-waits` and
`DELETE /api/extension-waits/sessions/:id` with `/nodes/<id>` as the
directory go to that machine. A live hub may call both there and read
`/api/openchamber/events?origin=own`, directly or through Relay. The
directory only selects the machine and is not sent on.

The hub keys each wait's directory and keeps only sessions the machine
speaks for: not one of this host, nor one another connected machine made
or listed. It remembers its own session IDs from its lists and events
until they are deleted. The memory starts empty after a restart, and an
unknown ID counts as the machine's. OpenCode is asked only about a
remembered ID and about the one a Stop names, for at most 1.5 seconds in
all. If it does not confirm a remembered ID, the list is `null`
and a Stop is refused. Windows read the machine again once OpenCode has
answered. A Stop for a foreign session gets 409. An unreachable machine gets 503, a removed one
404 and an older one passes its own refusal on. A malformed list becomes
`null`, never an empty list.

An accepted update reaches open control streams as
`openchamber:node-extension-waits.updated`. It stays out of the replayed
event stream, which would repeat an old list after a reconnect.
`openchamber:node-queue-stream` tells windows to read the machine again
once its stream is back. To forward another notice, add its type to
`node_control_type` and its check to `node_control_import` in
`server/node_waits.blood`.

### Sessions on a named machine

An agent can pass `target` to `session.create`, `session.list`, `models.*`,
`projects.list`, `usage.read` and `schedule.*`. `{kind:"local"}` runs the
ordinary action, and a new session reports that target. `{kind:"node",node}`
takes an ID or an unambiguous name. Any other action answers 400, and Auto is
refused everywhere. `agent_machine.blood` checks the name and the machine's
agent switch before any request, so a disabled machine refuses even while it
is offline. The folder comes from a `/nodes/<id>/...` key or from the one
project there with the same git origin.

The hub posts `session.create` and `models.search` to
`/api/openchamber/control` on the machine. These are the only control actions
a paired hub may use, and only in a folder the machine confirmed. Other
actions stay on `/api/openchamber/node/agent-action`. `PeerGate` reads the
pairing again before each step, so revoking it or turning its agents off
stops a creation in progress. `remoteOwner` is taken from the live pairing.
The CLI and agents get 403 for it. When neither the request nor the settings
name an agent or model, OpenCode chooses.

A creation has no request ID. After a lost reply the hub says so and never
sends it again. A request with a worktree answers 501, because
`session_tree_create` works only in the isolated launcher.

### Local timers and scheduled tasks

The ordinary Linux server with its own OpenCode child accepts the UI
password session or the local desktop credential on `openchamber-ui://app`.
The browser reads `GET /api/extension-waits` and
`GET /api/projects/:id/scheduled-tasks`. Run now sends a bodyless
`POST /api/projects/:id/scheduled-tasks/:taskId/run`. An arbitrary local
token cannot issue these requests or acquire a remote Account grant.

The launch folder is always eligible. The launcher can confirm up to 32
more existing folders in `OPENCHAMBER_LOCAL_TIMER_DIRECTORIES`, a JSON
array of canonical paths read once at startup. An invalid entry stops the
launch. Routes 405–415 and `schedule.*` select a project by ID only among
these folders. A settings row or a trust record never confirms one. Each
folder needs exactly one path project row, valid trust and its original
inode. Loop file edits (406 and 412) stay limited to the launch folder.
Waits and timers (310–311) also belong to the launch project. Pull request
watches (312–313) belong to the profile: the owner lists and stops those of
every confirmed folder, Chat and linked worktree, without a project row. A watch
whose chat or saved folder is not open here is left out and stays stored.
Counts and
status leave out unreadable projects. Status counts runs in progress, as on web. The shared queue stores the folder
of each run. An older build refuses a queue file with runs for other
folders, so let them finish before a downgrade.

This launcher has no account device ID. `runsOn` therefore follows web's
rules for a signed-out device: a paused task of another device is listed and
never fires, turning it on here sets `takenOver`, and an enabled one runs
here because import never enables a task. A task whose target session is
closed or deleted stays listed and can be deleted. It does not block the rest.

If the target session is archived, missing or no longer accepts this task, a
due occurrence is recorded as failed and used up. A one-time task whose target
is archived or missing makes up to 10 attempts, as on web, and can be edited
between them. A queued run ends the same way, except when its prompt may have
been sent: then only the exact message in the history settles it. An
unreachable OpenCode or a lost right to run proves nothing, so the task waits.
Run now in the app does not restore an archived session here, unlike web.

Removing the message of a queued run from the queue ends that run as
`cancelled`. The next edit or Run now in the project records it first, so
neither gets 409, and without one the timer pass does. A run that was sent, or
may have been, is never recorded this way.

The local adapter requires
visible root sessions, no archive or metadata overlay and a valid policy.
It checks the session permission mode and does not change it. Runs require
an existing session with the configured provider, model, variant and agent.
The timer pass handles built-in timers, UTC tasks and `.agents/loops`
files. It does not handle remote machines or permission auto-approval.

Creating, editing or deleting a task does not require the other tasks to
be paused. `schedule.create` turns the task on unless `disabled` is true,
as on web. `schedule.update` with `disabled` turns it on or off under the same
checks as `schedule.toggle`. Without a target session every run opens its own session, through
the same claim and recovery as a loop run below. With a target session the
task needs that session's model, variant and agent, or none of them to keep
the session's own. A command, a goal, automatic approval, or default settings
without a target session get 403 when enabled and can still be saved disabled. A
`PUT` still cannot create an enabled task or move one to another session.
While a run for a target session waits in the queue, its task can be edited,
as on web. Turning the task off, deleting it or choosing another session removes
the message and records the run as `cancelled`. Once that is saved, the event
stream reports it. Other edits keep the message
with the text and model it was queued with. The queue row proves that nothing
was sent: a send marks its row before the request, under the same lock.
Once a send has started, the task gets 409 until the run ends. Other tasks stay
editable. A write keeps every occurrence the timer still owes.

Web can save the project file while a send is being reserved. The request has
not been made yet, so the reservation is given back and the next pass sends the
run. The run ends there only if its claim ended or its task no longer allows it.

A run that opens its own session never blocks edits, as on web. Its claim holds
`taskV1`, the task as it was when the run began. The session, the prompt and
recovery after a restart use that copy, so a rename, a pause or a new prompt
applies from the next run. Deleting the task keeps the claim without its row
until the run ends, and the run does not bring the task back. Only `loopFile`
tasks have no copy: they follow their file, as described below. A claim from an
older build has none either and keeps the 409. An older build refuses a project
with the claim of a deleted task, so let runs finish before a downgrade.

A server that stops during a send cannot tell whether the prompt went out. The
prompt is never repeated, and only its exact message in the history proves that
it was sent. Absence proves nothing. Until then the task gets 409. A write that
leaves it off or deletes it frees it. So does removing the message or clearing
the queue, and the task stays on. Only a send in progress keeps its message, as
on web. Each of these takes the message out of the
queue, ends the run with an error and keeps the run in `doubts` in
`message-queue.blood.json`. The task can be turned on again and its later
occurrences run, but Run now gets 409 while the history lacks that message. Web
sends the prompt again after such a restart. A run with its own session
ends the same way once its task is off or deleted. So does the run of a loop
once its file is off or gone, also when the file was edited outside the app.
The timer pass ends it, so turning the loop on gets 409 until that pass. A loop
that comes back with the same name is the same task, so its Run now still asks.

Web can delete a task from the same project file while its run for an existing
session is in progress. The claim then has no row and no `taskV1`. The project
still loads, and the timer pass ends the run the way a deletion here does: a
message that was not sent is cancelled, a found one is `sent`, and an
interrupted send goes to `doubts`. While OpenCode cannot answer, the claim
stays. No write of this server may create such a claim.

The same happens when web gives the task another session or none. The task then
keeps everything web saved, and only the state that this run left in it changes
to `cancelled`, `sent` or `error`. A newer run of the task keeps its own state.
Later occurrences go to the new session. After an interrupted send, Run now
still asks first.

Another program can also put back a project from before a run, without its claim.
The message then stays in the queue alone. If it was not sent, the timer pass
removes it. The state in the file stays as that program saved it.

While the project file is missing, the pass removes and settles no message.
While one is in the queue, it also writes no new file for the project's loops.
A missing file reads as an empty project. That does not prove that a claim is
gone, because the same file can come back with it, for example after another
program moved it away for a moment.

If the send of such a run was interrupted, the pass looks for the message in
OpenCode. A found one counts as sent, any other goes to `doubts`, so Run now asks
first. A slot of a run in `doubts` never starts on its own, however often the
older project comes back. The pass gives it up and arms the next one. So the slot
does not start again, also when the older project still has it ahead. While
OpenCode cannot answer, the message stays and no other run of the task starts.

A project from before a finished timer run can come back too, more than once.
Web keeps its timers in memory and does not read that file, so it repeats
nothing. Here `slots` in `message-queue.blood.json` keeps the last used slot of
each task: sent, on record in `doubts`, cancelled by the owner or ended with an
error. That slot and earlier ones are given up and the next one is armed. The
message of a run started by hand can count as the only slot of a one-time task.
That slot is saved right before the message is sent. A
cancelled message of a task that was gone or moved leaves its slot unused.

The server repeats nothing on its own. Run now does, after a confirmation. While
the history lacks the message,
`POST /api/projects/:id/scheduled-tasks/:taskId/run` answers 409 with
`uncertain.token` and changes nothing, also while the interrupted run still
holds the task. The same request with `{"confirmUncertain":"<token>"}` starts
one new run with a new message ID. The token names the interrupted run and the
task as it is now, so an edit asks again. The new run sets `retried` on the open
records in the same save that reserves its send. From then on the confirmation
gets 409 with `settled`. A new run that is proven unsent opens them again. If
OpenCode cannot tell whether the message exists, the answer is 503. The control
route, the CLI and timers cannot confirm. Once a confirmed repeat or any other
run of the task waits or runs, both routes answer 409 with `busy`, as they do
without an interrupted run. While the interrupted run still holds
the task, the control route answers 409 with the reason and without `busy`. If
OpenCode does not answer, it also says that the run may already have been sent.
It points to Run now in the app, the only place that can confirm. The text beside
`uncertain.token` is for clients that cannot.

After a crash OpenCode can keep the message in the inbox of its session and not
start it. Run now then answers 409 without `uncertain`, with or without a
confirmation, says that the message still waits there and changes nothing in
OpenCode or in the queue. For the app the answer also has `waiting` with the
`sessionId` of that session and `taskChanged`, true when the task was edited
after that send. The app shows its own text by them. The control route gives
only the reason. OpenCode 2.6.7 has no way to start one inbox item.
A repeated prompt, a delivery change to `steer` and an interrupt with `resume`
all wake the session, which takes everything from its inbox, also what arrives
after the last look. The message starts with the next message in that session.
Once somebody deletes it there, Run now asks again as above.

A first run waits only until its session is idle. A message sent with
`resume: false`, a note or the output of a shell command can stay in the inbox
of an idle session. OpenCode hands all of it to the agent with the next message,
so the run is sent at once, as on web, and starts what waits there too. While an
interrupted run of the task is open, its confirmed repeat waits for an empty
inbox. So does a slot whose session is the one of that interrupted run. A slot
for another session, such as after the task got a new chat, does not wait.
While such a run is unsent only because of that inbox, Run now in the app
answers as usual, 200 to the confirmation and 409 with `busy` to a later click,
and adds `waitsForInbox: true`. The run is saved and queued, but nothing was
sent, so the app must not call it a start. Nobody wakes the session for it. It
is sent once the inbox is empty, after the next message there or after somebody
deletes what waits.

`PATCH /api/projects/:id/scheduled-tasks/:taskId/loop-file` turns a loop
on or off and needs `OPENCHAMBER_LOCAL_GIT_WRITES=1`. Turning it on checks
the model, rewrites the file and stores the approval of its fingerprint.
Starting is left to the timer pass. A pulled change to a repository file
turns the loop off until it is approved again. Personal files count only
in the private home of the managed child.

Each loop run gets its own session. `creationV1` in the task's claim holds
the run, and the session ID is `ses_<run>`, so a restart looks that ID up
and never repeats the creation. The prompt then uses the shared queue and
its receipt. A loop that was paused, changed or deleted before the send
ends with an error and does not try that occurrence again. Slots missed
while the server was down are skipped and the next one is armed.

The same goes for slots that pass while the server has no access to the project,
such as when it leaves the project list, its policy refuses the folder or its
schedule cannot be read. Once it is back, only a slot less than 5 seconds old
still starts. A one-time task that missed its slot either way stays on without
`nextRunAt`, as on web, until it gets another time. A slot that was claimed or
saved in `state.sendRetry` before access was lost still runs once after it.

When a slot of a recurring task comes due and the run before it was interrupted
by a crash, a run with its own session makes way, as on web. It ends with an
error, stays in `doubts` and is never sent again, its chat keeps the waiting
message, and the slot starts in a new session. Run now still asks about it.
While OpenCode cannot answer, or while the send is still in progress, the slot
is skipped as described next. A run for an existing session always holds its
task, because the next message would wait behind the same one.

A recurring task has at most one run at a time. A slot that comes due while an
earlier run still waits, in the queue here or in the inbox of its session, is
skipped as on web, and the next one is armed. The skipped slot shows only in
`nextRunAt`, because the state still describes the earlier run.

A one-time task has a single slot. When it comes due while Run now still waits
unsent in the queue of an existing session, that one message counts as the slot,
as on web: `lastScheduledFor` takes the slot at once, and the end of the run
turns the task off, whatever its result. In every other case, such as a run with
its own session or an interrupted send, the slot is saved in `state.sendRetry`
and starts once after the earlier run ends, also after a restart. Turning the
task off or giving it another time drops the saved slot. A slot that passed while
the server was down is not run, and `nextRunAt` is cleared.

A loop with `check`, Auto, a leading `/` in its prompt or web-only YAML is
refused. One file that cannot be read this way still makes the whole
project's schedule unavailable. Snippets in a prompt are not expanded.

The launcher holds `schedule.lock` before restoring the queue. Every server with
its own or an external OpenCode takes it, whether or not a UI password is set
(`schedule_claim` in `server/main.blood`). Satellites, session moves and
supervised servers do not. Squads, tasks and waits run only under this lock. A
second server on the same profile takes `server-2.schedule.lock`. Both run tasks,
and the claim in `projects/<id>.json` lets one of them start a slot. While `schedule_host`
holds, the extension host leaves the built-in timers in `extension-waits.json`
and `pr-watch.json` alone, so they run once.

A local timer imports `extension-waits.json` without rewriting it. After the first
reservation `local-timer-journal-v1.json` is authoritative, even when empty.
The managed Core's registered `openchamber` tool uses this journal for
`wait.start`, `wait.stop` and `wait.list`. For script waits, Core runs the
Code Mode action. The launcher saves the creation receipt separately in
`local-script-receipts-v1.json` before committing the wait. The wait writer
serializes registration, stop and delivery. A receipt missing from the
committed journal after stop or confirmed delivery permits cleanup. After
an interrupted write the timer retries orphan cleanup after five minutes.
Each read or removal checks the live session, directory, profile name,
Core ID, project, creation time and action. An imported ID alone never
authorizes removal.

Alarms check the owner's local children and squads. `all` accepts up to
200 session and task IDs together. `any` takes up to 100 sessions. A task
must exist in a squad the caller owns at registration. Saved answers survive
restart and reassignment. `{squad, afterMinutes, endedBelow}` checks the board
once relative to registration. Submitted, landed, stopped and dropped members
count as ended. Reaching the target, finishing or stopping retires that
condition silently and leaves other alternatives active. A missed target
wakes the caller with ended, working, stuck and waiting counts. With multiple
waits, `wait.stop` requires a wait ID or `all:true`.

Watch reconciliation includes due subscriptions and
saved delivery recipients even after the originating report left SEND.
`openchamber_schedule` applies the agent's project and session identity
to the local scheduler. A manual run uses the same durable queue as Run now.
For local script, timer and alarm reservations the writer records ownership
with the message ID and body before sending. On restart or a failed call it
checks the inbox first, then history. Only a missing inbox ID followed by
`MessageNotFoundError` permits sending the same ID and body again. A matching
history entry settles the wait. For a fresh reservation only, two consecutive
409 responses on the same ID, each followed by confirmed absence from both
stores, allow one replacement ID. The writer saves it before posting. Recovered
IDs stay fixed because a previous acknowledgement may have been lost.
Imported and older unmarked reservations
can only settle against history.
For imported PR watches the local scheduler only settles an existing reservation
when the session history confirms the same synthetic ID, text, description and
metadata. It never polls the provider or sends a PR wake.
For scheduled tasks the persisted queue receipt survives removal of the
queue row. If the project still says `queued`, a fresh check of the claim,
target and permissions permits the `sent` write without another prompt.
A missing project file reads as an empty project and does not prove that a
claim is gone. While a run waits, the supervised host cancels nothing and
reads the file again.

Before a timer starts, the supervised host reads `slots` too. A project from
before a finished timer run can still hold its slot. That slot is given up and
the next one is armed. If a later slot is already armed, it starts on time and
replaces the older one in the file. A slot of a recurring task that passed while
the server was down is not run, and the next one is armed. A stored time that is
not in the schedule, because another program changed the schedule, is replaced
the same way.

The supervised host reads all timers again as soon as another program saves the
project. A slot that passed more than 5 seconds ago while the task was off,
missing or different in the file is not run late, and the next one is armed. A
missing project file changes no timer.

If the project came back without the claim of a run that still waits unsent, the
supervised host starts that slot again once its chat is free, also after a
restart. The waiting message is replaced then and only one is sent. If the task
is off, moved to another chat or no longer has that slot, the message is removed
at once. A send with an unknown outcome and no claim leaves the queue for
`doubts`, so other tasks of the chat go on. Its slot is over and is never sent
again. A claimed run whose task was turned off, moved or changed elsewhere stays
unsent behind the other messages of its chat. A run with its own session
has no queue row, so the host saves its slot right before the message is sent.

### Managed timers and scheduled tasks

The paired Linux supervisor has three client operations under a live
Account grant: `GET /api/extension-waits`, `GET /api/projects/:id/scheduled-tasks`
and `POST /api/projects/:id/scheduled-tasks/:taskId/run`. The last operation
requires an authorized background sender. A window cannot select a different
session or model in the request body. This supervisor has no local-owner
fallback. With web Accounts disabled the provider supplies no grant.

Use the managed launcher with an exclusive writer and separate Account permissions.
Only existing local root sessions in the pinned project are eligible.
WAIT handles timer entries in the native journal. Scheduling uses UTC,
explicit model and session bindings, and the project's persisted tasks.
It does not create sessions or run loop files.
`runsOn` must be empty or name the account device signed in here.

A window turns a task on or off with the same `PUT` as on web. The server takes
`runsOn` from the account device signed in here, never from the request. Only
the window of that same device may do this. A window of another device, import
and the timer cannot. Turning on needs an existing session. While a run of the
task is in progress its edits answer 409.

That click is the only permission to run the task here. The server records it in
`schedule-consent-v1.json` of the private profile (`server/schedule_consent.blood`)
for the exact account, device, machine, folder, name, chat, prompt, model and time.
Turning on records it before the project is saved, turning off or deleting
removes it first. `enabled` in the project file, signing in, the Sync preference,
a window's credential and an import give nothing. If the name, chat, prompt,
model or time changes in any other way, the task waits until it is turned on here
again. A run already in the queue is still sent after a new time, once.
If saving the project fails, the earlier permission returns only when the project
file did not change. A task turned off in the file keeps its record, so the same
task turned on in the file again runs.
Run now needs the same record and a window of this device.

While an allowed task is on, the server registers a background sender with its own
connect grant and proof, a `schedule:` key, local only, ending with the lease. The
token stays in memory for one supervisor generation. If the service cannot
issue it, a due slot waits, and nothing else does: the requests run without the
writer. When the last allowed task is off, the sender alone is removed and the
window stays. Revoking the sender or the window in the device list refuses the
whole device, as on web, and ends both.

The owner checks the inbox and history for the exact message ID and
contents. After an ambiguous send, recovery only looks up the original
message under fresh authorization. Missing or conflicting evidence leaves
the operation pending. A suspended session must recover before delivery.

### Directory headers

The browser sends an absolute Latin-1 path or `encodeURIComponent(path)`
with `x-opencode-directory-encoding: uri`. A leading slash makes percent
sequences literal. SDK requests also use an unmarked encoded path. Project
configuration and skill routes require the marker for encoded input.
An explicit header and query must select the same pinned root. The host
constructs the OpenCode directory header from that root.

### Machine and quota reads

`/api/openchamber/node/status` uses live session reports and resolves
parents again for IDs that became busy during the read. The machine registry
is host-only. A read schedules local demand only after rechecking policy
and registry membership. Stored versions and credentials never establish
online status. The owner can retry one machine with `POST /api/openchamber/nodes/{id}/retry`,
even after a refusal has stopped automatic probes. Removing it with `DELETE`
tries to revoke the matching grant on the peer before removing the local
record and credential. The response distinguishes local removal from confirmed
revocation. A pending cleanup keeps the record until revocation succeeds.

Computer invitations can use direct loopback or a local WSS relay. Each
relay operation checks `/health` inside the encrypted channel before sending
the invitation or hub credential. The probe checks the server identity again
in the status and verifies the hub's client ID. Transfers still require a
direct or forwarded connection.

On the standalone listener the owner can redeem a hub invitation, link an existing hub grant,
send a project to an existing checkout and request a session move. A
paired hub can read this root's project identity. Reading a transfer key
and accepting a sealed copy also require `remoteMachineFiles`. The receiver
rechecks the hub after reading the body and rejects directory overrides.
No device key or URL grant can initiate these actions. The separate
`/api/client-auth/clients/hub-exchange` endpoint requires a paired device
and explicit consent for both desktop and hub. An owner token, a hub
token and a browser cookie are not substitutes. `machines.mjs` accepts
integration hooks after the two disposable machines link.

For a local clone, the receiving owner can supply `projectTransfer` with
the source `origin` and `hubClientId` on the confirmed `/api/fs/clone`
request. After that owner opens the new checkout as the launch root,
the named hub can confirm it once at `/api/openchamber/node/projects/register`.
The receipt binds the profile, server, checkout and Git directory. Registration
persists that exact project in settings before consuming the receipt. A failed
save leaves approval available for retry. Membership does not grant filesystem
access or let a hub request a network clone. `process-check.sh <server> machine-transfer`
exercises this path and reopens the checkout after a restart.

The owner requests a move or reads a redirect. Only a paired hub can
submit a signed step to `/api/openchamber/node/session-move/v3`. The
32 MiB transcript limit applies before sealing. The route allows the
larger v3 envelope including base64 expansion and signature. A remote
session ID never selects a local Core workspace.
The standalone launcher takes the Core PID from its child handle. A port
or a caller-supplied ID cannot identify the database. Source reservation
precedes the queue check. Worker requests, piped writes and background
requests must respect the reservation and the persisted participant phase.
On Linux the receiver checks the open database, WAL and shared memory
against the child, then requires a full checkpoint and a matching import
record before acknowledging staging. The owner needs a durable receipt
and a recorded commit decision before it can request source deletion.
Either participant may be the owner. A remote source seals the snapshot
to the paired owner's verified key and requires successful validation
before accepting deletion. Its redirect omits the owner's private node
key. A return to this machine uses the local directory as the key.
Retry the same request after interruption. Before commit the retry
discards the unfinished import, after commit it publishes the recorded
copy without importing again. `process-check.sh <server> machine-move`
exercises both directions with managed Core processes on Linux.
Project actions use the terminal API. `/api/fs/exec`
does not treat a terminal session as authority to run shell commands or
return a job.

`GET /api/openchamber/relay/status` reads the saved choice, the policy and
the public half of the signing key on every request. Without an identity
`serverId` is empty. Web
creates key pairs on that read, this server does not. It moves no old key
out of `settings.json` either. It refuses a linked identity file, which web
follows. A malformed `relaySigningKey` in `settings.json` gets a 500 that
names that field and says to keep the identity file.

The owner can POST `enable`, `disable` and `reset-identity` under the same
prefix. Every transition takes `.relay-turn` in the profile and reads its state
after that, so an invitation, a revocation and the owner's switch cannot act on
an older answer. The Linux native adapter uses the same pinned directory, key store and signing implementation
as push. Control peers use ws or wss on the literal 127.0.0.1 with an
explicit port. TLS verifies the IP against the certificate and the system
roots. A policy pin wins over the profile and a policy revision change
closes the socket.
An unsupported endpoint or missing adapter refuses enable before saving.
Relay runs while a usable device or a pending invitation needs it. An invitation
with `includeRelay` switches it on and does not wait for the connection. Relay
switches off with the last device or invitation. The server checks this after
each change, at startup and once a minute, so with a pending invitation it
returns after the owner switched it off, as in web. Where policy allows no relay,
the invitation is issued without that route. The candidate takes its public
encryption key from the identity file.
A valid WebSocket upgrade establishes `connected`; it says nothing about client
data channels. `POST /api/client-auth/pairing/redeem` checks
the invitation's relay permission under the lock that consumes it. A hub can
check health and status, read its own registration and revoke itself. The
listener rejects direct-only credentials on the relay.

The loopback WSS data channel carries `GET /api/openchamber/events` or `GET /api/event`
for a paired device with `usesRelay` set and `localOnly` clear. It uses
the web v1 encrypted protocol with up to 16 concurrent subscriptions per
channel and no batching. Cancelling one reader leaves its siblings active.
The host sets the destination to the bound listener. The relay marker
requires a device bearer for subscriptions and grants no access by itself. The Core subscription
accepts no query and can resume with `Last-Event-ID`. The listener consumes
`x-openchamber-deltas: visible` and never forwards that header to Core.
The client count tracks channels with at least one approved data stream.
The desktop origin can read status and
request a conflict reset with the standalone owner's desktop bearer.
Reset replaces both keys in one file and
refuses pending legacy keys until migrated.

`/api/quota/providers` reads `/api/credential` without a project header.
Only configured provider IDs leave the host. This launcher supplies no
provider environment keys, local account integrations or guest grants.
Discovery runs for each list, independently of usage rate limits.

`GET /api/quota/{provider}` reads one provider for the owner and matches web,
including `Unsupported provider` for an unknown ID. `quota_reads.blood` holds
every address. Keys go over HTTPS to these hosts only, never to a private
address, and a redirect ends the read as `API error: 302`. The owner, policy
and session are checked before each request and before the reply. One read
takes at most 25 seconds. It stops one second after its page closes unless
another request has joined it. A connect or DNS lookup already running ends
first, and a page opened meanwhile joins that read. These reads have their own
four workers, so an unreachable provider does not hold the rest of the app, and
they stop with the server. Requests for the same provider and the same login
share one running read. The logins are read again after the provider answers.
If the login, the key or the account chosen in OpenCode changed meanwhile, or
changed and came back as another request saw, the answer is dropped and the
provider is read again with the current login within the same 25 seconds. If
the logins cannot be read then, the reply is a 503. When the request
that runs a read ends early, one of the others reads again. That read may outlast
an earlier page, which then gets `Request timed out`. A closed page that only
waits for that read gives its worker back at once. Nothing else is kept,
except the Claude reading shown during a rate limit until another Claude login
is chosen, the Claude and Codex
cooldowns and the Zhipu team project.

A Zhipu key refused for want of a personal plan is asked for its team projects.
Exactly one across all organizations gives its plan. With several the refusal
stays and says so. Any other failure starts no search, and a failed search
leaves the refusal as it was. One result is kept in memory under the SHA-256 of
its key: a project for 30 minutes from its discovery once its plan was read, a
verified empty list for 15. Use does not extend it, and another key drops it.

A login comes from the credential list, or from files that belong to the
OpenCode this server runs: `.claude/.credentials.json` and `.codex/auth.json`
in its home, and `quota/{zenmux,exe-dev}.json` in the private profile. The
home and the environment of the server's user are not a source, so
`CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `CLAUDE_CODE_OAUTH_TOKEN` have no effect.

These answer `Usage is not available on this server` when configured, and send
nothing: `cursor`, `xai`, `opencode-go`, GitHub Copilot on an Enterprise host,
OpenRouter with another address in the OpenCode config, and a Zhipu key kept
only in that config. On the HTTP control route, `usage.read` reads DeepInfra and DeepSeek only, with the
usage tool enabled and an active Core API key. It never uses file logins.
When both keys are present, `usage.read` starts the two reads together and
returns the results in provider order, even if one times out.
Both routes share a pending balance read for the same login. Neither stores
a finished balance for later calls. If the login changes during a read,
`usage.read` reports that provider as unavailable and keeps the other result.
Provider requests use the shared outbound proxy decision: the saved
`outboundProxyUrl` or the launch `https_proxy`, `HTTP_PROXY` and `all_proxy`,
obeying `no_proxy`; enterprise mode ignores the saved value. Loopback and
`no_proxy` destinations connect directly. A request with a proxy goes through
one Go fetch-module call that verifies TLS, follows no redirects and reads at
most 1 MiB; a direct request stays on the Blood HTTP client. An invalid proxy
is an error and never a direct connection.

The managed Core registers `openchamber_usage` when the usage tool is
enabled at launch. `usage.read` and quota watches use the direct provider
adapters above. The agent registry shares in-flight reads between those two
paths, checks the active login again before accepting a result and removes
`accountLabel` before returning data. Each watch pass reads a provider once
outside queue dispatch. The live owner, settings and subscription revision
are checked after the read, so a stopped watch cannot wake the session.

`CHAT_QUOTA=1` on the `chat` process check runs a synthetic HTTPS provider
in a disposable Linux network and mount namespace. Only `lo` is available.
The fixture CA and hostname exist only in this namespace. The fixture
accepts only the synthetic key.

`/api/quota/extensions` lists the extensions that report usage. Their
service answers `usage.read` with the logins of the providers it named, and
`/api/quota/ext-*` shows it. Windows hear `quota-providers-changed` when that
list changes. `/api/quota/accounts/usage` lists the stored logins of the requested
providers with their local state: `missing`, `expired` or `unsupported`. The
server has no usage read for a stored login. `/api/quota/accounts/readable`
therefore counts none, and Work Status does not offer the account view.
`GET /api/quota/{claude,codex}/limit-resets` returns the current balance with
an account marker keyed to the server process. The owner's JSON request to
`POST /api/quota/{claude,codex}/limit-reset/use` must present that marker for
the current sign-in. Only one claim can run at a time per provider. An
uncertain Claude claim keeps its request ID for ten minutes per account,
organization and grant. Codex decides whether another reset is needed.
Both routes refuse paired hubs.

### Profile routes

Control requests use the local owner bearer or a current browser session.
The host binds a request to its connection slot and request ID at admission.
Browser logout, login replacement and expiry also invalidate outstanding
browser reads. A control envelope cannot grant plugin, worker or peer
authority. HTTP callbacks to `/api/openchamber/agent-tool` receive 401.
In standalone Linux builds, the managed Node Core registers `openchamber`
and `openchamber_report` on a [private channel](domains/ocinvocation/DOCUMENTATION.md).
The launcher checks the current session, location, active state and role at
admission and before writes. Only an authorized child can report to its owner.
Paired node reads require a freshly authenticated hub with explicit
`agentsOff: false`, current machine policy and valid owner settings. Recheck
before and after work and between pages. Transit requests are refused locally.

The supervised Core reader recognizes nine read-only Watch, Lead and Squad
actions. Only `lead.team` needs a complete live roster. The Agent session
reader checks the committed sequence for ordinary and lead roots separately.
WAIT still accepts only ordinary roots. The issuer checks the original
execution and policy again after the database read.

The shared launcher uses `NoAgentOrigin`. No invocation is registered until
the authenticated submitter, user message, assistant step and live execution
are bound together. Enabling this path requires a paired private Core and
supervisor, a direct submit acknowledgement and synchronous invalidation
of the generation-local prompt book on loss of authority. Neither HTTP
control nor a tool payload can create that binding.

The local control reader projects only the pinned project, model preferences,
sidebar folders, authorized sessions and live status. It rejects unsupported
session filters before querying OpenCode. A partial page cannot establish an
empty result. Control actions without a handler return an error before any
dispatch. A listing is not a delivery receipt.

An active session with an open form or permission request reports `waiting` and
`waitingOn`. If those requests cannot be read, `session.status` and
`session.messages` return 503. A listing with `withStatus` reports `unknown`,
and one with `busy` returns 503. `session.messages` reads up to 512 pages within
two minutes and returns 413 for more than 16 MiB of text. It accepts
`wait: false` and refuses `wait: true`, so clients poll `session.status`.

Run `bun run test:blood domains/ocdispatch/journal_tests.blood` from the
repository root to check replay after a lost acknowledgement and refusal
of a stale receipt.

The shared dispatcher validates local session operations with `ocsession`
and `ocdispatch`. The profile lock serializes baseline reads, admission and
durable registration. `dispatch-results.blood.json` binds the journal to the
machine, runtime and root. Reconciliation saves changes even when no post
is due. It persists each synthetic ID and payload before sending and uses
the same ID after an ambiguous response. Only verified history through the
previous cursor can establish a new turn. Replay also needs live activity,
current trust, and either current operator ownership or the sending parent's
prompt in a one-shot turn.

`OPENCHAMBER_LOCAL_SESSION_WORK=1` enables routes 300–308 for a disposable
single-writer profile and an inert external upstream. The launcher requires
owner Bearer authentication with `x-opencode-directory` and excludes UI,
satellite, managed startup, Git writes and MOVE. Route 303 also requires
`OPENCHAMBER_LOCAL_OWNER_FORK=1`. Prompt receipts require a nonempty
`msg_` suffix. Partial, incomplete and mismatched session receipts return
503 without repeating the POST. This adapter does not migrate overlays,
choose models or agents, or clean up shell sessions.

When Blood starts OpenCode, `assist_root` keeps the event feed open for
recaps and suggestions even without a window. Core can omit the folder on
execution events. For `global` events, assist and Linear require a session ID
in `data`, a live placement in the launch folder, its original filesystem
identity and current project trust. The active UI folder cannot substitute
for that placement.

The turn-end check also keeps `metadata.openchamber.turnSigns`
(`forMessageID`, `at`, `waits_reader`) while a reply seems to wait for the
user. It adds no classifier request: `waits_reader` is asked for the quick
replies, for `notifyOnWaitingOnYou`, or for tracked work while the done hint is
on. A new turn does not delete the sign, readers compare `at` with the
session's idle and busy times. Done, a committed revert of the question, a fork
and a move after the answer remove it. A turn that only compacted renews it.
`server/assist_sign.blood` and `domains/ocsession/signs.blood` hold the rules.

The launch configuration keeps `session_work_root` empty. With both
`OPENCHAMBER_LOCAL_OWNER_FORK=1` and `OPENCHAMBER_LOCAL_SESSION_WORK=1`,
the local CLI owner can use a request-scoped grant for `session.fork` and
`session.send` on route 182 in the pinned launch folder. This excludes the
Account supervisor, UI password mode, static UI, satellites, Git writes and
MOVE. Walkthrough generation and context recovery stay unavailable.

An archive holds the profile lock while OpenCode answers, so no other writer
touches the sessions in between. Nothing on the event loop may wait for that
lock. `ocuisecret` reads without a lock and `ocpairing` has its own lock file.
A sign-out during an archive answers at once and stops the remaining writes.
A closed tab or a lost connection does not: as on web, the server finishes the
list. Only route 307 has this, through its own ticket in `Pages.archiving`, and
it also keeps its place in `WaitLane` when every worker is taken. There it is
dropped after 30 s like any other request, and the browser no longer hears it.
A sign-out, a revoked key or a server stop still ends it, also after the browser
has gone. Restoring sessions (308) still ends with its connection.

A signed-in browser of a managed launch can use routes 300, 302, 304, 305, 307
and 308, also with Git writes on. `browser_work` decides this and the request
runs on a copy of the access pinned to `automation_root`. The session cookie or
a device key is accepted, never the owner bearer. Routes 301, 303 and 306 still
answer 404 there. The app sends no directory header for a local project, so a
missing one means the launch folder, and `work_read` refuses every session of
another folder. These routes reach subsessions and the kinds in `listed_kind`,
because the app archives a session together with them, as `session-archive.ts`
does. Hidden sessions stay refused, and background writers still touch only
sessions that stand alone. The rest of the checks are shared: `sessions-archive.json` or
`sessions-metadata.json` in the profile blocks all six routes with 403, and an
ambiguous OpenCode answer is reported without a second write.

After route 307 archived a session, `server/archived_shells.blood` stops its
running background commands and those of its subsessions. The request only leaves
an order in memory and one loop works through them, so the answer does not wait.
Each session that loses commands first gets one note with their IDs. If the note
is refused or its answer is lost, the commands of that session keep running and
nothing is sent again. The same holds for a session whose parents cannot be read
and for one restored before its turn. A restart of this server drops the orders,
as on web. `control_session_meta.blood` and other callers of `work_apply` stop nothing.

On a managed server the browser posts `{}` or `{before}` to
`/api/session/{sourceSessionId}/fork`. The session control worker rechecks
the source folder and access before asking Core to copy the transcript.
`before` excludes the named record. The worker returns Core's session
without sending a prompt or replaying a failed request. The browser retries
a missing boundary once on 404. It copies the objective, pauses an active
goal, and maps pins to the new message IDs with a conditional metadata write.
The browser's ordinary metadata endpoint also accepts goal edits and
deletion of source links on forks. The owner launcher uses a separate contract.

Only a private single-writer launcher with an external synthetic disposable
OpenCode may set `OPENCHAMBER_LOCAL_OWNER_FORK=1`. Keep UI login, satellite
and managed startup disabled. Send `POST /api/session/{sourceSessionId}/fork`
without a query, with the owner's Bearer, pinned `x-opencode-directory` and
JSON `{prompt, messageId?}`. The optional message ID becomes `before`.
This entry accepts plain text only. It issues no invocation or result
delivery rights. A successful response contains `action`, `sessionId`,
`sourceSessionId`, `directory`, `promptDispatched` and `dispatchedAsCommand`.
Never retry an ambiguous POST automatically. In this mode direct prompts
also take the profile lock and respect quarantine.

Before a fork, inventory existing IDs and persist a pending operation. An
ambiguous receipt or a crash before identification blocks dispatch until
the profile is reconciled offline. Check the returned copy against a fresh
read and verify source ownership. Remove operator rules and links from the
copy and read it back before prompting. If cleanup fails, only delete a
confirmed new, inactive, unchanged copy and verify absence. If removal
cannot be confirmed, quarantine its ID in the journal. This blocks dispatch
and replay across restarts but cannot revoke direct access in OpenCode.

MCP reads use the authorized checkout only when selected. The machine view
and paired reads omit commands, URLs, credentials and environment variables.
Local writes share the settings writer lock with composer edits. Project
PATCH requires separate activation proof and fails closed without it.
Configuration writes do not launch a server.

`/api/config/skills` reads the pinned project and private OpenCode home.
The list waits for plugin activation. After the first successful list, a slow
refresh can finish in the background. File reads always resolve the current
skill again. The UI sends the relative file name as a single encoded segment,
including nested names such as `docs%2Finfo.txt`. A symlink outside the skill
directory returns 403.

`/api/config/skills/catalog` lists the built-in and saved catalogs. Stars come
only from an unexpired `skills-github-meta.json`. `catalog`, `scan` and
`install` are fixed paths and win over `{name}`. GET still reads a skill named
`scan` or `install`.

`catalog/source`, `scan` and `install` read a repository over HTTPS into a
private folder under `/tmp` and remove it with the request. No Git program,
checkout, hook or submodule runs. The server asks for one commit without file
contents, then for the files it needs. A host without that support sends
everything, up to 128 MiB with skipped and progress data included. DNS answers
with private addresses are refused, as for other Git transfers.

libgit2 unpacks a delta, its base and its result whole in memory, so `packScan`
checks every object while the pack arrives and refuses the pack when one of them
is over 32 MiB. Checking the size only before a file is read was not enough. A
plain file may be larger: it is stored without unpacking, and reading it fails
for that skill alone. All `.gitattributes` together may take 1 MiB, because
their parsed form is many times larger.

The deadline covers the whole request, including reading files after the
download, and stopping the server ends the same steps. libgit2 reports nothing
while it walks a chain of deltas whose base is missing, so `packScan` also
limits the sum of all chain lengths in a pack. All files that one request reads
may take 64 MiB for a scan and 256 MiB for an install, counting a file again for
every folder that names it. A scan over a limit answers 400. An install skips
the skills that no longer fit and keeps their earlier copies.

A read without a chosen identity uses the same shared outbound proxy decision
as models metadata, account service requests and quota provider requests: the
saved `outboundProxyUrl`, or `https_proxy`, `all_proxy` and `HTTP_PROXY` of the
launch environment, and obeys `no_proxy`. Enterprise mode ignores the saved
one, and loopback or bypassed addresses connect directly. A proxy that cannot
be used is an error and never a direct connection. Without a port the address
means 443 for an HTTPS proxy and 1080 for any other, as in Git. The proxy
resolves names, so private DNS answers cannot be refused there. A chosen
account and the anonymous identity connect directly, as in web.

A selected identity is read from the web account stores and goes with every
request. A missing, expired or refused one answers 401 and never becomes an
anonymous read. SSH identities answer 501. An address with a password in it
answers 401. Expired OAuth accounts are not renewed here.
These routes use their own pool of two workers (`DownloadLane`), so a slow host
does not hold other requests. Stopping the server cancels the downloads.
Install decides conflicts and paths before the download, stages beside the
target and swaps by rename under the configuration lock. A failure restores the
previous copy. A project skills folder that links outside the project answers
400, and a skill with an unsafe tree entry is skipped. Web follows that link
and installs the rest of that skill. `skills-catalog-cache.json` and
`skills-installed-sources.json` keep the web format. New folders are 0755 and
files 0644, or 0755 for a program, less the umask. Web also lets the group write
under umask 002, but skill edits refuse such a skill. Existing folders keep their
permissions. Enterprise mode refuses
install.

`/api/config/skill-switch` edits `policies` in the pinned OpenCode files and
keeps comments. It follows web, except that it never visits folders above the
pinned project and refuses links. It leaves no `.openchamber.backup` file.
`/api/config/skills-catalog-settings` hides credentials in catalog addresses.
A save restores them under the settings lock.

The message search routes reserve `message-search.owner` before opening SQLite.
This binds status, deletion and queries to the root and runtime. A managed
runtime keeps its identity when its port changes. A different external port
or an existing index without a marker is refused. The first enabled search
request starts a background reader after the live feed connects. An open
index does not establish that session history has been indexed. Status
reports committed counts and backfill progress. Deleting the index replaces
the generation and cancels outstanding reads. A disconnect discards the
old stream and restarts the walk. Only a complete walk through the terminal
cursor can remove sessions by absence. Explicit removals use live events.

`/api/permission-auto-accept` waits for the shared children index to settle,
including roots, archived rows and every page. An incomplete index returns
503 on reads. A successful update refreshes the session even if its mode
already matched. A failed write does not trigger a refresh. If a successful
write cannot obtain a complete snapshot, the response contains only the
updated session without a revision. Updates share the metadata writer with
unread marks. A mode update never replies to an outstanding permission request.
`/api/sessions/snapshot` projects the activity owner with current hidden IDs.

The first request for session children starts a background reader on the
shared event feed. The global sidebar request in managed Chats waits up to
10 seconds for discovery before collecting workspace paths. Requests with
directory hints and disposable feeds still see 503 during discovery. Stale
indexes and discovery timeouts return 503. The reader
follows cursors through an empty terminal page and rebuilds on reconnect.
It shares hidden IDs with the runtime's HTTP projections and live and replay
filters. A new root or runtime gets a fresh index and projection buffers.

Theme imports, listing and deletion share one store per profile. An import or
removal broadcasts `openchamber:themes-changed`. Goal objective reads, writes
and deletion require a session in the authorized directory. A conditional
write checks the current goal metadata under the session writer lock.

`GET /health` reports server liveness separately from OpenCode readiness. Without
a version supplied by the launcher the binary identifies itself as `0.0.0-dev`.
Authenticated `/api/version` reports the Blood runtime and its supported
features. `/api/opencode/version` reads the disposable server's `/api/info`
with its own authorization and a three-second deadline. It strips one leading
`v` from a string version. `/api/environment` returns only user variable and secret names.
Pairing checks the host enterprise policy at use time. Managed startup is opt-in.

## Stopping a reply and editing a sent message

Stop posts to `/api/session/{id}/interrupt` on the same managed Core as
the prompt. The access checks below apply to Stop too. The optional `resume`
boolean controls pending steering inputs. The server returns Core's
`interrupted` result so an idle session is distinguishable from a stopped one.

The local owner token, a signed-in browser or a paired device can fork a
session and stage, clear and commit a rewind on a managed OpenCode. A paired
hub cannot. The worker serializes
these operations with prompt delivery and checks the session's current
directory, visibility, project grant and caller before forwarding the write.

The same checks apply to `DELETE /api/session/{id}` and
`POST /api/session/{id}/synthetic`. With `resume: false` it leaves a note.
Otherwise it starts a turn, which is how a reply from a lead card, a block with
buttons or a finished reply command continues the chat. Core admits a message
ID once, so the app repeats a lost request with the same ID. Undo cancels the
pending delete in the UI before it reaches Core. For background commands, the server filters
Core's running jobs by the owning session's folder and visibility. It repeats
that check before forwarding a cancellation and accepts only shell jobs.

`/api/version` checks the running OpenCode's OpenAPI document for
`POST /api/session/{sessionID}/revert/conversation-only`. Two servers with
the same version can differ. The probe caches the answer by port, PID and
version. The dedicated route forwards the expected message ID and clear
flag to OpenCode, which checks the boundary atomically. A refusal never
falls back to `/revert/stage`, which can change workspace files. Core discards
the staged tail when it accepts the next prompt or an explicit commit.

## Session folder, project environment and session knowledge

`server/session_project.blood` serves routes 1741 to 1744 and 1748. They take the
bearer or the signed-in browser. A paired hub gets 403. Behavior follows Node
main `e4c51017` except where noted.

`GET /api/sessions/{id}/status` stays retired with 410.

`POST /api/projects/session-directory` returns the project that holds the
session's folder. It adds the authorized root to `projects` when no project
holds it, through the settings writer, which refuses any other path. Another
folder gets 403, where Node would register it. Being listed grants nothing.
A session recorded under another spelling of the same folder is moved to the
canonical one.

`GET /api/environment/projects/{project}` shows names, never values. The next
section covers saving and applying them.

`POST /api/session-knowledge/pin` keeps every other metadata field.
`POST /api/session-knowledge/sync` writes `openchamber.pinned` and
`openchamber.response-style` only. Entries for agent tools, memory, checkout,
extensions and leads stay as they are. An unreadable source leaves the pinned
entry alone and answers `synced: false`. A session of another folder is never
written.

## Project variables

`server/environment.blood` serves routes 1745 to 1747 and gives the variables
in `environment.json` to processes. Behavior follows `environment/` in Node
main `e4c51017` except where noted.

| Process | Variables |
|---|---|
| Terminal, project action | user, command output, project |
| Git process started for a write, hooks included | the same, without the names Node keeps out of Git and without `HOME` |
| Shell command in the managed OpenCode, the agent's or the user's | command output and project, while `agents` is on and enterprise mode is off |
| Managed OpenCode itself | user, read at launch, none in enterprise mode |

`environment_sealed` drops `OPENCHAMBER_UI_PASSWORD` and
`OPENCHAMBER_UI_PASSWORD_FILE`, in any letter case, from the merged variables of
a terminal, the project's command, an agent's shell command and Git with its
hooks. Web leaves them to Git.

Git over the network and reads through libgit2 get none. Worktree setup and
teardown commands start no process here, so there is nothing to give them. An
OpenCode this server did not start gets nothing.

`PUT /api/environment/projects/{project}` runs under the worker's `writes`
lock. Account sync holds the same lock for its whole round, so neither can
drop the other's change. The file is also compared right before the rename. A
broken, linked or non-private file is an error and is never replaced.
`canSaveSecrets` is true because admission refuses forwarded requests and
foreign hosts.

`POST .../reload` runs the project's command and answers what happened. The
command runs through `/bin/sh -c` in the checkout for at most 15 seconds and 4
MiB of output. Only work the user started runs it: terminals, the Git routes
Node marks as user actions, agent commands and reload. The first waits, later
ones use the kept result, and one older than five minutes is refreshed in the
background. Its output is never logged or answered. Terminals, reload and the
hook have a worker pool of their own because they may wait for it.

`POST /api/openchamber/agent-shell-environment` answers only the plugin the
server installs in its own OpenCode, with a token made for that launch. It
returns values, since OpenCode has to set them. OpenCode loads the plugin from
a folder with a `package.json` and silently skips a path to a lone file.

Projects here are the launch folder, every confirmed folder and the listed
projects inside them. A linked worktree of a project gets its variables only
while its git dir names it back, also when the worktree is a confirmed folder.

## Local access

The installed standalone Linux CLI generates the local bearer at launch.
The persistent CLI and desktop paths accept the same nonblank passwords
as web. On the CLI without a password, a same-origin browser
probe on loopback receives a random in-memory HttpOnly cookie. The cookie
uses the local session lifetime and expires on restart. The server still
checks the host, origin and browser grant on API requests. This mode does
not issue signed sessions or enable password-only remote access.

The test launcher supplies `OPENCHAMBER_LOCAL_TOKEN` (a random bearer secret
of at least 32 bytes) and `OPENCHAMBER_LOCAL_DIRECTORY` (an absolute, canonical
directory other than `/`). Without a valid token all protected endpoints stay
locked. `GET /auth/session` reports the client scope using the web runtime's
client-auth-required contract. Browser login additionally requires a private
profile, a public UI build and a separate `OPENCHAMBER_LOCAL_UI_PASSWORD`
of at least 32 bytes. Same-origin `POST /auth/session` issues an HttpOnly,
SameSite=Strict `oc_ui_session_<port>` cookie for 12 hours or 7 days with
`trustDevice`. The same profile, signing key and port restore the session
after restart. Logout persists a fingerprint until expiry and closes that
browser's event and terminal connections. The separate local fixture sets
`OPENCHAMBER_LOCAL_BROWSER_SESSION=local` for an in-memory 30-minute cookie.
Both modes allow 128 active sessions. A full table returns 503 without
eviction.

`POST /auth/url-token` gives a signed-in page a key for addresses that cannot
carry a header: images, frames, event streams and sockets. `oc_url_token` in the
query opens only the paths listed in `ocaccess` for 60 seconds, for reads and
upgrades. `?scope=guest:<id>` limits it to `GET /api/guests/<id>/`. The server
keeps the key's SHA-256 in memory. Each use checks the session or device behind
it, so signing out or revoking the device ends the key and its streams. The key
is removed from the request before any handler, proxy or log sees it.
Paired hubs and managed servers do not issue keys.

Host must name `127.0.0.1` or `localhost` and the bound port. A supplied Origin
must match it. The packaged `openchamber-ui://app` origin uses the window
bearer without cookies. In addition to status, settings, health, waits and
scheduled tasks, `desktop_chat.blood` lists the workspace reads, URL grants
and conversation operations the renderer needs. The wildcard Core proxy
admits only named reads. Preflights check the method and requested headers,
including the global settings selector only on the project list. Each
actual request still needs the current window bearer.
Responses that change cookies never advertise desktop access.
Forwarded or conflicting routing headers are refused. Admission
runs before processing bodies, worker dispatch and WebSocket upgrade.

Git status, branches, check and toplevel accept only the pinned directory.
`POST /api/git/status/batch` returns buffered NDJSON with per-directory errors.
`POST /api/git/projects` supports optional fields. Worktree lists, primary
root, remotes, remote URL and project worktree batches use the same pin.

Git identity and worktree validation routes require a live owner bearer or
owner browser session and a trusted private profile. Git identity selection
does not grant access. Profile CRUD uses `git-identities.json`. The launcher
reads the isolated HOME's `.gitconfig` and rejects included configurations.
The single pinned checkout owns one `ocrepo.Writes` queue for its Git
directory. A separate advisory lock on the common directory serializes
local config transactions across linked runtimes. Check identity and live
authorization again after acquiring it. Hold both through the synchronous
operation and readback, even if the request disconnects. The launcher
requires trusted, stable Git administration paths. Canonicalization uses
`ocrepo.project_id` on the bound checkout. It reads the shared ID or
derives it from history without writing `.git/opencode`. The strict
`occonfig.worktree_directory_setting` reader checks both user files, custom
configuration and the primary checkout's direct and `.opencode` layers.
No ancestors above the primary checkout are authorized. An invalid layer
or unavailable ID fails the request. A blank setting selects the managed
data directory's worktree path for that ID. Relative settings resolve from
the primary checkout and `~` expands to the isolated HOME. The returned
path does not grant filesystem access.

The standalone router reserves 320..327 for workflows, 330..335 for hooks,
340..354 for guests, 360..382 for guest services and 390..404 for Git NET.
Both routers register the background routes at 405..415. Do not assign those
IDs to guest services. Without a pinned SDK catalog, guest and service
requests return 404. The default
Git NET host has no transport or credential binding.

The Linux release runs workflows with managed OpenCode and a pinned
`oc-workflow-vm`. Use the normal browser login. The project must be trusted
and `agentWorkflowToolEnabled` must be explicitly true in the web profile.
An administrator's `workflows.enabled: false` overrides that preference
without changing it. The server checks the current settings and session
on each request. The owner can still stop a run after disabling workflows.

The supported scope is one project, an existing visible local session and
one saved JS workflow with one GitHub trigger. Start, answer, inspect,
rerun, stop and delete work locally. Trigger approval and secret changes
are local too. If interrupted between the first two checkpoints, repeat
enable. Direct delivery returns 404 and GitHub registration returns 403.
Queued agents do not start. There are no background runs, live event
stream or report delivery.

The guest host accepts only reviewed SDKs bundled at build time. It
imports disabled pending removals without grants. It supports scoped
panel access, explicit capability approval, folders, enable/disable,
service status, failures, requests, binary transfer and declared
nonsecret settings. The public Git origin includes the URL and optional
ref, never the saved identity. Successful registry changes and service
socket overrides trigger `openchamber:guests-changed` so other windows
reload their catalog. Failed writes leave clients on the prior catalog.
The OAuth status route returns settings only. No
session authority is granted to guests. Keep the profile, project and
state cursor together across restarts. See `distribution/DOCUMENTATION.md`.

Without reviewed packages an ordinary launch serves the app's own registry
from `server/builtin_guests.blood`: the list, files, frame grants, storage,
enable/disable and folders. Its rows are compiled in and a file is served
only if its digest matches. `extensions.json` stays compatible with web, and
a change touches only the entry of that built-in. Extensions the user
installed through web keep their records but are not listed. Installing,
uploading and services answer 404.

`POST /api/git/branch-push-status` reads the pinned local repository with
libgit2. A local bearer or same-origin browser session can ask for the first
five distinct nonempty branch names. Only positive counts against local
tracking refs are returned. This read does not contact a remote, run Git
or require write access.

`GET /api/projects/:projectId/identity` returns the pinned project's record
from `project-identities.json` and the other project IDs that share its
storage. An unrecorded project has a null identity. A damaged registry
returns 503. This server does not probe Git or repair the registry.

`GET /api/source-control/:provider/repo/upstream` reads the fork parent of the
bound GitHub, GitLab, Gitea or Forgejo repository. Every provider request
rechecks the caller, grant and binding. Redirects, provider errors and
metadata outside the bound instance return 502. A renamed origin whose peer
answers with a redirect is therefore unavailable. For Gerrit the same live
binding check resolves the primary project locally. The result is
`isFork: false` and `upstream: null`. The local grant contains no Gerrit HTTP
credentials and the server makes no Gerrit REST requests.

`OPENCHAMBER_LOCAL_GIT_WRITES=1` authorizes explicit owner requests to
stage, unstage, apply one hunk, revert or commit. Use this only in the
isolated Linux fixture with a trusted checkout, linked administration
directories, user configuration, hooks and filters. No outside writers
or detached hook processes may share it. The launcher runs `/usr/bin/git`
with the isolated HOME and a fresh environment. Status, diff and background
refreshes do not spawn Git. Explicit stash and conflict inspection use Git.
Worktree routes 270 to 286 run `server/tree_git.c` on libgit2 in a server
thread, so validating, creating, checking, archiving and removing a checkout
need no Git program. Each command must match one listed shape. Any other
command, such as restoring an archive or inspecting submodules, still runs
`/usr/bin/git`, and nothing has happened yet when the engine declines it.
A cancelled command ends before its first lasting effect or completes. A
checkout that was not completely written is taken back.
The host serializes writes with identity changes and locks the common Git
directory across linked checkouts. A status read with `afterIndexWrites=1`
waits for the write and its fresh status check. If reconciliation fails,
the queue stays blocked until the runtime is restarted after inspection.

Selected commits use a private temporary index. A silent hook exit of 1
returns HTTP 500, just like a hook with diagnostics. The web fixture can
return 200 for the silent refusal despite an unchanged HEAD. Keep this
difference in the comparison. Run `git-index.mjs` with `main` after the
binary path to repeat the linked checkout checks on the primary checkout.

The same opt-in covers 29 local branch, stash, sequencer and integration
operations. The private profile belongs to one owner. Integration state
is keyed by common Git directory. A separate owner record pins the source,
scratch and optional destination directories and their Git administration
directories. Set `OPENCHAMBER_LOCAL_GIT_DESTINATION` to the canonical
primary or linked checkout holding the target branch. Keep it across
restarts. The command runner rechecks these identities under the common
lock. Client state selects the scratch path and revision only.

On `sessionsHeld`, retain the returned `state`, including `revision` and
`finish`. After a restart read it again from `integrate/conflicts`. A
`changed` response keeps the checkout. Never remove the journal or replay
a pick to repair an unexpected HEAD. Inspect the checkout and recorded
commit first. Only the exclusive disposable launcher with no sessions and
no upstream may assert `OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS=1`. This
fixture proves cleanup for an empty session set. Moving real sessions,
acquiring their holds and notifying live clients still require a host.

The 17 local `/api/git/worktrees` handlers use `octree` from
`domains/ocworktrees/lifecycle`. Each created checkout has a private
owner record under the profile. It binds the runtime, pinned checkout,
Git administration directories and directory identities. Query and body
directories must match these records independently. A registered Git
worktree alone grants no access. The primary checkout is never a cleanup
target. Use the same profile and runtime after a restart.

An ordinary checkout becomes ready after the runner verifies its HEAD,
registration and disk state. The initial response shows pending. An
unsupported start command records `RUNTIME_UNSUPPORTED` without executing
it. An interrupted pending record becomes `OUTCOME_UNKNOWN`. Inspect the
copy before checked removal and retry creation with the existing branch.
The isolated runner disables hooks and refuses external filters. Contributor
trust decisions, custom setup and teardown, remote provisioning, hydration
and live session moves require their own services.

A managed runtime removes or archives a checkout for the owner bearer after
it releases the OpenCode locations inside. Idle sessions keep their records.
A running session or waiting input inside returns 409, and so does another
write in progress. So does a move into the checkout queued in any session.
An interrupted session is idle but keeps its queue across restarts, so the
host reads every inbox, archived sessions included, and repeats this after
the checkout has left its public path. OpenCode refuses new moves from then
on. An unfinished `.json.move` record for the checkout also keeps it.

A process of the same user that works in the checkout, has a file open there
or runs or maps one keeps the checkout. The host never ends it. A running
OpenCode terminal is found before the locations are released, since that
would end it. Processes of other users, of other PID namespaces and those that
forbid inspection, such as gpg-agent, are not visible. Only the content
comparison covers their writes, up to the moment Git starts deleting.

Commits on a detached HEAD that no other ref contains return 409, even with
`discardChanges`. An ended request or a passed deadline puts the checkout
back at its public path. `discardChanges` also gives up ignored files. `deleteLocalBranch` deletes the branch through libgit2 only
while it still names the removed HEAD. Without a managed runtime, removal
and archival require the empty-session assertion and exclusive
control of writers. A connected external OpenCode server cannot provide
that exclusion. Removal and archival return 409 even for an idle, clean
checkout, without disposing locations on the external server.
The host compares paths, identities and contents at
admission, under the common lock and after moving the checkout to a private
path. Unless changes are discarded, it refuses ignored files. It always
refuses nested repositories, links, special files and scans beyond 8,192
entries, 64 levels or 64 MiB. If the public path is
occupied during rollback, retain the private copy for manual recovery.
Never retry a partial archive by overwriting its ref. Inspect both versions
and use a new archive ID to retain later changes. Restore requires a clean
managed checkout, including ignored paths. A blocked restore keeps the ref.

The disposable MOVE launcher pins `OPENCHAMBER_LOCAL_OWNER_MOVE` to one
visible idle session in the primary root. Use Git writes and an external
disposable OpenCode, with exclusive control of both stores. Keep fork, UI
and managed startup off. Send `POST /api/session/{id}/move-to-worktree`
with the owner Bearer, pinned directory header and JSON `worktree`,
optional `branch`, `startRef` or `existingBranch`, and optional `carry`.
This private route uses control admission without granting control writes.

Use one request per profile and repeat that request to resume. Keep the
same runtime, primary and profile. The private `.json.move` record contains
patches. A matching linked admin claim and ready TREE record let an intent
resume after a crash. A lost move response leaves source files intact.
Retry reads the actual location and checks the sealed destination before
cleaning the source. A conflict requires inspection of both copies. Keep
the journal and its siblings until recovery is complete. Only ordinary
unstaged files in a local checkout without setup or hydration are supported.

Connected Git account provisioning needs the source-control providers'
verified account and user list before the first profile listing, plus
connect, renewal and removal events. Reconcile under the profile writer
and publish changes only after durable storage. The disposable launcher
does not have these providers.

Account sync separately requires the account runtime's key subscription,
matching current sync credential, account channel, policy and enabled
namespace. A provider adapter must bind the trusted profile and config
paths, account, credential account, device and incarnation to one engine.
Keep credentials and key material in the provider and its authenticated
transport. Refresh the binding under the composer writer before scheduling
and before applying a round. Revocation retires the subscription and drains
in-flight writes before replacement. The scheduler alone cannot perform
key refresh, reconciliation, storage or transport. The local launcher
has no verified provider or round executor and cannot claim a synced state.

Git diff, file-diff, batch diffs, log and commit details run on workers
with threaded libgit2. Two 50 MiB media sides
can exceed 133 MiB after base64 encoding. Responses above 31 MiB use
32 KiB HTTP pulls so the 32 MiB worker reply limit still covers other routes.
The reactor owns a ticket per connection slot and request ID. Closing a
connection revokes its ticket, including while a worker is still reading.
HEAD on history routes runs the same checks and discards the large body
without reserving pull capacity.
Retained pull bodies share 320 MiB. Exhaustion returns 503 before sending
headers. This budget does not bound the Git reader's working memory.
The diff reader separately rejects inputs over 50 MiB per side or a complete
JSON response over 160 MiB with 413 `git_diff_too_large`. In a loopback-only
network namespace, `bash verify.sh git-budget` checks HTTP size, cancellation
and capacity recovery.
The Git reader sees HOME and reads the repository without running Git. Live
remote refresh is unavailable. Terminals start in the launch directory or a
confirmed project, with that project's environment and a separate host
environment allowlist. Restart checks the grant again. The pin
controls request routing, not filesystem isolation. A terminal is a real shell
running with the server user's privileges. Only use trusted disposable fixtures.

Every create, restart, exit and removal of a terminal sends
`openchamber:terminal-sessions-changed` with empty `properties` to the open
control and global WebSocket streams. Force-kill sends one for the whole
request, idle cleanup one per terminal. Joining a running terminal, resize,
appearance and output send nothing. `octerminal.take_changes` counts the
changes and the next tick announces them, so the exit frame of a terminal
comes before the event. The event names no terminal and is not replayed after
a reconnect: clients read the list again. Unlike Node, a stopping server sends
none, because its streams close first.

File list, stat, text and raw reads operate below the pinned directory. A read
is limited to 8 MiB. Name and content search respect Git ignores by default.
Listing opts in with `respectGitignore=true`. In a project inside a larger
repository that repository's ignore rules count too. Outside-file grants are unavailable.
Both searches accept a trusted absolute subdirectory. A canonical target
outside the pin, including a symlink target, is forbidden. `find-by-name`
answers 500 when the folder cannot be listed. For a project inside a
larger repository it reads that repository's index and ignore rules, and
`check-restore` answers 403 for a file outside the project. With `live=true` it
checks matches on disk and lists again when none is left. `GET /api/fs/git-dirs` (1780) finds
repositories below a folder without starting Git.
`POST /api/fs/reverted-folders/check-restore` (1781) only reads. It answers 501
unless this server started OpenCode, because an attached port can lead to another
machine. Search responses
use `no-store` even when validation fails.
For settings and archive overlays, the launcher creates a fresh mode-0700
`/tmp/opencode/oc-profile-XXXXXX` directory with `mkdtemp` and passes it in
`OPENCHAMBER_LOCAL_PROFILE`. The server verifies the canonical path, owner, mode
and separation from the working directory. Replacing the directory invalidates
its device/inode pin. Without a trusted profile, settings return 503 and
OpenCode reads receive no local archive overlay.

The settings reader serializes model visibility changes and composer edits.
Commands, snippets and disabled agents use the disposable CLI's configuration
roots. A successful snippet edit confirms local storage only.

The six `/api/config/agents/:name` operations share the MCP and warming
configuration lock. Only the owner can inspect or change an agent. The
host checks checkout trust before discovery and again before publication.
Project Markdown takes precedence over user Markdown, including declared
names in nested files. Removing a project override exposes the user entry.
JSONC edits write the complete document through `occonfig`; merging
the old document back would restore fields the user removed. Recompute
the revision from disk after a guarded JSON edit.

File edits reject links and ambiguous sources. A referenced prompt must
be a `.txt` or `.md` file inside the selected project or the user config
root. Stage both files and backups before replacing either target. On a
failed second write, restore only the inode this request published. A
concurrent replacement requires manual recovery. Two separate renames
cannot guarantee atomicity across a process crash. No agent runs as part
of these operations.

Session todos use the profile cache and revalidate the session and directory
before a history walk. The message queue stores a private, Blood-specific
checkpoint. Restored items can start the shared event stream before a browser
connects. Dispatch runs separately from the listener and waits for live
connectivity and idle evidence. A failed or corrupt checkpoint blocks writes.

`OPENCHAMBER_LOCAL_DIST` selects a disposable public UI build under
`/tmp/opencode`, disjoint from the project and profile. For the browser check
set `OC_UI_DIST`, `PLAYWRIGHT_MODULE` and `CHROME_BIN` for `bash verify.sh browser`.
Chromium signs in through the password form. With `OCPROCESS_TEST_BINARY`
also set, `bash verify.sh chat` runs the two-session
check against a managed OpenCode child and a loopback model. The first turn
uploads a text file through the composer. After the first complete paragraph
appears, Chromium closes the global message WebSocket through CDP. The model
waits for the browser to reconnect with its cursor before sending the rest.
The check compares both sockets' text and assistant ID with history after
reload, verifies the file bytes and a single delivery, and checks the ready
notification on the browser's control SSE stream. The model then holds one turn open while the
browser queues two messages, reloads and deletes the second. The first must
reach the model once after release, with neither message in the other chat.
In the other chat Stop must close an active model response. With the bundled
`serve.mjs` as `OCPROCESS_TEST_BINARY`, the browser also rewinds just the
conversation, restores it, then edits the prompt and sends it. The model
must receive the replacement without the discarded turn. A local file edit
must survive each step and the server restart. The browser continues the
same chat after restart, including when a stock CLI lacks this rewind mode.
Chromium also forks the full chat and an earlier answer, retries one
missing boundary, verifies the copied objective and pins, and changes the
agent, model and goal in one copy. After restart it sends separate prompts
to both copies and the original. Both original histories must return 401
after sign-out.
`CHAT_ACTIONS=1` exercises the registered `openchamber` tool from the composer.
The managed agent sees only the launch project in `projects.list` and reads
model preferences through the settings reader. A sibling project grant for
the browser does not extend the agent's scope. `session.fork` requires a
prompt and can copy up to a message. In the copy, Core handles a leading
slash command. Only `CommandNotFoundError` permits sending the original
text, including absolute paths. An uncertain reply identifies the existing
copy so the agent can inspect it without repeating the fork.
Agent dispatch and watch calls wait up to two seconds for the profile lock
when reconciliation is active. Only lock acquisition can repeat.
`session.messages` counts the offset from
the newest matching text and returns the selected messages in chronological
order. It and `session.status` read current activity from Core. The check
reopens the copy after restart and sends a turn with its selected model.

Set `CHAT_RECORD` to a new file to save hashes, counts and HTTP statuses.
`chat.mjs` owns the browser, profile and shutdown sequence for the entire run.
`chat/fixtures.mjs` supplies the same project paths and random markers to the
loopback providers and the browser checks. `chat/providers.mjs` keeps the
first provider error available to every later phase, including after a server
restart. Push and quota checks resolve their provider names only inside the
private network namespace. The phone gets the QR secret without an owner
token or a browser cookie.

`chat/sessions.mjs` observes the current socket's ready time before forcing
a reconnect. Closing the message socket leaves the control stream and Core
running. `chat/actions.mjs` records the resulting session and fork IDs.
`chat/restart.mjs` checks those same IDs against the reopened profile. For
`CHAT_WAIT=retry`, a database trigger blocks admission until both processes
stop. The later journal fault blocks atomic replacement after Core accepts
the request. Check the inbox as well as history so a queued input cannot
pass as a refusal.

To repeat both checks with an existing build, export `OC_UI_DIST`, set
`PLAYWRIGHT_MODULE` to the Playwright Core entry if not installed locally,
then run from the workspace:

```sh
OCPROCESS_TEST_BINARY="$(command -v opencode)" CHROME_BIN="$(command -v google-chrome)" \
  CHAT_RECORD=chat-proof.json bash process-check.sh /absolute/path/to/binary browser chat
```

## Trust and pairing

The server checks project configuration before managed startup and protected
OpenCode operations. A failed scan never grants access. Review the current
fingerprint at `GET /api/opencode/trust?directory=...`, then POST the directory
and fingerprint to the same endpoint. `activation=true` reviews disabled MCP
commands. A stale fingerprint returns 409. DELETE by directory revokes the
current approval. The stand uses a private atomic trust store. When running an
external CLI, describe its isolated environment using the `OPENCHAMBER_LOCAL_OPENCODE_`
prefix with `HOME`, `XDG_CONFIG_HOME`, `CONFIG_DIR`, `CONFIG` and `CONFIG_CONTENT`.
The managed CLI uses its own empty environment and isolated XDG directories.

The owner bearer and a signed-in browser manage devices under
`/api/client-auth/clients` and `/api/client-auth/pairing`, with the answers of
`server-frame/core-routes.ts`. A device key (phone, browser, other computer)
opens what a browser session opens on this loopback listener. It sees and ends
only itself and never adds, switches or purges others. It also uses planned Git
network operations and tracked item updates. The owner keeps source control
sign-in, managed SSH keys, one-step Git network routes, installing updates,
publishing pages, relay settings, machine links and desktop window routes.
Every request reads the
store, and `BrowserGrant.client` ties live streams to the device so ending it
closes them. Push registration still needs a browser session. Transports and
candidates never offer a LAN or relay address, because this server listens on
loopback only. Event delivery for an existing relay device does not offer a
new pairing route. The policy refuses kinds as `client-policy.ts` does.
`device_bearer` and `device_live` in `server/pairing.blood` answer for one
device without a cache, for anything issued on its behalf.

Other computers know this server by the thumbprint of the signing key in its
profile, with Relay on or off. `OPENCHAMBER_LOCAL_SERVER_ID` replaces it in a test.
POST `{"allowedClientKinds":["hub"]}` to `/api/client-auth/pairing/sessions`.
GET on the same path returns only public fields of pending invitations. A
device or paired hub cannot list them.
Redeem once at `/api/client-auth/pairing/redeem` with the pairing ID, secret,
`clientKind` and a distinct `hubServerId`. Revoke with DELETE on
`/api/client-auth/clients/:id`. Hub credentials do not authorize PTY, file,
trust, ordinary session or raw catalog access. For the satellite fixture only,
pin `OPENCHAMBER_LOCAL_SATELLITE_URL` to one disposable Git HTTP URL of the form
`http://127.0.0.1:PORT/NAME`. Start with a clean HOME, XDG_CONFIG_HOME and
`GIT_CONFIG_NOSYSTEM=1`. Use a fresh profile and an inert Git repository.
Enrollment and worktree allocation share one serialized machine. Satellite
session creation requires a body location and uses the fetched commit.

## OpenCode proxy

For ordinary Linux chat, the local listener manages an OpenCode child even
when Account is off. The launcher discovers the CLI or accepts a trusted
absolute `OPENCHAMBER_LOCAL_OPENCODE_BINARY`. With a disposable profile the
server creates its `opencode` subdirectory once and reuses it on restart.
It generates a password, starts the CLI before opening the listener and
checks authenticated `/api/info`. The descriptor sweep sets
close-on-exec on inherited descriptors above stderr, including for later PTYs.
Child exit stops the listener. Remove the disposable profile after the run.
For a permanent profile follow [A profile that stays](#a-profile-that-stays).

The private `OPENCHAMBER_HANDOFF` supervisor has a different listener.
Its prompt route accepts Account registry grants and returns 204. Without
an Account API it leaves that route unregistered. A 404 there says nothing
about local chat. The `managed` process check exercises the ordinary
listener through session creation, prompt acknowledgement, streamed reply
and history across a full restart.

`POST /api/config/reload` (1835, `server/opencode_restart.blood`) stops this
OpenCode and starts it again. Trust, the profile and the generated plugin files
are checked while the old process still works, and trust once more before the
new one starts. Requests that come during a restart get the answer of that
restart and hold no worker. After a failed start the server stays up, answers
500, reports the fault in `/health` and tries again after 5, 15, 30 and then
every 60 seconds. SIGTERM ends a restart at any point. An outside OpenCode is
only asked whether it answers, and the reply says `requiresManualRestart`.

An unexpected exit of the managed child fences its port and asks the same
restart lane to replace it. The listener and browser sockets stay open. The
`managed` check kills the child between two turns and checks both histories
and the live subscriptions after recovery.

The port and the password change with every restart. `config.upstream` and
`config.upstream_auth` keep the values of the first launch and only name the
managed OpenCode. `http.Client` and the pipe lane replace them on the way out,
so a request built with `signed_request` needs nothing. Code that opens its own
`http.ClientReactorCore` passes the request through `opencode_send`, and code
that writes the port or the password itself takes them from `opencode_here`.

Alternatively the launcher can start a separate disposable loopback OpenCode
instance and database per directory. Only then set `OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1`,
`OPENCHAMBER_LOCAL_OPENCODE_PORT` and `OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION`
with that instance's Basic authorization header. Without those settings an
authenticated proxy request gets 503 before any upstream connection.
The flag is an assertion by the launcher. OpenCode can return sessions by ID
and events across directories on the same instance despite the directory header.
Never point this stand at a shared instance.

`ocproxy` selects allowed reads and SSE streams and validates session creation,
manual model selection, prompt and interrupt POSTs. With a trusted profile,
Auto asks the classification source the user picked, or the administrator's pin
in enterprise mode, and no other. A test points the custom endpoint at a
loopback classifier. The recap and suggestion gate follows the same choice.
History reads share a 2500 ms budget across up to eight pages.
Trust and the sender are checked again before and after the 4000 ms
classification request, which includes the address lookup. The routing
lock is held meanwhile, so sends and model changes in other sessions wait.
The next switch waits for evidence of the preceding Auto selection in history.
Without a usable source, prompt, command and form sends require
an explicit fallback in `routing.json`. Without one they return 400 before any
upstream request. Without a trusted profile, selecting Auto returns 501.
`/api/routing` edits `routing.json`. `/api/routing/token`, `/api/routing/classifier`
and `/api/config/machine-classification` edit the classifier described in
`domains/occlassify/DOCUMENTATION.md`. A paired hub is refused on all of them.
The server builds a fresh upstream request with
trusted credentials and a 1 MiB request body limit. No client credentials,
cookies or arbitrary client headers are forwarded. `http.PipeLane` owns response
backpressure and cancellation for reads including SSE. List, active, archived
detail and part-shell projections hold the head until valid JSON arrives, with
a 16 MiB input limit, 32 MiB output limit and 64 MiB total buffer budget. Output
advances by 16 KiB per refill. Connect, header, idle and total limits are 1, 5,
5 and 10 seconds. Plain messages bypass projection. With a trusted profile,
the unread baseline overlays session lists and details after archive metadata.
Unarchived details with an ETag keep the original body and validator.

Named MCP sign-in uses `mcp-oauth-assignments.json` in the private profile.
Only a matching name, port and redirect permit replacing generated routing.
Keep deleted servers' reservations. Publish the assignment before updating the
selected config and check the redirect Core actually used before accepting a
callback. The public callback consumes the live name and state once, independent
of the current project. Forward only OAuth query fields to the bound loopback port.
For browser sign-in behind a local HTTPS proxy, set `OPENCHAMBER_PUBLIC_ORIGIN`
to the exact browser origin, for example `https://chamber.example.org`, and
configure a UI password. Use the loopback upstream Host, preserve Origin and
overwrite `X-Forwarded-Host` and `X-Forwarded-Proto` with the public authority
and `https`. Strip other forwarding headers. Only this pair is admitted, and
an OAuth start must also carry the pinned Origin. The cookie is Secure. This
path is disabled on the Docker wildcard listener. Only the owner's bearer
without a cookie can supply an unpinned address for an MCP start. A relay
device can use the pasted address. `credential.mjs SERVER https` exercises
browser sign-in and automatic callbacks across two projects.
Managed plugin permission collection is unavailable.
Agent switches remove stale extension instructions before forwarding.
`/api/global/event/ws` and `/api/event/ws?directory=…` share one `/api/event`
reader. It seeds hidden IDs and serializes replay with live delivery. A
directory subscription defaults to the launch folder and ends on revocation.
It replays only that folder's frames, using their placement at delivery.
Each socket negotiates `heartbeat` in milliseconds (15,000 to 30,000).
During a Core outage, global readers that requested a heartbeat receive
`upstream-unavailable` instead. A disconnected upstream invalidates the old
cursor. Readers receive `ready` when the replacement stream opens. The server
warns once above 12 MiB of unsent data and closes with 1013 above 16 MiB.
Only a successful upstream SSE handshake
resets pending quiet marks and running guards. Closing a subscriber leaves the
shared reader intact. The direct SSE proxy remains separate.
`/api/sessions/status` and `/api/session-activity` use admitted events and
complete active reads. A late read cannot overwrite newer live transitions.
While OpenCode is down, the event feed asks again after 250 ms, doubling to at
most 5 s as web does. The first event other than `server.connected` resets the
pause, and so does a stream that lasted a second. Unlike in web, streams that
end at once without an event keep slowing down. In a managed launch
`assist_root` always holds the feed, even with recaps and suggestions switched
off, so a feed that is down keeps asking after the last window closes, as
background services do in web. Where `assist_root` is empty, a feed that is down
stops asking once nothing needs it. A working feed stays open.

After upstream SSE reconnects, a single asynchronous active read reconciles
the directory even if no browser requests a snapshot. Failures and partial
responses preserve observed turns and retry with capped backoff.
`POST /api/session/:id/view` forwards only a positive safe integer `idle`
to the pinned upstream. Read overlays do not write watermarks.
For manual unread marks the metadata route accepts only `openchamber.markedUnread`
with a timestamp or null. It serializes the read and replacement, preserves
other fields and reports success only after OpenCode confirms the update.
A compact request from the browser does not yet fetch the pre-compaction
session times. A lead's sleep compaction does, so a lead that was read stays
read.

## Lead sleep

`server/lead_sleep.blood` ports `session-lead/runtime.ts` from web. It has no
route or tool action: the end of a lead's turn and every connect of the event
stream set a timer, and `leadsAutoCompact` turns it off. `lead_sleep_loop`
runs apart from the prompt queue, one lead at a time.

- The timer waits for the provider cache plus 30 seconds. Then settings,
  model and history are read again. A context under 200,000 tokens (three
  quarters of a smaller window), a kept-warm, busy, archived or reverted lead
  and a lead with waiting OpenCode input are left alone.
- The last checks and the request run under the project's result lock, which
  archive and restore also take.
- The request carries its own message ID. The note's cards are saved first as
  `leads/<id>.sleep.json`, because a compaction waiting in OpenCode's inbox
  outlives this process. Web keeps them in memory and gives the model's
  summary after a restart.
- A refused request removes the note and the quiet mark. One without an answer
  in 10 seconds may still run, so both stay and expire after 2 minutes and 30
  seconds.
- The plugin's `compaction` hook asks with `{leadCompaction, sessionID}`. Only
  the running compaction with the saved ID gets the note, within 2 minutes,
  and removing the file hands it out once. Any failure leaves the summary to
  the model.
- OpenCode settles an interrupted compaction as failed. The lead is still
  large then, so the next connect puts it to sleep again.

## Voice settings and speech

`server/voice_reads.blood` answers `/api/voice/key-providers`,
`/api/voice/opencode/models` and `/api/tts/status` (1710-1712) with the
web's JSON. The model list belongs to OpenCode's own
config folder, as on the web, and needs OpenCode 2.6.0. The speech status says
available when `/api/tts/speak` works without a key from the window or from
`voice-keys.json`: change both together.

`server/say.blood` owns `/api/tts/say/status` and POST `/api/tts/say/speak`
(1713, 1714). The managed host applies the local voice binding and bearer
checks. Only macOS runs `/usr/bin/say`, passing the text after `--` and
removing the private M4A after each request. Other systems report unavailable
and return 503 for synthesis. In auto mode, `languageSample` takes precedence
over the spoken text. A matching language preference wins over the requested
voice, then the server looks for an enhanced or premium voice in the locale.

`server/voice_speech.blood` has the speech routes (1815-1823):
`/api/tts/speak`, `/api/voice/opencode/speech`, `/api/tts/voices`,
`/api/tts/voices/approval`, `/api/voice/keys` and three addresses that only
answer that they are gone. Keys live in the profile's `voice-keys.json`, which
web reads and writes in the same shape. They answer as the web server does:

- `keyId` is a keyed digest of the provider's key. Its secret lives as long as
  the server, so an ID from before a restart is refused. An approval is bound to
  an origin, a login and a digest of the key's bytes.
- Addresses match by `URL.origin`. Nothing follows a redirect.
- Enterprise mode allows only a speech server on this machine, and no OpenCode
  speech. A remote custom server needs the desktop app or
  `OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS`.
- `OPENAI_API_KEY` and `OPENAI_BASE_URL` of the server's own environment apply
  to speech without a custom server, as in the web's OpenAI client.

OpenCode speech waits up to ten seconds for the config folder's plugins. A folder
that has just started ignores the server address in its config, and OpenCode
would send the text and the key to the provider's usual host. When OpenCode
cannot decode what a provider sent, the answer is 502 with
`reasonCode: 'provider_response_unreadable'`. The window translates that code.

Speech may take minutes, so it waits in its own line with four workers. A client
that leaves ends its request to the provider, and so does a stop.

### Dictation

`server/dictation.blood` keeps the streams of `/api/dictation/ws` (442) and is
the web's stream manager in one place: order of chunks, pauses that divide a
long speech, resumption on another socket, the last text kept for a repeated
start, and the time a finish may take. `dictation_audio.blood` resamples and
finds the pauses. Nothing there waits. `voice_tick` applies finished work on the
server's own beat.

`dictation_work.blood` does the slow part in four lanes: a request to the user's
server, to OpenCode or to the engine of this machine, and the correction by a
text model. Only one lane at a time asks the engine, so a dictation through a
server never waits behind a local one. A request ends when its dictation does.

### Local models

`speech_models.blood` is the catalog with the web's ids, folders and order.
`speech_download.blood` fetches into `<profile>/speech-models` (2600, 2601), the
same folders the web server uses. The release contains no weights.
`speech_tree_data.blood` and `speech_kokoro.blood` pin each address, size and
SHA256. The groups of `speech_tree_assets` keep the web's order of download.

- A download goes to a private `.staging-*` folder beside its destination and
  is renamed in one step after every check. Stopping the server cancels it.
  A link in place of the models folder is refused.
- Archives unpack with the system's `tar`, and `.tar.bz2` needs `bzip2` there.
- Recognition (Parakeet, Whisper, Qwen3 ASR) and the Kokoro and Piper voices run
  in `speech_worker.blood`: the server starts itself with the one argument
  `speech-worker` and exchanges lines of JSON. Sherpa ends its process on a
  broken model, and then only the worker ends. What it wrote goes into the error.
- Supertonic, Qwen TTS and Holos bring their own Python. This is the only code
  the server runs from the profile. `voice_engine_start` calls
  `speech_tree_verify` before every start: interpreter, packages and scripts are
  compared with a digest built into the server, weights by type and size. A
  change made earlier is refused with an offer to reinstall. Another program of
  the same user could still replace a file between the check and the start. That
  is accepted, because such a program can already run any command as this user.
- The Python process gets `-I -S -B` and an environment with only `LC_ALL`.
  Projects, `PATH` and requests never choose the interpreter.
- `speech_programs.blood` holds upstream's Python programs byte for byte. The
  test compares their SHA256, so copy a change from upstream whole.
- Every engine keeps at most one process. It ends after five idle minutes, on
  removal and at shutdown.
- A missing Kokoro, Holos or dictation model starts its download and answers
  `model_download_in_progress`. The other voices need a decision in Settings and
  answer `models_missing`.

## File upload

`POST /api/fs/upload` (1705) takes one raw `application/octet-stream` body, as
on the web. The HTTP package buffers whole bodies in memory and ends a request
after a minute, so `upload_intercept` admits the head and takes the socket
before any body is read. It repeats the checks of `check_head`, which never runs
for this route: change both together. Four lanes in `server/file_upload.blood`
then copy the body to disk through one 256 KiB buffer each. A client may stall
for 60 seconds.

Uploads beyond the four wait in `server/upload_desk.blood`, up to 128. A waiting
body stays in the client and the kernel, not in the server's memory. Past that
the answer is 503 with `Retry-After: 1` and no file. A sign-out answers waiting
uploads with 401 without waiting for a lane.

Closing a socket that still receives bytes resets it, and the client can lose
the answer. A client refused by a sign-out therefore gets the end of the answer
at once, and its bytes are dropped for up to 2 seconds. A client that needs
longer to notice, or has already closed, may see only a broken connection.

`OPENCHAMBER_FS_UPLOAD_MAX_BYTES` sets the limit, 100 MiB by default. A larger
declared length is refused before the first byte is read. A refusal is sent at
once, and the rest of the body is read and dropped so the browser can see it.
Access, profile and root are checked again before the file gets its name.

A request that names a ready worktree of the launch project uploads there.
`checkout_open` is the one rule for that. It runs again before the file gets its
name, so a worktree removed or replaced during a slow upload receives nothing.

### Chat attachments

`POST /api/experimental/fs/write` (1708) goes to the configured OpenCode, as in
the Node server, whether this server started it or not. OpenCode picks the path
rules, writes the file and answers. `server/attachment.blood` moves the body
through an upload lane in 256 KiB pieces and sets no size limit of its own. No
other `experimental` path is opened.

Access, profile, root and project trust are checked before OpenCode hears of the
request, and again before the end of the body is sent. OpenCode writes only a
whole body, so a sign-out, lost trust or a client that leaves means no file.
After the end is sent, OpenCode may save the file even if nobody waits for it.

OpenCode's status, body and headers are passed on, without the headers
`proxy-headers.ts` keeps back. Without an answer the client gets 503, or 504
after `OPENCHAMBER_PROXY_TIMEOUT_MS`, 4 minutes by default and 0 for no limit.

### Integration and harness notes

Git LFS transfer runs only through `transfer.sh`, with neither an ambient credential nor an external Git or LFS server available to its processes; the metadata comes from a preceding authenticated `git-lfs` fetch. The Linear check verifies Core's actual outcome after a later event has passed the same delivery queue because the active list hides revoked sessions. The guest-account check connects the account and persists grants when policy changes. The guest-launch migration reads sparse fields written by web's `writeExtensionStoreUnlocked`; an old web grant, folder or notification setting does not authorize the new snapshot.

Combined SCM create variants match the payloads sent by `PullRequestSection`: selecting another upstream changes the target project, never the bound remote or acting account. Combined SCM operations run in a private network namespace with only loopback and an absolute server path. In the account-devices issuer, a browser device never opens a channel, a visitor at instance-login is always signed in, `undefined` identifies the owner, the service sends a browser only to an address the machine advertised, every request answers 503 while the service is down, and a change to the owner's access ends earlier sessions at the next heartbeat.

The repository harness uses `unshare -Ur` so namespace root can read the mode-000 fixture, hands off the profile after exit, and concurrent worktrees share only Git state. The machine OAuth usage check runs with `isolated.sh` and restarts the owner to force a fresh collection past the 60 second successful-read cache; one checkout acquires a new project ID as after `git init`, a snapshot ends at its marker rather than when Core closes the socket. The isolated HTTPS harness supplies a private CA and host mappings. Cold chat keeps the attachment inline in the same user message as the prompt, observes the first sidebar read on each fresh login because a retry can hide an empty-index 503 before and after restart, and history can show "Local" before the composer has a model. Only the Git common directory is shared across live servers.
