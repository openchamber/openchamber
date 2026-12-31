# UI Stores

## Purpose

`packages/ui/src/stores` contains app-level Zustand stores for persistent UI state, runtime state, and feature caches.

Not all state in the UI belongs here.

Use a store when state is:

- shared across distant parts of the app
- needed outside a single component subtree
- cache-like and keyed by runtime identity (for example directory, branch, session id)
- updated imperatively from multiple surfaces

Do not put high-frequency local component state here just because it is convenient.

## Architecture

Session destination registration is owned by `sync/session-admission.ts`.
`useProjectsStore.adoptSessionProject` appends only a server-confirmed project,
or adds a VS Code workspace folder after fingerprint trust has succeeded. It
never activates a project or replaces the registry from a partial response.
It returns the folder the server confirmed. If registration requires approval, the store asks for the named folder and retries once without holding a network slot while it waits. Joining a pending registration cannot drop a deliberate open's navigation guard or impose it on an existing background move.

The server serializes this append with settings saves. A failed request leaves the list and current navigation unchanged. VS Code workspace-list updates with an unchanged active project do not reset the selected directory.

A confirmed append also joins the current projects array to the existing
debounced settings mutation queue. This replaces an older pending manual-add
snapshot and records newer intent before an in-flight settings response can
reconcile. The resulting write preserves both manual and automatic additions
without changing the active-project pointer.

The OpenCode import option of `addProjects` saves new entries and the instance's
completion flag together before publishing projects. Settings synchronization
supplies the validated result; failure leaves the existing projects intact.
Ordinary folder addition keeps its existing optimistic behavior. The import
suggestion's lifecycle belongs to `components/session/project-import`.

Icon discovery for an added folder joins the debounced settings write and starts
after it succeeds, because the discovery route finds the project in the server's
list. A failed save starts no discovery. The answer contributes only that
project's icon, never the list: the search can outlast changes made in this
window. The list holding the icon is then written, because a full-list write
already queued or in flight lacks it and would erase it on the server.

There are multiple store categories in this directory.

### Catalog refresh

`catalogRefresh.ts` re-reads the lists Settings and the composer show — agents,
commands, skills, MCP servers, plugins, providers — when OpenCode reports that
it rebuilt a catalog. The sync layer calls it from `reloadCatalog`; see
`packages/ui/src/sync/DOCUMENTATION.md` for the kind-to-list table. There is no
pending-restart queue: config mutations take effect as soon as OpenCode has
re-read the file, and only the OpenCode binary path restarts the server.

The agents store counts load generations: `invalidateAgentsLoadCache` starts a
new one, and a load never joins a read that began in an older generation. It
waits for that read and reads again, so a refresh after a delete cannot be
answered by the read the delete itself started.

Agent refreshes keep the ambient project and each location that raised the
catalog event in the same batch. Settings can show a different project from the
app, so refreshing only the ambient cache leaves its list stale. Invalidating a
directory retires the Settings store, the composer store and the shared client
request for that key. Their older responses cannot restore a pre-change list or
stamp a fresh TTL over the replacement request. A runtime switch clears the
directory maps and rejects loads captured from the previous runtime.

### Why command refreshes retire an in-flight read

A cold OpenCode location can answer with no commands before announcing its
completed catalog. Command events refresh the ambient project and every named
location, so an open draft's list updates even when it belongs to a worktree.
A command invalidation marks that directory's pending read
obsolete; it publishes nothing and all its callers await one replacement read.
Joining the old read would keep the empty list even after `command.updated`.
Empty answers remain visible but receive no freshness TTL, so reopening the
menu can recover immediately if the event was missed. Nonempty lists retain
their TTL, and no timer polls for commands.

A same-runtime load retired by a catalog change waits for the replacement list before it returns. A create or delete waiting for that read therefore keeps its successful result; the retired response itself publishes nothing. A runtime switch still returns failure instead of joining work for another runtime.

### Why a configuration reload reads only the active directory

A manual configuration reload used to refresh every saved project's provider and agent catalog. On OpenCode 2 each directory-scoped read boots that location's service graph and MCP fleet, so a reload with a dozen projects turned one restart into a dozen startups; the active directory's model, provider, agent and session requests sat behind them and returned 503/499 (#6815). The reload now reads only the directory the user works in. Every directory is still taken out of the 30-second freshness window and every read started before the reload is retired, so the other projects re-read when the user next activates them. Their loaded snapshots stay in place, so a background project never shows an empty picker while it waits. The Settings page open during the reload re-reads its own project through `catalogReloadRevision`, which covers the one other directory the user is looking at without booting the rest.

### Why catalog bursts share resource refreshes

A config save announces several catalog kinds. `refreshStoresForCatalogKinds` unions their tasks before invalidation, so config plus agent or command refreshes each corresponding directory once, and config plus provider plus model refreshes providers once per directory. Concurrent batches count invalidation revisions per resource, scoped to the SDK instance and the directory owners. A revision received during a request earns one trailing read using the latest batch's callback, including its active-directory follow-up; all invalidations during that read coalesce again. Callers wait for the latest revision's read. Entries leave the map when settled; a later edit still refreshes. Agents and commands retain the ambient project and event locations without reading unrelated directories. Providers retain the composer's active catalog directory and event locations. Credential changes use those same directory owners for both the immediate read and the delayed model-discovery read. Separate refreshes per kind were rejected because their invalidations retired each other's fresh reads.

### Why provider refreshes keep the composer's directory

Providers with no project selected reads the global catalog (`null`).
Keep it in the refresh while that page is open, including the delayed
credential read. Account-only listeners omit the directory: they need the
notification but do not own a model catalog.

An untargeted Chat draft reads the Chats root while Settings can show a project. Refreshing only the active catalog left the mounted Settings list stale after a successful provider connection. Refreshes now include the event locations while retaining the composer's catalog owner; using the ambient project alone would leave the Chat draft stale. OpenCode announces a credential change without a location, so an open Providers page also registers its Settings directory with `subscribeCredentialChanges`, and that directory takes part in both credential reads. Deriving it from the stored Settings project was rejected: it would start that project's MCP servers while no page shows it. The delayed credential read also covers a catalog activated during the wait, once, because its first load can precede model discovery. Reading every known catalog was rejected because each OpenCode read starts that directory's MCP servers.

A global config event also refreshes the provider catalog of the open
Providers page. Its config policy and provider cards then reflect the same
edit even when Settings and the composer show different projects.
The same reader notification also fires for integration status changes.

Models.dev metadata enriches every catalog independently of agent/config
contents. Catalog events and explicit config reloads retain it. A runtime
switch or explicit metadata invalidation clears it; an obsolete metadata
completion cannot publish or clear a replacement request.

Plugin catalogs carry `loadedDirectory` and `loadedRuntimeKey`, the owner of
the installed list. The editor waits for that directory's catalog before hydrating a draft;
plugin IDs alone are not unique across projects. Catalog requests and their
TTL caches are scoped by runtime and directory. A response for a superseded
owner cannot replace the catalog or finish the current owner's loading state.

### Feature cache / query stores

#### Provider quota visibility

`useQuotaAutoRefresh(visible, allProviders)` registers demand only for a mounted,
shown quota readout. A header button, cached results, and a closed popover do not
create demand. Work status passes its panel visibility through the section list,
including the transition period before its content unmounts. Its collapsed Usage
heading still shows a quota, so it remains a readout. Settings Usage requests all
providers; other readouts request the user's enabled dropdown providers.
If Work status discovers no configured providers, it renders nothing and releases
its demand until a credential change invalidates that discovery. An enabled native
tray seeds the dropdown providers once after runtime initialization when no sample
has loaded. Opening its menu requests the same selection through the shared
15-second freshness window, including with a hidden or minimized renderer.
The tray has no quota interval. The menu can initially display the cached sample;
the renderer pushes its updated snapshot when the fetch completes.

The first visible readout refreshes immediately after runtime initialization.
One shared three-minute interval runs while any readout remains visible. Opening
again within 15 seconds reuses the last attempt, including a failed attempt, so
flicking a popover does not hammer providers. Opening Settings after a narrower
readout also loads the providers that readout did not request. Runtime switches
and credential changes invalidate this freshness window and old-account samples.
A credential event with no visible readout only invalidates samples.

The usage providers installed extensions serve (`extensionProviders`, from
`GET /api/quota/extensions`) are read with the instance's settings on the first
load for a runtime, and again when the server announces
`openchamber:quota-providers-changed` or the event stream reconnects; a failed
read keeps the list it had. A provider that leaves takes its results, errors,
in-flight request and page selection with it. A provider that arrives is
fetched once as soon as the instance has loaded, whether or not a readout is
shown: the change follows the user's own action in Extensions, a readout opened
right after would sit inside the freshness window without it, and a Work status
panel that found no configured provider has no demand left to bring it in.

Hidden documents stop the interval. Electron uses native window visibility
because Chromium can report `visible` for a hidden window when background
throttling is disabled. Capacitor additionally uses App foreground state. A
visible but unfocused window remains eligible. Queued refresh work rechecks
visibility before provider requests, including after loading Settings. Requests
already sent may finish and populate the runtime-scoped cache.

##### Why refresh belongs to readouts

The always-mounted header previously kept a quota interval alive even though it
showed no provider quota. Readout-owned demand removes those idle provider and
OpenCode requests while retaining refresh for a Work status quota that stays on
screen. Settings and first-load readiness share the same store loader so opening
multiple readouts coalesces provider requests.

#### Usage per machine

Usage is read from one machine at a time: this computer (`null`) or a paired
machine by id, through the `/nodes/<id>@settings` route directory. Everything a
read produces (results, extension providers, loading, errors, the in-flight
requests, the provider-list request, runtime loads and the freshness window)
lives in that machine's scope, `scopes[quotaScopeKey(machine)]`, keyed by runtime
and machine. One machine's numbers, account labels or failures therefore never
show for another, and the same provider on two machines is two requests. The
display settings (mode, shown providers, selected models) stay global: they are
how this window shows usage, not a fact of a machine.

Readouts name their machine: Work status and the phone's session metadata use
the machine of the session they show (`nodeIdOfLocation` of its directory),
Settings → Usage its own picker (`useUsageMachine`), the desktop tray and the
Android widget this computer. `useQuotaAutoRefresh(visible, allProviders,
machine)` registers demand per machine; each visible machine refreshes on the
shared interval with its own freshness window.

A machine that answers the provider list with `needs_update`, a refusal or an
unreachable machine sets its scope's `unavailable` (`outdated`, `forbidden`,
`offline`) and keeps its last figures; the next successful read clears it.
Readouts show those figures as last known, and Settings → Usage shows the
machine-unavailable state instead, never this computer's figures in their place.
Credential events and the Claude home change come from this computer's own event
stream, so `reconcileClaudeSelection` touches only this computer's scope; a
credential change clears every scope's samples because the provider pages can
edit a machine's accounts.

##### Why keyed scopes and not a second store per machine

A store instance per machine would need its own lifecycle (creation, eviction,
runtime reset) and every readout would pick an instance before reading. One store
with keyed scopes keeps one runtime reset, one generation check against stale
answers, and lets a readout switch machines by changing a selector argument.

#### Usage model selection

`selectedModels[provider]` (persisted as `usageSelectedModels`) lists the model
rows the compact readouts show: Work status, the mobile sidebar and the phone
widget, all through `selectVisibleModelEntries`. An empty list shows every row.
A saved list shows only the rows it names; for OpenCode Zen alone, a list that
names no current model shows every row, because Zen once listed OpenCode Go
models and selections saved then name none of today's.

Each checkbox in Settings → Usage shows whether the readouts show that model,
and a flip starts from the rows shown now (`toggleVisibleModel`): with nothing
saved, hiding one model saves all the others. The last shown model's checkbox is
disabled, since saving an empty list would show every row again; the provider's
"Show in work status panel" switch hides it entirely.

##### Why a checkbox follows visibility and not the saved names

The checkboxes once showed whether a name was saved. With an empty or stale Zen
selection every box looked off while every model showed, and clicking the one
model a user wanted gone showed that model alone. Storing a hidden-model list
instead was rejected: it changes the persisted format, and Settings already
fills a new provider's selection with its default models.

`useFileSearchStore` keeps OpenCode's indexed file results first. Non-default
hidden/gitignore options also request `RuntimeAPIs.files.search` and append
unique paths up to the caller's limit. Directory searches remain indexed.
The merged answer is cached under its runtime/directory/query/options key.
The indexed part goes through the plain search's own cache and in-flight entry,
so a caller may ask for the plain search first to show its hits before the
supplement answers, with one OpenCode request between them; the supplement walks
the project and runs Git in every checkout it meets, which can take seconds.
An indexed-search failure rejects. A supplemental failure logs a warning and
returns the indexed hits without caching the partial answer, so the next search
can retry the supplement.
A caller may pass a `signal`. The walk stops once every caller waiting for it has
aborted and none came without a signal; the composer's `@` list aborts on each new
query. A stopped walk leaves the in-flight list at once, so the same query asked
again starts over. Its partial answer is not cached and logs no warning.

The Stats page keeps its reports in a feature-local store, `components/views/usage/usageStatsStore.ts`: keyed by runtime, range and project, in memory only, never refetched on its own once a key has a report, cleared on runtime switch. A failed refresh keeps the cached report. The Today range (`1d`) is the exception: a report whose read started on an earlier local day is dropped together with its tool calls, including a tool read still running, and read again, on the first load after the day changes, while the page stays open and when it becomes visible. Its failure shows the error state, so yesterday's totals never stay under Today. The report is requested with `tools: "none"`; tool calls, which make OpenCode scan every tool call in the range, load on request under the same key, over the loaded report's own window. Once the user asks for them, every report shown later in the app session fetches its tool calls after it lands. A failed tool read shows an error with retry and never reads as zero calls.

PR status reads share the aggregate background-network budget as well as their PR-specific cap. Command discovery gates each scope/config read, including body decoding, rather than only gating the initial SDK list. Command reads have a bounded deadline and abort on runtime reset. Reset clears server-derived command caches and invalidates late reads and mutation responses while preserving unsaved command drafts.

These are the most performance-sensitive.

- `useGitStore.ts`
- `useGitHubPrStatusStore.ts`
- `useWalkthroughStore.ts`
- `useFilesViewTabsStore.ts`

These stores act like centralized keyed caches. UI should consume narrow slices from them instead of re-fetching the same data in multiple places.

`useQuotaStore` keeps the last authoritative provider results separately from
`refreshErrors`. Transport failures and configured-provider errors preserve the
last usage sample and its timestamp. An explicit unconfigured response replaces
old configuration; a first-load transport failure leaves it unknown. Concurrent
refreshes share one request per provider, except after a provider-account switch,
which passes `invalidate` to ask again rather than join a request that still
describes the account being switched away from. Runtime reset aborts those
requests, and generation checks prevent their completions from changing the next
runtime.

`invalidate` also decides what happens to the last sample when a refresh fails.
A periodic refresh keeps the previous numbers, because that sample belongs to
the same account and a blip should not blank a surface showing real data. A
refresh after a switch does not: the sample is the account just left, so keeping
it would show one account's usage as the new account's, which reads as the
credential never changing. The entry is replaced by the new account's failure.

A switch is picked up from OpenCode's credential event stream, including changes
made by another client. Every event immediately bumps the quota generation,
aborts pending requests and clears samples, even while an earlier credential
refresh is pending. This invalidation bypasses catalog refresh coalescing so a
previous account's answer cannot land in the new account's readout. Visible
readouts request their replacement selection; a hidden tray waits until opened.
Saving or removing `CLAUDE_CONFIG_DIR` in General Settings follows the same
invalidation through `openchamber:quota-credentials-changed` on the control
stream. Every connected client drops only the Claude sample and pending Claude
read (`reconcileClaudeSelection`), including when the selected home cannot
supply credentials; other providers keep their numbers and requests. A
provider-list answer requested before the change no longer decides Claude, and
with no readout visible the store forgets it loaded, so the next readout to open
reads Claude again.
Claude results carry a non-secret `selection` revision of the home they were
read from. A failed refresh keeps the previous sample only while that revision
matches, so a home changed during a control-stream gap, or edited in OpenCode's
service file without any announcement, replaces the old account's numbers on
the next read. A reconnect therefore rereads Claude when a readout is visible
instead of clearing every provider.
`lib/quota/fetchQuota.ts` validates response payloads and bounds the complete
request, including JSON body delivery. Compact usage cards and Settings display
refresh errors alongside retained data. The mobile popover makes at most one
refresh attempt per opening, so a failed first load cannot create a retry loop.

`useSmallModelStore` answers one question: can OpenChamber's background model
(the Small Model) run right now? `GET /api/small-model` says `available: false`
on, for instance, a fresh install on OpenCode's free tier, where chat works but
a stateless generation has nothing to run on. Session renaming, the session goal
and the walkthrough depend on it, so their entry points read the store through
`hooks/useSmallModelAvailability` and show a disabled control with the reason
instead of failing after the click. Session renaming reads `titlesAvailable`
(`useTitleModelAvailability`), because a title model picked in Settings can run
while no small model exists, and names the model of the session's last reply,
because the title falls back to it. Cached per runtime + directory + session
model for a minute, refetched only while the control that asks is open; a config change
(provider login, settings save) or a runtime switch drops every answer. A failed
or malformed fetch keeps the previous answer: an unreachable server is not
evidence that the model went away. Callers with a graceful fallback (a note kept
verbatim, a reply spoken in full) do not consult it; they silence the 404 on
`requestSmallModel` instead. A folder-trust refusal (403
`opencode_trust_required`) on `requestSmallModel` shows the server's
instructions for the folder, never the model-settings advice: the model is fine,
the folder is paused.

### UI state stores

`useUIStore.ts` composes the action groups and persistence in `ui/`. Its public
exports stay at the original path. Ownership and composition invariants are in
`ui/DOCUMENTATION.md`.

`useUpdateStore` projects desktop package readiness by version. A failed native
check preserves the offered package; a successful no-update result clears its
readiness. A changed offer clears readiness while an active download remains
locked until its promise settles. Completion can mark only the version that
download started for as ready. Electron owns the installer record and its
process-wide download lock. A desktop check that carries `installFailure`
projects it through `getUpdateInstallErrorMessage` into `installFailure`, keeps
its `installFailureId` for the notice and its `installFailureVersion` for the
release the attempt was for, and clears all three on a check without one, when
a restart attempt starts and when an idle install runs; the installer drops the
record when that attempt actually begins, so a restart that was cancelled
before it began leaves the earlier reason in place. The dialog shows the reason
only while the offered release is the one it was for, a live error takes
precedence over it, and `useUpdatePolling` announces it once per failure, after
the main process hands that failure to one window.

In the web runtime a failed server check sets `error`: the server's `error`,
also in a 200 answer, the HTTP status, or a message that the answer held no
valid result. Only the newest web check publishes; an older one that answers
later resolves with the newest, because callers read the store afterwards. A
failure also drops the last offer, because
the server's install reads the saved channel again and a channel switch whose
check failed would install a release the dialog does not show.
`checkConnectedServerForUpdates` throws on the same failures, and the UI passes
them through `getUpdateCheckErrorMessage`. About and the desktop instance menu
then show the failure instead of Up to date.
The desktop, VS Code and mobile store checks take only the poll interval or an
app offer from that answer and still read a failure as no result.

### Why update checks keep the download lock

A check can offer B while A is still downloading. Keeping the lock until A
settles prevents a second download from sharing the updater's mutable state;
version matching prevents A's completion from enabling B's restart button.

Absolute context-panel file targets retain filename edge spaces, including in path-derived tab deduplication keys. Trimming a resolved target would open or reuse a different file; relative text inputs still receive the existing whitespace cleanup.

`useFilesViewTabsStore` also preserves whitespace in file and folder targets through selection, close, move, and expansion. These inputs come from resolved filesystem paths; only workspace-root inputs receive whitespace cleanup.

Sidebar visibility and its persisted width are independent. Opening or closing
the sidebar never writes a width; only resizing changes the saved choice.
The initial width is separate from the component's minimum resize width.

`useCommitSelectionStore.ts` shares the selected commit between desktop/mobile
Changes and walkthrough. Choices are session-only and keyed by runtime, directory, and
checked-out branch, with at most 100 remembered choices. The picker history
belongs to `useCommitComparison`, loads only while Commit mode is active, and
is limited to the latest 50 commits. History failure stays distinct from an
empty list; stale directory/runtime requests cannot replace current history or
selection. A refreshed list preserves an explicit selection even when newer
commits have pushed it beyond the latest 50.

`hooks/useGitComparison.ts` owns the local file-list state used by desktop and
mobile comparisons. Its key contains runtime, directory, and the complete
branch/commit/PR source. A source change hides the old list immediately; failed
reads remain errors, and manual retries cannot publish into a superseded scope.
The hook also resolves per-file patch requests, including a commit rename's
previous path. Views own their lazy patch caches through `useRangeKeyedCache`.
Mobile requests only the active detail path and suspends reads while its
keep-alive workspace pane is hidden.

`usePullRequestSelectionStore.ts` shares session-only PR choices across desktop,
mobile Changes and walkthrough, keyed by runtime, directory, checked-out branch
and bound repository, so a rebind to another repository starts without a choice. Explicit selection bounds remembered choices to 100 entries. A choice
contains the PR number and its repository, so fork and upstream PRs with equal
numbers remain distinct. `usePullRequestComparison` owns the searchable,
paginated list while PR mode is active and reads it through
`SourceControlAPI.changeRequestsList` with the bound GitHub context. The shared
status store, asked through that same context, supplies the initial choice,
independently of list pagination. An absent match requires selection. External walkthrough handoffs
apply once, and later picker changes
remain authoritative when a retained panel becomes visible again.

Examples:

- `useUIStore.ts`
- `useDirectoryStore.ts`
- `useFeatureFlagsStore.ts`
- `useUpdateStore.ts`

These stores coordinate visible app state, navigation, selected context-panel tabs, dialogs, and lightweight feature flags. Context surfaces open in zones around the chat (`lib/surfaces/DOCUMENTATION.md`, Zones): `contextSurfaceZones` is the per-device placement, with the rail's edge in its `*` entry (`setContextRailDock`), and each `contextPanelByDirectory` entry keeps the right zone in its top-level `isOpen`/`expanded`/`activeTabId` and the left and bottom zones in `zones`. Store version 24 added them; older state loads with everything on the right. `useUIStore.activeSurface` selects the primary mobile view and the few desktop views that are promoted out of the context panel. It is not a desktop tab selection. A browser tab opened by an agent (`openAgentBrowserTab`) is created in the calling session's directory and persists that session as `ownerSessionId`; tabs the user opens, and tabs saved before owners existed, have none. Agent browser actions use it to keep sessions out of each other's tabs (`packages/web/server/lib/browser-control/DOCUMENTATION.md`). Opening a new browser tab with an address (`openContextPreview`, `openContextBrowser`, `openAgentBrowserTab`) notes it, keyed by directory and tab id, in the session-only set in `lib/browser/devServerWait.ts`; the tab's first mount reads and forgets it. Only a noted tab waits for its dev server on the first load. A tab restored from saved state, or remounted later, loads once and shows the failure. A waiting tab retries after a pause that grows from 0.5 s to 4 s within its 40 s wait. The wait has no limit while a project action that opened a page at the same origin is still running (`isProjectActionRunningAtOrigin`: a terminal tab with that `previewUrl` whose action is not stopping or exited), since its server may take any time to come up; once the action stops, quick retries go on for 3 s, for a start script that exits with its servers left running, and then the failure shows. Names under `localhost` (`myapp.localhost`, where a local proxy serves a project) wait the same way, though they stay out of `isLoopbackUrl`, which also decides what goes through the dev tunnel. A page from such an address that loads with a 404 or 5xx status, as a local proxy like portless answers before the app behind it is up, is waited for the same way while the project action runs (and for the 3 s after it stops), for at most 2 minutes, since a 404 can also be the app's own start page; with no action running it shows at once. While it is out of sight (another tab in front, the panel closed, another project on screen, the window hidden) it holds the retry and retries when shown again; a tab the agent opened or has acted on keeps retrying out of sight. When those openers hit a tab that already exists, they send it a session-only load request instead. A mounted tab that shows a failure, a page that came back with an HTTP error, or has not shown a page yet, loads the address the way a newly opened tab does, wait included, so a failure from launch does not stay up once a project action starts the server; a tab showing a working page ignores the request and is only focused, keeping what the person had on it.

Context-panel session chats render in this app as a chat column pinned to
their session (`ChatView` `pinnedSession`, see the sync documentation's
*Pinned chat columns*). Only the active chat tab is mounted while the panel is
open; switching tabs opens the other session like a session switch.

`useDirectoryStore.ts` resolves the home directory when the module loads and
again on every runtime switch; only the newest resolution commits. On a
browser's first visit to a server with a UI password, the page-load attempt
runs before login, every source answers 401, and the home falls back to `/`
with `isHomeReady` false. After authentication the session gate calls
`ensureHomeDirectoryResolved` and keeps the app unmounted until it settles or
10 seconds pass, so the app starts in the real home rather than `/`, where a
new chat cannot even be created. A resolution still in flight is awaited, not
replaced. If the server still cannot name the home, the app starts in `/` as it
did before. A home that is already known, from storage or the desktop shell,
shows the app at once when a last directory is stored.

When no last directory is stored, no project is open, and the app works in the
managed chats root (`noProjectDirectory`), where a chat draft works anyway.
Every OpenCode read names the app's directory, and with the home there OpenCode
started a location over the whole home folder, file watcher and MCP servers
included. Until the server names the chats root the directory is empty: the
store sets no client directory, `isHomeReady` stays false and the session gate
keeps the app unmounted, because the home resolution waits for the chats root
too. Without a chats root the home stays the directory, still not ready, so a
server that answered 401 before login is asked again after it; the home is
the lasting answer only when the server cannot name the chats root after that,
and in VS Code windows with workspace folders. Empty VS Code windows resolve
the Chats root through the extension host before selecting a directory. The chats root comes from the
server's answer itself (`resolveChatsRootDirectory`): the cache behind
`getChatsRoot` is keyed by the runtime key at request time, which can still
change while the page starts.

That fallback is not saved as the last directory, locally or in the server
settings. Removing the last project also goes there
(`goToNoProjectDirectory`) and forgets the stored last directory: it is removed
locally and sent to the server as `''`. The server adds a stored last directory
as a project when the list is empty and warms it on every start, so either path
used to put the home, or the project just removed, back in the sidebar and
start OpenCode there on every launch.

The app's directory follows the open session when it moves to another admitted
folder (`setSessionDirectory` in the sync layer), and with it the stored last
directory, the folder stored with the last open session and the directory the
composer's catalog is read from. A launch reads these stored values before it
restores the last session, so a value left
on the folder the session moved out of started OpenCode and its local MCP
servers there on the next start. On Windows those processes kept the empty
folder of a worktree removed with git from being deleted (#7951).

Restoring the saved directory through `applyPersistedDirectoryPreferences`
probes that one path with the host's directory-stats route. A confirmed missing
path uses `goToNoProjectDirectory` and clears the saved choice. An unavailable
probe keeps it, including before login. A newer directory, settings snapshot,
or runtime switch retires the probe; a runtime switch during fallback resolution
also prevents it from changing the directory or persistence.

A runtime switch runs the same probe on the directory it lands in, once the
home is resolved: the directory remembered for a server can be gone by then (a
deleted chat folder, a container recreated behind the same URL), and the
restore has already written it back to that server's settings. A confirmed
missing path goes to `goToNoProjectDirectory`, which also clears it there.

Nothing about directories is carried from one host to another (the desktop
host switcher, a mobile instance switch). Four rules hold that:

- The home and chats-root lookups read `/api/fs/home` through the route, which
  resolves when the lookup runs, so they reach the host the runtime key names
  at that moment. They never use the client's base URL: the desktop's boot-time
  default-host restore switches the runtime before the app-wide reset that
  rebinds the client is installed, so a lookup through that base would reach
  the boot host and cache its chats root under the new host's key.
- A lookup that answers after a switch stores nothing. Only the commit of the
  newest resolution writes the home to local storage and to the host's
  settings, so the host the window left cannot write its home into the new
  host's settings.
- After a switch, only the host's own answer names the home. System info (which
  derives a home from the stored last directory), the desktop shell's home, and
  the stored home all describe the host the window booted on, so they are used
  at boot only. A host that does not answer (401 before login) leaves the home
  unknown, and the post-login resolution above names it.
- `session-ui-store` restores the directory it remembers for the host being
  entered. When it remembers none and the switch comes from another real host,
  `resetForRuntimeSwitch` forgets the directory: it is unknown (`/`,
  `isHomeReady` false, no client directory; `isDirectoryUnknown`) until the home
  resolves, and `synchronizeHomeDirectory` then adopts that host's
  no-project directory whatever is stored. The reset writes nothing, so the previous host's stored last
  directory survives for its next start. Coming from no host (a cold launch
  that connects through a switch) a web or desktop window keeps the directory it
  started with. The mobile app keeps it only for the server it belongs to: that
  server may not answer, and the user picks another one from the connect screen.
  Without this the folder moved to the other server, and when it was missing
  there, leaving it erased the last folder saved on that server. A folder with
  no recorded owner, as after an update from a version without one, is forgotten
  too. Moving between two keys that name no host forgets nothing.
- `lib/lastDirectory.ts` is the only writer of `lastDirectory` and saves the
  host's runtime key beside it as `lastDirectoryOwner`. A write without a host
  keeps the owner of the same folder and gives any other folder none. The old
  owner is removed first, so an interrupted write never pairs a folder with the
  wrong host.
- In the mobile app the chats root is never left as a missing directory. A
  server creates it with its first chat, it is where leaving would lead, and
  leaving would clear the last folder saved on the server.
  Leaving a host records its directory unless it is unknown; a key that names
  no host (disconnected) records none. A host whose home lookup failed still
  has a directory, and it is recorded.

`useSessionTabsStore` keeps the header's working sets of session tabs on the
device. With "Separate tabs for each project, worktree and space" off there is
one set, `global`. With it on each project root, worktree, isolated space and
the chats get their own, keyed by instance and folder
(`lib/sessionTabScope.ts`), so switching servers never mixes their tabs and
another browser keeps its own sets (tabs are what one window looks at;
drafts and pins, which are data, live on the server). The shown set is
`tabIds`/`previewTabId`, so every action works on what the strip shows;
`enterScope` swaps it with the stored one. Pinning more tabs never closes one.
A pinned tab leaves its set when the user closes it, when `removeTabs` drops
its session, when the session moves to another folder, when another lane of
its run takes the shared slot, or with its whole set when that set ages out of
the 40 kept scopes. A worktree or space shown for the first time opens with the
10 most recent sessions the user started there as pinned tabs, no subagents; a
project root opens with none, since it can hold hundreds. The
strip enters a new scope only once the global session list has loaded, so a
seed is never taken from a partial list and stored empty for good. At most 40
other scopes are kept, the least recently shown dropped first. `removeTabs`
clears a gone session from every set. A session that moves to another folder
takes its tab along (`followSessionMove`, from `relocateSession` in the sync
layer, for an agent's move and the app's alike): the tab leaves every set of
that instance but the destination's and joins that set pinned, seeded first
when the destination was never shown. Before the global session list has
loaded, a destination never shown stays unseen, as in the strip, and its first
visit seeds it with the moved session among the rest. Without it the folder the session left
kept showing its tab, because the strip renders any tab whose session exists.
The global set is left alone, since it is the other setting's. Version 1 moved the version-0 single
set into the global scope. How the strip itself looks and behaves is in
`components/layout/DOCUMENTATION.md`.

### Why pinned tabs have no limit

A cap that closes the leftmost pinned tab to make room for a new one closes,
without a word, the long-running session the user keeps coming back to. It made
sense while every opened session got a tab. With the preview tab only a send, a
double-click, a drag, the session menu's New tab or a new session pins one, so the set grows only as the
user works. A set holds ids only, and the strip scrolls when its tabs overflow.
Deletion cleanup (`sync/session-deletion-cleanup.ts`) drops a deleted
session's id from the global set and from every set of the server it was
deleted on, so ids that can never render again do not pile up. Sets of other
servers keep it: an imported session keeps its id, so the same id on another
server is a different, live session.
An archived session keeps its id, so restoring it brings its tab back.

### Session / project coordination stores

`useMultiRunStore` creates ID-bound multi-run members. Runs are projected from
the session lists (`lib/multirun/runs.ts`), not kept in a store of their own.
Membership, fork handling, fusion and legacy compatibility are owned by
`lib/multirun/DOCUMENTATION.md`.

`useProjectsStore.hasServerSnapshot` distinguishes a server-confirmed project list from persisted startup hints; `serverSnapshotFailed` records a failed settings sync without clearing the last confirmed list. Successful settings adoption clears that failure even for an unchanged list. Runtime switching clears both flags and the remembered membership revision. Extension project subscriptions consume these flags and project records without changing active selection. Web, Electron, hosted mobile and Capacitor send a server membership revision on an explicit project addition and the observed project's version on close. VS Code continues to delegate membership to workspace folders. `removeProject` still attaches `removedProjectIds` with the entry ID and its canonical path-derived ID for older servers. Pending membership intents are stripped from local settings mirrors and read overlays.

Project synchronization and cache hydration keep the observed `membershipVersion` with the project record. A close issued after a project is reopened uses that record's new version; a delayed close issued before reopening still carries the old version.

`ProjectEntry.labelSource` records where a project's label came from: `auto` for one derived from the folder name, `manual` for one the user typed. The legacy migration that lowers an old title-cased auto label runs only for records that do not say `manual`, because text alone cannot tell a rename to `Example` from the old auto label `Example`. Without that distinction the settings round-trip reverts the rename on every save and reload.

Project parsing, project selection, directory navigation, mobile session paths, and the SDK adapter share `lib/pathNormalization.ts` for request paths. Tilde expansion happens before normalization. Windows drive roots retain their slash, and parent navigation stops at drive and UNC share roots. Selecting a spelling variant of the current directory preserves history and its forward entries. Bare drive-relative paths such as `C:` stay distinct from `C:/`; normalization does not guess their filesystem target.

Examples:

- `useProjectsStore.ts`
- `useGlobalSessionsStore.ts`
- `useSessionFoldersStore.ts`
- `useProjectContextStore.ts`
- `useSessionKnowledgeStore.ts`
- `messageQueueStore.ts`
- `useRoutingStore.ts`
- `useSessionWarmingStore.ts`
- `useSessionTodosStore.ts`

These stores coordinate persistent project/session metadata across multiple views.

`useProjectContextStore.ts` caches server-owned project notes, todos, and plan links, keyed by the path-derived project id. It replaced a pair of `window` CustomEvents that made every mounted notes panel re-read the whole project config. Writes are optimistic and roll back on failure; they are serialized per project, because the server's own store does a read-modify-write and two concurrent saves would otherwise race it. A load captures per-field mutation revisions and preserves fields changed by a newer write, even when that write finishes before the response arrives. A failed load sets `error` and preserves the cached snapshot. `loaded` also turns on after a note or todo write, which does not read plans; `plansLoaded` turns on only when the server returned the plan list complete (no `sharedPlansError`), so a reader that must know a project has no plan keys on it. Note and plan creation are deliberately not optimistic, since ids and timestamps are assigned by the server. Notes, todos, and plans are written through separate routes and tracked by separate in-flight flags, so a todo toggle cannot clobber a note edit in the same window. Pinned notes and plans are assembled into a synthetic context part by `lib/projectContextPinning.ts` at send time; that module tracks per-session what it already sent so an unchanged pinned set is not re-sent every turn.

Ordinary loads still reuse a loaded entry. Visible-owner synchronization is owned by `lib/projectContextSync.ts`, as described in the panel's `DOCUMENTATION.md`. Forced loads wait for admitted local writes, so a notification sent before this client's save response cannot lose a peer change behind an in-flight flag. A write still pending when a forced read returns earns another read after it settles, including after rollback. Only a resolved write advances its field revision; a rejected attempt cannot hide authoritative peer data. Concurrent loads share one promise; refresh demand received during a read earns one trailing authoritative read. Runtime reset retires those promises and their generation, so an older success or failure cannot populate or alter a same-id entry on the new host.

`useSessionKnowledgeStore.ts` holds what is pinned to a session: the server's
summary (pinned notes with their origin, pinned plans, memory counts), keyed by
host, directory and session, or by directory alone for a draft. Work status, the
pin toggles in Project knowledge and the phone's pinned row all read it through
`hooks/useSessionKnowledge.ts`, and every pin write goes through
`writeSessionKnowledgePin`. Three copies used to hold this (Work status state, a
private pins store, the API's cache), and an unpin in one left the others
showing the pin. An entry is `loading`, `ready` or `failed`; a failed read keeps
the last summary. A summary that names `unreadablePlans` (the shared plans folder
could not be read) counts as failed too: its notes, readable plans and memory
counts are taken, the named plans keep the titles last known, and the answer is
not reused, so the next read asks again. Concurrent reads share one request, and a forced read during
one earns one more after it. A pin write moves the key's revision, so a read
that started before it is read again and cannot bring an unpinned entry back;
an unpinned entry leaves at once and a newly pinned one earns a read for its
text. The hook reads again when the pins on the session's record change (which
bypasses the API's one-minute reuse of an answer, so a pin made by another
client or an agent shows at once), when the owning project announces a change
and after the event stream reconnects. A runtime reset drops every entry and
retires the reads in flight.

`useRoutingStore.ts` projects the server's Jev routing state (whether the Auto
model may be offered, the config Settings → Routing edits, the last decision
per session, permissions the safety net is holding). Nothing is persisted; a
failed read keeps what was known and records `loadError` instead of reading as
"routing is off". See `packages/web/server/lib/routing/DOCUMENTATION.md`.

`useSessionWarmingStore.ts` projects which sessions the server keeps warm and
until when (`packages/web/server/lib/session-warming/DOCUMENTATION.md`).
Nothing is persisted. `sync/session-warming-sync.ts` reads the snapshot on
subscribe and whenever the control stream reconnects, and applies the whole
snapshot each broadcast carries; an older revision is ignored, and a runtime
switch resets the store first. VS Code keeps it empty: it has no OpenChamber
server and offers only OpenCode's global warming.

`useSessionTodosStore.ts` projects the agent's todo list of each session the
Work Status panel showed (`packages/web/server/lib/session-todos/DOCUMENTATION.md`).
An entry is `loading` until the first answer, `off` while OpenCode's
`todowrite` tool is off in its directory, else `ready`. One read per session at
a time; a demand during it earns one read after it. A failed read keeps what is
shown. `sync/session-todos-sync.ts` applies each broadcast list and reads a
session again when the server announces it with `todos: null` (a revert; its
location is already running). The sessions of a directory announced with
`sessionId: null` (its config changed; with no directory as well, OpenCode's
stream had a gap) and every entry when the control stream reconnects are read
again only while their Tasks are on screen (`showSessionTodos`): a Work Status
panel or the mobile Status pane is visible with Tasks enabled in its section
layout, or the Panel sections dialog is open (so a hidden Tasks section can still
be discovered and re-enabled). `useLoadSessionTodos` holds that demand and releases it, cancelling a
pending retry, when the panel closes or Tasks is hidden. Such a re-read that
arrives during a read queues its follow-up only while the Tasks are still
shown when that read ends; a revert queues it regardless. The others are marked
stale and read as soon as their Tasks are shown again, without waiting out an
earlier failed read's retry delay. Starting a read ends the stale mark, so a
read that fails retries with the usual delay, and a read that started before
the reconnect cannot clear a mark the reconnect set. Each read goes to
OpenCode under the session's directory and starts its location, so re-reading
every session the panel ever showed started one location, with its MCP
servers, per idle chat after each reconnect; that is the measured cause this
rule fixes (#7541 has the history). Config-file saves that wake every chat
directory through the catalog are a separate path (#7628). Reads an event
starts carry the subscription's runtime guard. A runtime switch resets the
store. VS Code keeps it empty: it has no OpenChamber
server and no panel.

`messageQueueStore.ts` has two owners, decided by `isServerOwnedMessageQueue()`.
`messageQueueItem.ts` owns the queued item domain contract and converts server
projections into UI items; the store owns persistence and mutations.
The VS Code foreground delivery gate uses the session's own status from the
queue directory's live status map, like a direct send: a parent idle while its
background subagents or commands run gets the next queued message, as on the
server (`packages/web/server/lib/message-queue/DOCUMENTATION.md`).
On web, desktop, and mobile the server delivers the queue independently of the
UI. The store projects authoritative snapshots and revisioned session updates.
Scheduled queue items also retain their `scheduledTask` provenance. An inherited
scheduled item has no pinned send config; ordinary items keep their captured
provider and model. Both appear in the same queue. Scheduled items allow reorder
and removal, but not editing or manual send. Bulk take leaves them queued.
Typed actions follow the same take rule, so manually sending ordinary rows
cannot remove a compaction waiting behind or between them.
`sync/message-queue-sync.ts` receives queue events through the shared control SSE
stream at `/api/openchamber/events`, including while OpenCode uses SSE fallback.
It adds no poller or per-session connection. Either stream reconnecting requests
`resync()`, independently of directory-bootstrap suppression.

Hydration and recovery share one in-flight request per runtime. A recovery edge
during its snapshot read earns one trailing read; legacy uploads are attempted
once per runtime rather than repeated on reconnect or snapshot failure. Snapshot
reads have a 15-second deadline. Failure preserves the projection and runtime
switches reject stale completions. Full-snapshot revisions also cover omitted
sessions, so a delayed mutation response cannot resurrect a cleared queue;
session events newer than that snapshot survive reconciliation.

A session in an isolated space has its queue in that space's own server, which
sees the space's OpenCode go idle and delivers. Every request about such a
session's queue names its directory, which sends it to the space; the host's
snapshot owns only the host's sessions, and each space's snapshot, read with
`refreshSpaceQueue`, owns only that space's. The two number their revisions
apart, so snapshot revisions are kept per runtime and owner. The host forwards
a space's queue changes on the same control stream, marked with `spaceId`, and
a change applies only to a session of that space. `message-queue-sync.ts`
reads a space's queue when the space first appears in the spaces store, when
the host announces `openchamber:space-queue-stream` after following that
space's queue again, and on every reconnect of the control stream. A space
that cannot be read keeps what was last known of its queue.

Mutations are optimistic and then settled on the server's copy; failed
round-trips re-read instead of guessing. Empty legacy events without a directory
clear all projections of their session in that runtime. Projection items carry
attachment metadata only, so `popToInput()` and `takeForSend()` asynchronously
remove the message on the server and retrieve its complete captured payload.

### Why VS Code panels send a queued message under ids minted once, and do not follow each other live

Every editor panel runs its own auto-send over the queues it holds, and a panel that opens or reloads while a message waits loads that message too, so two panels deliver the same message. OpenCode answers a second admission of a message id with the first one, as the server's queue relies on for its context ids (`packages/web/server/lib/message-queue/DOCUMENTATION.md`). So the first attempt mints the prompt's id and its context ids once and records them, and every attempt from any panel sends under them, so two panels that race admit the message once. An attempt holds a Web Lock of its own for the message until its outcome is recorded, so a second panel waits for it instead of sending; a panel that closes releases the lock. A message is retried automatically only when it provably never reached OpenCode: its request never left, or OpenCode refused it. Once a request has left and its outcome is unknown (a lost acknowledgement, an attempt that hangs for a minute, or a panel that closed mid-send), the message is held for the user's Send or Remove and the rows after it go on: OpenCode deletes a prompt it admitted and then cancelled, so even a repeat under the same id could admit a message the user had stopped, and a command takes no id at all. A manual send is not a claim, so one that lands while another panel's attempt is in flight puts the message in twice, as before this change. The ids are minted when the first attempt starts, not at queue time, because message ids are time-ordered and the context ids sort just ahead of the prompt. Making one panel the only sender was rejected: that panel would have to follow every other panel's queue live. Having the extension host claim each message was rejected too: each VS Code window has its own extension host, while the editor panels of two windows share one webview storage.

### Why Send and Edit wait for one row's receipt, and Remove does not

An optimistic row has a temporary ID. Only its enqueue reply identifies the corresponding server item. Send and Edit wait for that receipt. A drag captures a pending source when it starts, then waits only for its endpoints and builds the order from the current queue. Confirmed actions go out immediately. If an unseen admission makes the server refuse the permutation, the store re-reads that owner's queue and tries the move once so the reorder does not wait for an unrelated reply. A newer drop takes precedence over an earlier move that is still waiting or retrying. Remove and reorder keep the target they started with when the user changes chats and stop waiting if the runtime changes.

Remove does not wait. The optimistic row's ID travels with its enqueue as `clientKey`, and Remove cancels that enqueue by key at once (`DELETE .../enqueues/:clientKey`), whether or not the server has admitted it. A reply that is held or lost therefore cannot let a removed message reach the agent, and the key names one enqueue, so an identical message queued beside it stays. While the cancel is in flight the store hides server items carrying that key, so an acceptance broadcast or the enqueue reply does not show the row again; once the cancel settles, the server's queue is authoritative. An enqueue reply whose revision the session already shows (its admission broadcast came first) is not applied again, so a row removed by its server ID in between does not come back. A cancel refused with `409` (delivery already started) re-reads the queue, which then shows the row being sent. A removed row's failed enqueue reply hands no draft back. Waiting for the receipt and deleting by server ID was rejected: the intent then depended on a reply that can be lost after admission, and the message went out at the end of the turn. That path remains only as the fallback when the server has no cancel route.

`lib/messages/queuedMessagePreview.ts` derives the queue row from typed text,
then attached comments/context, then the first filename. The store sends a
bounded `contextPreview` with the captured item so server projections can show
context-only messages without carrying full quotes or diffs. VS Code derives
the same preview from its local full item. Preview text is display-only;
editing and delivery always use the original content and captured context.

A queued message is captured whole, so whoever delivers it sends exactly what the composer would have: `text` (the content with its agent mention stripped and `@file` mentions already resolved into `attachments`), `agentMention`, `skills` (the `$name` skills in the text, which the delivery attaches to the prompt), and `context` — every chip the composer had attached (inline comments, terminal selections, browser annotations, PR comments/checks, quotes, linked issue/PR/tracker item references, pending synthetic parts). `QueuedContextPart` distinguishes attached items (restored to the chips when the message is edited) from derived instructions (re-derived on send, never restored) and from synthetic parts other surfaces handed the composer (restored as pending). Context is captured by `buildComposerContext` and delivered by `queuedContextToParts` (`components/chat/composer/submit/buildOutgoingMessage.ts`), the same functions the composer uses for its own send. An armed "run as goal" is captured as `goal` and consumed from `useSessionGoalArmStore` at queue time, so the goal starts with this message and not with whatever is sent next; a send of taken items passes their goal to `sendMessage` as `queuedGoal`, and a send of taken items alone passes `null` when they have none, so it never consumes the arm that belongs to the composer text. Editing the item arms the composer again. Nothing is re-resolved at delivery: the server has no agent list, no confirmed mentions, and no draft store. The one lookup is a skill name to its OpenCode id, which the delivery asks OpenCode for, so a skill renamed or removed while the item waits falls back to the instruction instead of failing the send. Messages a previous build left in this browser are uploaded once on the first hydration of a runtime and then dropped from persistence for that runtime (`partialize` skips server-owned runtime keys). VS Code has no server and keeps the local queue with the foreground auto-send hook (`useQueuedMessageAutoSend`, enabled only there). VS Code's editor panels share one webview origin and so one `message-queue-store` key, each writing it from its own memory; a save therefore takes what storage holds and, in each queue this panel changed since its last save, keeps this panel's changes together with the messages another panel queued there and the ones it removed (`mergeQueuesWithStored` with `mergeStoredQueue` from `messageQueuePanels.ts`, applied by the deferred storage at flush). So a save does not erase another panel's queued messages or bring back one another panel sent, unless two panels save at the same moment: the key has no lock. Panels do not follow each other's queues live, so a panel that opens while a message waits holds its own copy of it. Each delivery therefore claims the message in `messageQueuePanels.ts`, under a Web Lock and in its own storage key that queue saves never touch. Every row a panel holds is registered there as soon as the panel sees it. The first attempt records the route `resolveSlashRoute` gives the text (a command or skill with its registered name, or a plain prompt; the same lookup `routeMessage` does) and mints the prompt and context ids. Later attempts from any panel send under those ids, and a settled mark, read before any catalog lookup, makes the other panels drop their copy. A message claimed as a command stays one; a message claimed as a prompt or skill never becomes a command or loses its skill, and a prompt picks up a skill the catalog knows by then. The instruction for skills OpenCode does not know gets an id from its missing names, so a retry that misses another skill admits a second instruction for it and one that misses the same skills admits nothing new. Only an attempt that holds the claim marks its row as sending. A claim that cannot be read or saved starts no send and keeps the message queued. The attempt records `dispatched` right before its request leaves (`SendProgress.requestLeaving`, awaited by the client), and then `delivered`, back to `claimed` when the request never left or OpenCode refused it (a transport failure marked definite, or a 4xx other than 408 and 409), or `uncertain` otherwise: a lost or unreadable acknowledgement and a server error may follow an admitted message. A claim found `dispatched` with no attempt lock held, or held for over a minute, becomes uncertain. An uncertain row is skipped by every panel's auto-send and keeps its Send and Remove. Delivered, removed (Remove, or the session's deletion) and hand-sent rows are settled: their live claim goes and their id joins the 1000 most recent settled ones. An id pushed out of those raises a floor on queue time (the time in the `queued-<ms>-` id), and a row queued at or before the floor without a live claim counts as settled. Since every held row is registered live, the floor never covers a row still waiting, so a stale copy of a settled row is never sent again however many messages are settled after it, and storage stays bounded: live claims belong to rows some panel still holds. A manual send leaves out a settled row. Once OpenCode confirms a manual send as a prompt or command (`onSent`), `useComposerSubmission` settles the rows it included (`markQueuedSentByHand`), so another panel that holds one drops it. A take alone marks nothing: an edit, a rejected send, a shell run of the row's text (which leaves its attachments and context behind), or a send whose panel closes before OpenCode answers leaves the row live, because one panel must not make another drop a message that never went out. A mark that cannot be saved is only logged, and the send stands. A manual send merges its rows with the composer text into one new message, so it cannot reuse a claim's ids: one that lands while another panel's attempt is in flight puts the message in twice. An edited row goes out as composer text, so another panel's copy of the original stays live and is sent too. Telling a stale copy apart by its absence from the shared stored queue was rejected: that queue is written without a lock and loses rows when two panels save at once or one save fails over the storage quota, and the panel would then drop a message that was never sent. A save that finds no stored queue at all, which is what a failed save leaves, writes this panel's queues whole. VS Code runs a webview only in a secure context, so Web Locks are always there. Without them a claim fails closed: nothing is sent, the message stays queued and the hook tries again with its usual backoff, and the user can still send it from its row. While an auto-review runs, the server holds that session's queue itself (`packages/web/server/lib/auto-review/DOCUMENTATION.md`).

`/compact` is stored as `action: "compact"`, outside the composer-send subset.
It captures the main chat's concrete model and variant only when the user has
an unsent model or agent pick. A displayed session model and Auto carry no
selection, so another client may change the session while it waits. It cannot
be edited, manually merged into a prompt, taken by Send, or added to input history.
The server queue and VS Code foreground queue execute it only from an idle
session. A failed enqueue restores the command; a later delivery failure keeps
the action queued under the existing retry and removal rules. Both queues mint
and persist one OpenCode inbox id before delivery, so retrying cannot admit the
same compaction twice. In VS Code the attempt records `dispatched` after the
model switch and right before the compact request, and an uncertain outcome
holds the row like a message's. Each later pass looks a held compaction up by
its inbox id (`lib/opencode/queued-compaction.ts`) and settles the row once
OpenCode has it pending or recorded; it never posts again by itself. Delivery
leaves the composer's model pick alone: queueing settled the pick it captured,
and a pick made since belongs to the next send. VS Code checks the queued item's runtime again after its
cross-panel claim; a switch leaves the action under its original runtime and
starts no model switch or compaction on the new one.

`useAutoReviewStore` projects the server's auto-review runs for the active runtime, nothing persisted: the server drives the loop and keeps each run, finished ones included, until the user dismisses it. Runs are keyed by owner and reviewed session, and a chat reads its run with `selectAutoReviewRun(sessionId, directory)` under the owner of its own directory: a space's snapshot reaches the browser unfiltered, and this keeps a space that names a host session off the host's chat. It follows the queue's ownership rules. The host's snapshot (`hydrate`) owns the host's runs and each space's snapshot (`refreshSpace`) owns that space's, revisions compare per owner, a broadcast (`openchamber:auto-review.updated`, through `sync/auto-review-sync.ts`) applies only to a session of the owner that sent it, and a snapshot never undoes a newer broadcast. `auto-review-sync.ts` re-reads on every control-stream reconnect, when a space first appears, and when the host announces `openchamber:space-queue-stream`, which is the same connection inside the space. Stop and dismiss are one `removeRun`: optimistic, and a refused request puts the run back and re-reads the owner. A runtime switch clears the projection; the previous server's runs keep going there. VS Code has no server, so `isAutoReviewAvailable()` is false and the review dialog offers no auto-review.

In the local (VS Code) mode the store keeps a queued message until its own send resolves, so between dispatch and resolution the entry is still visible to every reader. Dispatchers must therefore mark the send (`markSending`/`clearSending`) and read `getSendableQueue()` — or filter `sendingIds` themselves — instead of dispatching straight from `queuedMessages`; otherwise a composer submit merges a message the auto-send hook is already delivering and it is sent twice (the window is seconds over a relay). `clearQueue()` retains in-flight entries for the same reason. `sendingIds` is deliberately not persisted: a restart has no in-flight sends, and a stale flag would strand a queued message; in the server-owned mode it mirrors the server's in-flight item. Desktop queues use the configured host id as runtime identity, not the current API URL, because an SSH reconnect allocates a new local forwarding port while the remote host remains the same.

A session move moves its queue. The server rekeys the session's entry when the
session reports a new directory; the projection drops that session's keys under
every other directory of the same owner, so the composer shows one queue
instead of a stale copy beside the new one. Freshness is per session and owner,
not per directory key: an update older than the newest revision applied to the
session under any directory is ignored, and a dropped key keeps its revision as
a tombstone, so an enqueue response that started before the move cannot bring
the old row back. In the local mode `followSessionMove` moves the queued
messages and their `sendingIds` to the destination key, and the auto-send hook
settles a send that was in flight during the move where the message is now
(`locateQueuedMessage`), so it is delivered once and the old key has nothing
to dispatch.

`useGlobalSessionsStore.ts` owns cold/global active and archived session coverage. Its entity map and active root, parent/child, and directory indexes are maintained in the same transaction as the compatibility arrays and `sessionsByDirectory`. Full authoritative snapshots may rebuild those indexes once; direct create, update, move, archive, and delete mutations update only affected hierarchy and directory buckets. Metadata-only updates preserve the structure reference. It is complementary to directory child stores: it is not the source of live busy/retry status or session messages.

### Why list projections memoize their inputs inside the selector

Deferred streaming updates publish revisions while retaining the list and entity-map references. Zustand still executes every selector. `sessionListProjection.ts` retains one input tuple and result per projection, so these updates visit no list entries. Real publications replace an input and recompute; callers retain their existing shallow or primitive equality so unrelated results do not render. Keys include every source read by the projection, including runtime/chat-root identity and the legacy multirun worktree map where applicable. A `useMemo` after selecting the whole list would broaden the archive and multirun subscriptions.

`sessionLineage.ts` answers which sessions sit below a session for an action. Every action that reaches a session's descendants (archive, delete, restore, move to a worktree or project, export, restore relocation, the tray's activity rollup) asks it, with the policy the action needs: `active` stops at an archived session (move, export, tray), `activeThroughArchived` reaches active sessions under an archived intermediate (archive), `all` takes everything (delete), `archived` stops at an active session (restore). `readGlobalSessionLineage` reads the global active-plus-archived cache when the user acts; `createSessionLineage` indexes a given list once for a pass over many roots. Invariant: for the same root, runtime state and policy, the answer does not depend on which surface asked. A sidebar row may render its session with no children (In work, Pinned, the List view), so no action takes its descendants from the rendered row. Presentation-only walks (which rows a sidebar section groups, badge scopes, search) keep their own topology and stay outside this module.

### Why one lineage module and not a walk per action

Each action used to walk the parent links itself: some over the rendered row, some over active sessions only, one over the active-plus-archived cache. A flat row then silently changed what Move and Export reached (#4837, #4842), and "Archive all" reached no subagents at all. With one module the policies differ by name and the graph they walk is the same.

### Why destructive actions include reviews

Archive, delete and restore policies also follow a review's `originalSessionID`
when it has no `parentID`. The maintainer chose to keep reviews with the reviewed
session while forks and promoted `/btw` conversations remain independent. The
`active` policy used by move, export, relocation and tray activity keeps OpenCode's
`parentID` graph only. Both graphs are indexed once per action and share cycle
protection; display nesting and directory placement do not decide ownership.

User-visible session ordering is also not owned by the global cache array order. `sync/session-ordering.ts` combines lifecycle rank with timestamp fallbacks, and session surfaces must use that shared comparator instead of independently sorting global sessions by `time.updated`.

Global refresh rules:

- Periodic head checks request 20 newest-updated records. A page containing a known unchanged record ends pagination after every record on that page is accepted; wholly new or changed pages continue through the cursor. Checks upsert changed records, preserve absent sessions and newer mutations, apply first-page space marks, and retain the complete `authoritativeSessions` snapshot. Unchanged checks publish no session state or unchanged space marks. Failed checks retain the previous cache and authority. Complete loads serialize behind an in-flight head check.
- `authoritativeSessions` contains the committed active-plus-archived records of the latest complete snapshot and resets to null on runtime switch. Only a complete load publishes a new value, including a successful empty result. Missed-deletion cleanup consumes this value instead of interpreting every change to the visible arrays as complete coverage. A head check may explicitly move a returned session between active and archived buckets, but absence grants no deletion or archival authority.
- `hasLoaded` means a complete global snapshot has succeeded in the current runtime. Root lookup failure, partial pages, fallback data, and directory-only refreshes cannot establish it. Once established, it survives background loading and failure until runtime reset, so known empty groups do not flash loading on each poll. `status` describes the complete-load request; head checks leave it unchanged. Missed-deletion cleanup consumes the separate complete snapshot. Loading includes chats-root lookup, so that wait is visible too.
- The global cache loads every session of a scope and splits active from archived client-side via `splitGlobalSessionsByArchived`. OpenCode's `archived` list filter (2.1+) is not used: it cannot see sessions whose archive state lives in the server's archive file (deleted directories), so a filtered request would show them as active. Pagination progress stays measured on the raw response.
- The full load paints as it paginates: the first accepted page is merged into the visible lists immediately while the remaining pages keep loading, so a workspace with thousands of sessions is not blank until the last page arrives. That merge is an upsert (never a replacement), leaves `status` at `loading` and `hasLoaded` false, overlays mutations newer than the load baseline, and is excluded from the managed-chats snapshot write — only the complete snapshot is authoritative, persists, and raises ordering baselines.
- The store starts from a persisted seed: the managed-chats snapshot and a global snapshot of active sessions outside the chats root (`readGlobalSessionSnapshot` in `sync/persist-cache.ts`). The global snapshot keeps every session the sidebar last rendered, whatever its age, and fills the rest with the most recently updated active sessions: 200, falling back to 100, 50, 25, 10 and none on size or quota (256 K characters), plus every ancestor of a kept session, stripped like the directory snapshots. When the sidebar's sessions alone do not fit, it keeps the first half of them in sidebar order, then a quarter, and so on, so the top of the sidebar survives; it removes the stale value only when not even one fits. The sidebar's set comes from its row model (`retainSidebarRows` around `buildSessionSidebarRowModel`, outside search and outside the forced collapse of a block drag), in row order and capped at 400: every session row and its first child (so a collapsed parent keeps its chevron), a run's lanes, a folder's members (its header counts them), the first session of each group header (so a collapsed group is not empty), and one hidden session behind each "Show more" (so the control is there). A collapsed section (Chats, Pinned, In work, a custom section) keeps up to ten of its sessions: a section with no sessions is not drawn at all, so without them a collapsed Pinned section would appear only once the live list lands, and an In work worktree counts only through its tracked session, so sessions marked In work or pinned are kept first, then the rest. They take their header's place in sidebar order: the 400 cap keeps the top of the sidebar, and a time-grouped sidebar can put thousands of rows below the first screen. A custom section whose membership reads live state (running, waiting) or plans keeps none: its sessions are placed only once that state or the project context arrives, and a cached one would show under its project until then. A collapsed project or the Projects caption keeps none, since it is drawn whatever it holds and shows only live activity. Since the sidebar shows the top of each container in its own order, a launch from that set renders the same rows in the same order as the live list does once it lands. A changed set rewrites the snapshot from the loaded list (`sync/sidebar-snapshot.ts`), so switching to a quiet project and quitting keeps what was shown. A window that renders no sidebar (Mini Chat), or a runtime that just switched, keeps the sessions the stored snapshot already holds, minus the ones the list no longer has. The directory and managed-chats snapshots keep the sidebar's sessions beyond their newest 50 the same way. The chats root the server last reported is stored per runtime (`oc.chats-roots.v1.<runtime>`) and paints the Chats section and classifies cached chats on the first frame; the session snapshots are rewritten only after this launch's server has confirmed the root (`hasConfirmedChatsRoot`), and creating or deleting a chat directory always waits for it. It is keyed and stamped by runtime, schema-checked on read (corrupt or foreign data is removed and reads as no seed), excludes archived sessions, and is read again by `resetForRuntimeSwitch`. VS Code neither reads nor writes it: its sidebar covers the open workspace, which the directory snapshot already seeds. Seeded records never stand in for a complete record with the same signature, so the first live upsert or complete snapshot replaces each one; `hasLoaded` stays false and `status` never becomes `ready` on the seed. Before the first complete load the snapshot is rewritten only as saved contents plus explicit local mutations (`overlayMutationsSince` from revision 0), never from the partial list in memory; from the first complete load on it follows the active list, throttled with the directory snapshots. A directory refresh before that load does not update it.
- Per-directory refresh issues one inclusive request per directory (previously two), bounded to two requests across callers and prioritizing the current directory.
- The directory-refresh limit belongs to an instance visit. Switching retires queued refreshes and gives the replacement instance fresh slots; old completions release only their captured slots. One owner spans the whole multi-directory refresh, so a worker cannot start its next old directory under the new instance. Same-instance transport changes retain the slots.
- Each directory is an independent completeness scope. A failed directory preserves its previous sessions while successful directories reconcile normally.
- Fetch failure must remain distinguishable from a successful empty list; failed scopes cannot destructively clear cached sessions.
- Runtime switch increments the load generation and clears the previous runtime's snapshot so stale in-flight work cannot commit.
- Live session mutations update the cache directly after successful SDK actions; they preserve stable directory metadata when lighter event payloads omit it.
- Live directory-store sessions handed to a load or a directory refresh only fill gaps: they add sessions the cache does not hold, active or archived, and never replace a record it does. The cache hears every session event and action result itself, while a directory store can keep an old copy of a session it does not own; when that copy won, sessions the user had marked done came back under "In work" until the next full load. The desktop sidebar and the mobile sessions sheet apply the same rule when they combine the two sources.
- Full and per-directory loads capture a mutation revision. At commit time they overlay only per-session create/update/archive/delete/move mutations newer than that baseline, including no-op deletion tombstones, so an older response cannot undo newer local authority.

### Why a stream gap reads the head

With 3,400 sessions a full 45-second poll downloaded 7 pages and about 4.75 MB, even when nothing changed. Live events cover every session the server's OpenCode creates. Reading the newest-updated head after a stream gap discovers creations the gap hid at a cost bounded by recent changes; complete snapshots on startup, return from hidden state, and every 10 minutes retain recovery for missed deletions. Only their committed snapshot can prove absence. The poll's schedule is in `sync/DOCUMENTATION.md` (*Global session list*).

A session's permission mode lives in its OpenCode record (`metadata.permissions.mode`); `permissionStore.getSessionMode` reads the session's own mode, else its nearest parent's, from the sync stores and the global sessions cache, and `setSessionMode` writes the session's metadata through `patchSessionMetadata`, showing the chosen mode in `pending` until the write lands and the old one again when it fails. A session of an isolated space is written through the same route into its space. VS Code keeps the extension host's on/off snapshot (`modes`, `hydrate`, `applySnapshot`) with a monotonic revision; the UI rejects lower revisions and any completion captured before a runtime reset. The version-2 store retains an old unscoped VS Code policy only as a one-runtime legacy migration candidate, then removes it after successful migration.

Shared safe storage treats durable failures per key. A quota or access failure creates an ephemeral override or tombstone for that key without disabling reads and writes for unrelated keys; later writes retry the durable backend. Deferred adapters retain failed operations for a later flush, and malformed Zustand JSON is removed and treated as missing so hydration can recover.

Settings fields are declared once in the settings registry (`packages/ui/src/lib/settings/DOCUMENTATION.md`); the sync described here iterates that registry rather than naming keys. Project and UI settings use successful settings synchronization as authority for the fields the snapshot supplies. A field the server omits is "unset", not "reset": the window keeps whatever value it already holds and nothing is written back — a bootstrap never seeds the server from local state. The one exception is the project list, whose omission still means an empty list (`useProjectsStore`). Theme fields follow the same keep-what-you-hold rule and additionally adopt only on bootstrap-grade syncs; settings save echoes never adopt a theme. A write reaches the server only because a person changed something in this window: the theme context writes only from its user-facing setters (never on mount or on adoption), and the store-subscribing auto-savers (`appearanceAutoSave`, `modelPrefsAutoSave`) treat changes made while `isApplyingServerSettings()` is true as a new baseline rather than a change to send. `updateDesktopSettings` additionally drops any key whose value equals the last value the server was seen holding for this runtime, so an echo or a toggle back to the server's value inside the debounce window produces no request. Device-scoped registry fields (window controls, mobile keyboard mode, input bar offset) never leave the install: they are dropped from writes, persisted only locally, and adopted from a pre-split server document once per runtime as a seed. Per-surface profile fields arrive already resolved for this client's surface kind (`lib/settings/surface.ts`); the stores never see another kind's value. VS Code settings broadcasts may still adopt shared workspace pointers without replacing each webview's editor-derived theme. Transport or settings-load failure dispatches no synchronization event and preserves current state. Settings save responses are partial patches and must not clear unrelated in-memory preferences or local mirrors. Debounced settings writes flush best-effort on page hide, document hidden, app freeze, and unload — canceling the pending timer so the write happens exactly once — because a write lost inside the debounce window lets the stale server snapshot override the change on next startup; a hard process kill can still lose the in-flight request. The unload flush uses `keepalive: true` on the HTTP write, because a plain fetch started from `pagehide`/`beforeunload` is cancelled with the document; `navigator.sendBeacon` is not used, as it cannot carry the runtime bearer header. On Capacitor neither `pagehide` nor `beforeunload` fires when the OS suspends the app, so the flush also runs on `App.appStateChange` going inactive.

Session defaults belong to the active runtime. Switching instances clears the in-memory defaults and directory config snapshots; persisted config hydrates only when its recorded runtime matches. Legacy snapshots without an owner are refetched. Initialization, health checks, and directory activation reject obsolete continuations, including A to B to A switches. The delayed startup agent recheck belongs to that initialization's instance generation: a switch away retires it even after returning, while a LAN/relay transport change for the same instance keeps it. Mobile preserves initialization across such transport changes, so there is no replacement startup timer.

Persisted config (`config-store`) holds selections only. The provider and agent catalogs and their `*Loaded` flags stay in memory, both top level and per directory. VS Code gives every OpenChamber webview one origin, so each localStorage write reaches every webview in every window as a `StorageEvent` carrying the old and the new value. With the catalogs included, one write was tens of megabytes, and the shared webview renderer ran out of memory. A cold start therefore paints the pickers once `initializeApp` / `activateDirectory` load the catalogs; an empty hydrated snapshot reports not-loaded, never an authoritative empty list. The last live catalogs are kept instead in IndexedDB (`configCatalogCache.ts`, which fires no `StorageEvent`), keyed by runtime and config directory, bounded to 24 directories, with a schema version; a record that fails its shape check or names another schema is deleted on read. Records hold only what the pickers and composer show, built field by field from an allowlist and read through strict schemas: provider, model and variant `settings`/`headers`/`body`, an agent's request (apart from its numeric `temperature`/`topP`) and its system prompt are never written, because they carry API keys and authorization headers. At startup and on a directory switch the cached catalog fills a directory whose live catalog has not loaded, without setting `*Loaded`: the composer pickers render from it, Settings pickers and recovery loops keep waiting for a live load. Only live loads write the cache, 3 s after they apply and only when no catalog event for that directory arrived since the load began (the re-read the event triggers writes instead), so a starting location's partial first answer is never stored; an empty answer is written only by a re-read. A location OpenCode is still starting answers empty, then partial, so the first live answer for a directory shown from the cache is held back when it lists fewer models or agents than the cache, and re-read once after 2.5 s; that re-read replaces the cache whatever it holds. Older blobs that still carry catalogs hydrate as before. The slim format is persist version 1: a build without it has no `migrate` for version 1 and skips the blob, so it gets a cold start instead of reading `snapshot.agents` on a snapshot that has none. The persist middleware writes after every `set()`, including one whose updater returns the same state, so selection setters (`setProvider`, `setModel`, `setAgent` and the model it resolves) check for an unchanged selection before calling `set()`.

Until a directory's live catalog has loaded (the snapshot's `providersLoaded`, which a catalog shown from the local cache never sets), configured project and global model identifiers stay selected even when the catalog does not list them, except for an Auto selection the server has confirmed it cannot honour. A draft can display its configured identifier before model metadata arrives, and the missing catalog never selects Big Pickle in its place. Once the live catalog has loaded, a model it does not list is skipped for the next one down the cascade: a project default whose provider was removed or switched off gives way to the global default, and so on to the agent's pin, OpenCode's `model` and the last chat pick. When none of the named models is listed, the first one stands, marked as missing; the fallback is only for a user who named no model. The stored defaults are left as they are, so reconnecting the provider brings the model back on the next new session. An unknown settings document defers fallback selection; a successful document with no configured model permits the normal OpenCode fallback. Before that fallback comes the model last picked in a chat composer (`lastSelectedModel`, a synced profile setting written only by the composer's model picker and the favorite-model shortcuts, never by other model pickers or session restores), so a new session starts where the user last chose when nothing configured names a model. Like a configured identifier it stands until the live catalog loads and is skipped when that catalog does not list it; a model hidden since is skipped, and so is an Auto pick the server cannot honour. The window also keeps which computer the pick was made on (`lastSelectedModelOrigin`, local to the window; a pick synced from another window counts as this computer's). On any other computer the pick is used only once that computer's catalog lists it, and it never stands there as missing, so a draft aimed at a machine starts on a model that machine has, and a draft here after a pick on a machine starts on one this computer has. The fallback itself (Big Pickle, else the first model) skips models hidden in the picker, on the client and in the server's session routes; a configured project, settings, agent, or OpenCode model is honoured even when hidden, and with every model hidden the unfiltered pick stands. Saved thinking preferences stay in settings; an OpenCode config `model` carries its effort as a `#variant` suffix, and a discovered model's supported variants determine the effective thinking level.

Each `provider/model` also remembers the thinking level last chosen for it (`lastUsedEfforts`, a synced profile map). Resolution when a session has no saved pick for the model: the level configured for that model (the project or Settings default model's level, or the active agent's pinned level for its own model), then the remembered level, then Default. A remembered level the model no longer offers is ignored, and an explicit Default is stored as `null` so it stays a choice rather than "nothing remembered". A picker change writes it immediately, before any conversation: the variant menu, mobile effort chips, the cycle shortcut, and the left/right keys in the model picker. A successful user composer send records the level it carried too. A BTW fork reads the map but never writes it, and neither do queued delivery, scheduled tasks or other background sends. A value never moves to another model.

The same order is read by the server's session routes when a tool creates a session or names a model without a variant, and by the Plan/Todo send dialog when its model changes. A send that names no model keeps the session record's own selection, and an explicitly requested variant still wins. Scheduled tasks keep their own selection and never read chat effort memory at run time.

### Why a removed provider's model is skipped, not cleared

A configured model whose provider is gone is skipped each time the cascade runs, and the setting stays as it is. Clearing it when the provider is disconnected was the alternative. That only catches a removal made through OpenChamber, misses `opencode auth logout`, a removed environment key or a config edit, and loses the choice for someone who disconnects to sign in again. Skipping needs an authoritative catalog: OpenCode 2.2 answers a directory's first provider and model read only after its plugins activate (a 503 after 5 s, never a partial list), so a live load is complete. One partial list remains: while OpenCode 2.4.1 takes in a changed managed config, it lists only its own `opencode` provider for 50 ms to 1.2 s (measured). Such a list never counts another provider's model as missing, and no named model is ever replaced by Big Pickle or another unchosen model: that sent a user's text to a provider they did not pick, and the pick stayed after the reload. Before one arrives, or when it is empty, nothing counts as missing, which keeps the protection against starting a session on Big Pickle while providers load. Settings shows a warning under a model new sessions skip (`selectIsModelMissingFromCatalog`). A model the user picked by hand is never replaced, even once its provider is gone; the composer marks it with the warning icon and says why in its tooltip, the way it marks a missing agent, and the send is left to fail with OpenCode's error.

### Why the last chat pick keeps its computer, not one pick per computer

`lastSelectedModel` is one synced setting, while a hub and its machines each have their own catalog. Standing as missing everywhere put the hub's last model on a machine draft (and a machine's on a draft here) with the warning icon, a model nobody chose for that computer. The window now keeps the computer of its last pick, and only there does the pick stand as missing. A separate last pick per computer was the alternative; it adds remembered state nobody asked for, and a folder already remembers its own model in its snapshot. Skipping the last pick on every machine would lose a pick made on that machine. The origin stays in the window and is not synced: another window's pick counts as this computer's, which keeps the single-server rule above for a provider that registers late.

Project defaults include `defaultAgent`, `defaultModel`, and `defaultVariant`.
The project agent precedes the global agent, then OpenCode's default and the
primary-agent fallback. Settings parsers retain all three fields on every read
and save echo. The project editor loads agents, models, and effort options for
the edited project without changing the active chat's configuration.
Manual model and effort selections survive catalog gaps too. A missing catalog
entry is not a request to replace a user's choice. Directory snapshots retain
the effort override separately from its inherited value, including explicit
`Default`. Fresh drafts inherit their project's effort before the global one.

A chat takes the Chats defaults (`chatsDefaultAgent`, `chatsDefaultModel`,
`chatsDefaultVariant`, from Settings > Sessions > Chats) in the project's place.
That holds for any folder under the managed Chats root, a root inside a
registered checkout included, and for an open chat draft before its folder is
active. The rest of the cascade is unchanged, so an empty Chats field falls to
the global default. Changing a Chats default reaches an open chat draft and
nothing else, and only the fields the draft still follows: a model, agent or
thinking level picked in the draft stays. While a chat draft is open on a Chats
model or agent, changing the New sessions default leaves that draft alone. In a
new draft, switching to an agent with no model of its own falls back to the
project or Chats default model before the global one; an existing session keeps
falling back to the global model.

A thinking level belongs to its model. An empty project or Chats level on the
same model as New sessions takes the remembered level for that model first,
then the New sessions level (`scopeDefaultCandidates`, `fallbackVariant`); on a
different model it never borrows the New sessions level. Switching agents in a
draft resolves the same order (`resolveInheritedDefaultVariant`), and a Chats
level change recomputes the inherited level of a draft whose hand-picked model
is the Chats model, keeping only a thinking level picked in the draft.

### Why the Chats defaults take the project's slot

A chat has no project, so the Chats defaults fill the project's place in the one
cascade the composer, the session routes and scheduled tasks share. A rung of
their own between project and global was the alternative. It would add a third
configured candidate to every resolver and a three-way rule for which model a
saved thinking level belongs to, for a case where the project rung is always
empty.

A session started from outside the composer (the Plan/Todo send dialog, and a
new worktree session it creates) starts on the defaults of the directory it
runs in. A new scheduled task does too, with `toPin`: the answer then
skips Auto and leaves out an agent the directory's loaded list does not have,
because the task stores both by name. The editor's rules are in
`components/session/DOCUMENTATION.md`.
`resolveDirectoryDefaultSelection(directory)` runs the same cascade on that
directory's catalogs, project defaults and OpenCode config, fetching the
config when nothing has synced it yet, and writes nothing to the current
selection. The dialog opens on its project's defaults; a new worktree session
re-resolves what the user did not pick for its own folder after the worktree
exists (`resolveExecutionForDirectory`). An agent the directory cannot name
yet is left unset, so OpenCode applies its own default there.

### Why the dialog does not start from the composer pick

The composer holds the pick of whatever session is open, often in another
project. Seeding the dialog from it sent that project's model and agent into
the new session, and a directory switch while a worktree was being created
changed which project's pick that was. Resolution keyed by the target directory
has no such dependency on what is active.

The agent and the model carry separate provenance. `setAgent` records the agent
as picked (`agentSelectionSource: 'manual'`) and leaves `selectionSource` to
describe the model alone, so an agent's pinned model stays inherited and is
never saved as a per-agent session override. Every path that re-resolves
defaults (`loadAgents`, the config-defaults reconcile, `loadSessionDefaults`,
the draft re-apply after activation, the Defaults settings page) keeps a picked
agent together with the model `setAgent` resolved for it. Only
`applyDefaultModelAgentSelection` and activating a directory with no snapshot
clear the pick. An effort picked in a draft is a choice of its own: those same
paths leave the draft alone while `currentVariantSelection.override` is set.

Switching agents resolves the target agent's model in this order: the model
picked for that agent in this session, the agent's pinned model, the current
manual model when neither agent pins one, then the defaults. A model picked in
the composer belongs to the agent it was picked for: before resolving, `setAgent`
saves an unsent pick still on screen as the previous agent's session model, so
every pick path (desktop list, mobile list, favorite-model shortcuts) comes back
with that agent and never moves to another agent that pins its own. An unsent
pick the new agent's model replaces is dropped from `sessionPickedModels`, and
the session's saved model becomes the new agent's, because readers outside the
composer (guest prompts, form replies) take either as the next message's model.
A target whose pinned model the catalog does not list still counts as pinned:
it gets the defaults, never the previous agent's manual model.

With Settings → Chat → Composer → *Keep the model and thinking level when
switching agents* on (`keepModelOnAgentSwitch`, a profile preference, off by
default), a switch the person makes (`setAgent(name, { pick: true })`: the
agent menu on desktop and mobile, the composer's cycle key, the global cycle
shortcut) keeps the model and the level on screen for any target that does not
pin a model the catalog lists. A model saved for the target in this session
does not apply; the kept pair becomes the target's own session model and level
instead, so the composer's per-agent restores and a reopened session show the
same pair, and it is held as the session's unsent model pick, so the next send
switches to it even when the agent pick settles (switching back to the agent
the session record already names). A target with a listed pin gets its pin
before any model remembered for it in this session, and the pin is recorded as
its session model so the per-agent restore does not bring the remembered one
back. The level stays inherited when the target would inherit the same
one, and travels as a choice when it would not (a level the previous agent
pinned for its own model). Restores, defaults and following a switch made elsewhere pass
no `pick` and are unaffected, so opening a session still shows that session's
own model. Columns with their own selection (BTW, a pinned column) never move
the model with the agent; the setting carries their level to the picked agent.
Carrying a level writes nothing to the model's remembered level
(`lastUsedEfforts`): nobody chose it. Subagents run on their own configuration
on the server and are untouched.

### Why the setting acts on picks and not on every `setAgent`

`setAgent` also restores a session's agent when it opens, follows the record,
and applies defaults. Keeping the model there would show the previous session's
model on a session that ran on another one. Only a person's switch is a request
to change what the agent may do while keeping who answers.

### Why a pinned agent's model wins over an unsent pick

An agent that pins a model is a choice of model too: people keep one agent per
model and switch agents to switch models (#3391). Carrying an unsent pick into
such an agent and saving it as that agent's model replaced the pin for the rest
of the session, one switch at a time. The composer shows the agent's model as
soon as the agent changes, so what is sent matches what is shown; a person who
wants another model on that agent picks it after choosing the agent. Picker
changes make no session API writes,
except while the session's turn waits for an automatic retry or when resuming a
goal (`sync/session-actions.ts` `applyModelPickToRetry`, driven by
`hooks/useRetryModelPick.ts` and `lib/sessionGoalActions.ts`), because OpenCode
reloads the session's model before every attempt and goal continuations keep
the stored session model.

### Why only a pick moves an open session to another model

The unsent model pick (`useSelectionStore.pickSessionModel`, held per runtime
and session for the page's life) and an unsent agent pick, which brings its model, are what
a send from the composer, a queued message, `/compact` and a form reply switch
the session to. Choosing an effort makes a model pick too, because the effort is
part of the model sent. The model the composer merely keeps, such as one saved
in this browser before another client switched the session, never outranks the
session record: `ModelControls` shows the record's model unless an unsent pick
holds another, and a switch made elsewhere after the pick replaces it. Comparing
the composer's model with the server's, as sends did before, could not tell a
pick from a kept selection, so a stale tab switched the session back (#7456).
Writing the model at pick time was rejected for the same reason agent picks wait
for the send: every switch is a record in the transcript.

### Why a pick reaches a retrying turn and waits during plain generation

A turn stuck in a retry wait does nothing until its next attempt, so a model
picked then is the person moving the turn off a failing model; the switch makes
the next attempt run on it and the turn goes on, as the limit-failover plugin
does from OpenCode's retry hook. During plain generation the same switch would
also land mid-turn: OpenCode reloads the model before every step, so the rest of
the turn would run on the new model after the next tool call. That pick waits
for the next send instead, or for the retry wait if the turn falls into one
first. Auto waits for the next send too, because it routes a prompt and a retry
has none.

An open session's agent goes both ways. A pick applies to the session when the
next message is sent (`switchAgent` before the prompt). Until then it is the
session's unsent pick (`useSelectionStore.pickSessionAgent`, persisted): the
agent menu, the composer's cycle key and the global cycle shortcut make one,
and only another pick replaces it. The composer sends it even when the
app-wide `currentAgentName` has drifted from it. A message that carries it
settles it (`settleSessionAgentPick`) as the send leaves or as the queue
accepts it, so a switch another client makes meanwhile shows even when its
events arrive merged; a failed send gives the pick back while the composer
still shows it, and a shell command carries no agent. A record that reaches the
pick settles it too, and picking the agent the session already runs on holds
nothing. Every switch, whoever made it (this composer,
another client, a plugin), lands on OpenCode's session record through
`session.agent.selected`, and `ModelControls` follows the record through
`useSelectionStore.followSessionAgent`. That store remembers, per session and
persisted, the record agent the composer last followed: a record agent it has
not followed yet is a newer switch and replaces what the composer shows,
unless a pick is unsent, which it only marks as followed. Other writers of the
session's agent (history and record restores, `setAgent` from Settings or a
directory snapshot) cannot replace an unsent pick either. Following moves the
agent only (`setAgent(name, { keepModel: true })`): the session keeps running
on its own model, so neither the agent's pinned nor its remembered model is
applied, and Auto stays.

### Why an agent pick waits for the send

A pick writes nothing to the session record. Writing it at pick time was
rejected: every switch is a durable record that shows in the transcript, so
cycling through agents left a switch line per press. Holding the pick as unsent in the selection
store, and letting nothing but another pick or the send replace it, keeps the
transcript to the switches that ran a message.

The agent shown is the agent sent. The picker labels an open session with its
`sessionAgentSelections` entry, while a send carries the config store's
`currentAgentName`, which other sessions, directory snapshots and agent-list
reloads also write. `ModelControls` therefore brings `currentAgentName` back to
the session's entry whenever the two differ, through `setAgent` so the
session's remembered model for that agent comes with it (`keepModel` under
Auto). Without it, returning to a session could show Build and send the agent
another session left behind.

The model follows the same rule through `isSessionModelSwitched` /
`markSessionModelFollowed`, keyed `provider/model#variant`. A record model the
composer has not reconciled with yet outranks a manual model and its effort
(an effort only when the record carries one); with nothing reconciled yet,
a manual model that disagrees with the record keeps winning, as before. A
saved Auto is never replaced: the router itself switches the session's model
every turn, so those switches are only recorded as reconciled.

A queued `/compact` switches the session to the model it captured, possibly
after the user picked another one. The composer records that model when it
queues the command (`markSessionModelQueued`, in memory like the pick), and the
record reaching it counts as this composer's own switch: an unsent pick and its
effort stay for the next send. With no unsent pick the composer follows the
record as usual.

Project-default editing is available in desktop web and Electron. Hosted mobile
and Capacitor consume those defaults through the shared composer but have no
project-default editor. VS Code retains its workspace-project behavior and does
not adopt or edit these project settings.

`loadSessionDefaults` publishes preferences independently of OpenCode health and catalog requests. Cold directory activation starts providers and agents concurrently. Agent selection uses the latest committed preferences without waiting for providers or issuing a second settings read. Explicit preference edits update a draft immediately, and late settings responses preserve newer edits. Agent-pinned and OpenCode-config model identifiers can be selected before their catalog entries arrive.

Provider and agent catalogs carry separate successful-load flags in directory snapshots, including successful empty responses. Pickers become interactive when their own catalog is available. A known selected identifier can be displayed earlier. The composer keeps a loading label until it knows the choice or has the inputs to establish an empty selection; providers arriving alone cannot reveal an empty agent picker.

Provider reads share one request per directory, both in `loadProviders` and in the client's `getProvidersForConfig`. A read prompted by a change passes `fresh`: it waits out any request started before that call, including an earlier fresh request. Callers waiting together share the replacement started afterward. Fresh agent loads follow the same rule after generation invalidation. When every attempt for the active directory fails and it has never loaded, one delayed retry follows; without it nothing re-reads that directory until something unrelated, such as Settings → Providers, asks.

A fresh provider read waiting behind another request keeps its original instance owner; an instance switch retires it before it starts another catalog read. The Settings agent loader likewise checks its generation after the agent list arrives, before fetching per-agent source metadata. Rejecting only the final publication would still send old directories to the replacement instance.

### Why image models load with the catalog and stay out of `providers`

`getProvidersForConfig` asks `model.list` for chat and image models, because OpenCode lists chat models only by default and a provider whose models all generate images would vanish from Settings → Providers, leaving it impossible to edit or disable there. `loadProviders` keeps `providers`, which every chat picker reads, to chat models (an unset `type` is chat). A provider with no chat model goes to `settingsOnlyProviders`, which only Settings → Providers reads through `selectSettingsOnlyProvidersForDirectory`: one with image models carries them, and one with no model at all carries an empty list. The second case is what a Copilot Free or Student sign-in leaves: OpenCode lists the provider and its stored credential and answers no model. Adding those providers to `providers` with an empty or image-only model list was rejected: the pickers, default-model resolution and the catalog cache all treat a listed model as one a chat can run. The list is runtime-only and is not persisted or cached.

Since OpenCode 2.2 the provider and model routes wait for the directory's plugins, so the first provider read of a directory OpenCode has not started is complete, and `getProvidersForConfig` asks for models, the default and providers together. The agent route stopped waiting in 2.2.7: the first agent read of such a directory answers an empty list, and the full list follows about half a second later through `agent.updated`. `listAgents` therefore takes an empty answer as "not activated yet": it waits on `model.default`, which waits for the directory's plugins, and reads the agents once more, so the store never commits that empty list as a loaded catalog. Before, it did, and the agent picker showed the session's agent as missing from its folder until the event's re-read arrived; the old answer to this, holding a first load that came back smaller than the cached list, went with the move to 2.2.0. A list still empty after the wait is the folder's answer. The `agent.updated` re-read stays and also covers a wait that timed out. For a folder inside an isolated space the providers come from the host project the space was made from, so a catalog event in that project also takes the space's loaded folders out of the freshness window. A catalog event still means the catalog changed (a provider connected, a config edit, a plugin reloaded). Provider refreshes re-read the active catalog directory and the event locations, so a mounted Settings project updates even while Chat owns another catalog. Every catalog event also calls `markConfigCatalogStale(kind, directory)`, which takes that directory's providers or agents out of the 30-second freshness window (`null`, for a server-wide event such as a credential change, takes out all of them). Switching back to a directory whose catalog changed while it was in the background therefore re-reads it. Meanwhile the composer labels the selected model, its efforts and the agent with `selectKnownCatalogModel` / `selectKnownAgent`, which fall back to any other directory's snapshot, so a cold directory shows the name it already knows rather than a raw id or "Select agent". That fallback is display only: selection, effort resolution and validation read the active catalog, and a model or agent no catalog knows is shown as before.

A session that moves to another folder takes the composer's model, effort and agent with it (`activateDirectory` with `keepSelection`): the destination's own snapshot holds what was last used there, and showing that would send the session's next message on another model. They arrive marked as the user's choice, also when nobody picked them, so the destination's defaults do not replace them when its catalog loads. An effort picked in a project draft travels to another worktree of the same project (`activateDirectory` with `preserveManualModel`), also while the model is still the automatic one. `currentVariant` is what a send carries, so every loader that keeps a pick in `currentVariantSelection` also writes that pick to `currentVariant` (`variantAfterResolve`) instead of the default it resolved for the model; otherwise the picker showed the pick and the send used the default. Marks carry a revision, and a load that began before the latest mark for its directory does not make that directory fresh again.

Settings reads retain overlapping local mutations until the read settles, including writes that finish before the older GET returns and toggles that cancel a pending write. Both the returned document and GET cache use that reconciled result. An older GET cannot replace newer server-value knowledge used to deduplicate writes.

Project ordering defaults to manual. Session display persistence v3 migrates the previously shipped `recent` project order to `manual` while preserving every other explicit sort mode.

Session display persistence keeps a hydrated local cache for the independent all-projects/single-project mode, session grouping, project sort, and Recent preference; successful server settings snapshots are authoritative for the fields they carry, and a field the server omits leaves the local cache untouched (it is not seeded back to the server). The last confirmed or manually selected project and sticky-header preference stay local to the device. Draft target changes do not write the picker selection; materialized session navigation updates it from the resolved project directory, except the launch restore of the last session, which belongs to the launch and leaves the remembered picker alone.

Session folders are stored by the OpenChamber server and shared by all of its clients (`packages/web/server/lib/session-folders/DOCUMENTATION.md` owns the stored format and the change semantics). `useSessionFoldersStore` shows the server's last answer with this device's not-yet-stored changes laid over it. Every folder action is one change (`lib/sessionFolders/folderChanges.ts`) that the store applies at once, queues in runtime-scoped storage (`oc.sessions.folderChanges.v2:<runtime>`, written immediately so a reload still sends it) and sends to `PATCH /api/session-folders` 150 ms later, up to 500 changes per request; a change stays queued until the server stored it, a failed write retries with backoff up to 30 s and again when the event stream reconnects, and a change the server rejects as malformed is dropped and the server copy read again. The server's answer and every later read replace the shown folders only when their revision is not older than the last one shown. `sync/session-folders-sync.ts` reads them again when the control stream announces `session-folders-changed` with a newer revision, after each reconnect, and when the window comes back (visible, focused, online or woken). A failed read keeps what is shown and retries with the same backoff; every folder request times out after 15 s (2 minutes for a device's whole copy, which on a slow link would never fit in 15 s) and counts as failed, so a hung one cannot hold the sync. A move records which folder each chat was in (`from`), and both sides skip a chat that has since moved elsewhere, so a move re-sent after a timeout or a reload cannot undo a newer one. Before the first successful read nothing is sent: on its first contact with a server a device hands its own folders from older versions to the server once (an `import` change, with any tombstones an older version left unsent), marks the runtime in `oc.sessions.foldersShared.v2:<runtime>` and only then shows the server's folders. Creates, renames, moves and deletions queued before that are already in the copy the import sends (deletions as tombstones) and leave the queue with it, since a new folder the server joins by name would otherwise come back as a second one under its local id; until that succeeds the local copy stays on screen. An import the server rejects is not sent again until the next start. Changes still queued after an import lose their `from`, since the folders it names may have joined server folders. A missing file on a server that stores shared folders is an empty list; a failed or malformed read keeps what is shown. A server from before shared folders answers 404 to `PATCH`; the store then writes its whole copy with `POST` the way older clients did, with the folders it deleted as tombstones, and gets no live updates from that server. The runtime-specific v2 browser keys stay as this device's cache of the server copy, flushed on runtime switch, page hide, freeze and unload. Which folders are collapsed stays on the device (`oc.sessions.folderCollapse.v2:<runtime>`) and is never read from the server. VS Code has no OpenChamber server, so its folders stay in its own storage and nothing is sent. File-search cache and in-flight keys include runtime plus directory and are cleared on endpoint reset.

Authoritative deletion uses an explicit runtime identity, and session-folder deletion scans every scope in the active runtime so archived assignments cannot survive after their session is gone; it reaches the server as a `forget-sessions` change, so the chat leaves its folder on every client. Closing a project sends `forget-scopes` for its root, its archive and each of its worktrees, so its folders do not come back when the project is added again. A session that moves (an agent's `session_move`, another client, the app's own move) leaves the folders of every scope that no longer holds it: `followSessionMove`, called from `relocateSession`, sends an `unassign` for each scope that does not contain the destination or that contains it only around a worktree holding it (`folderScopeKeepsMovedSession` in `lib/sessionFolders/folderScopes.ts`). Before, the id stayed in the old scope's folder, and the session showed in that folder after it moved. Archived scopes are kept: restoring a session moves it, and its archived placement is the restore's to settle.

Chat composer drafts, confirmed mentions, inline-comment drafts, and pinned sessions use the same runtime/directory/session ownership rule. Chat drafts use a bounded shared envelope and notify mounted composers when authoritative deletion clears their identity, preventing unmount autosave from resurrecting deleted text. Inline drafts have shared bounds of 50 sessions and 1 MiB of serialized data, and no count bound per session. At a bound the store refuses the new comment or the edit that grows it and evicts nothing, because each draft is something the person wrote and has not sent; the field keeps the text and a localized toast says why. An inline-comment draft filed by a surface that writes elsewhere (a VS Code code comment, `composing`) is the composer's open row from the moment it arrives: every keystroke is written to the store, so a reload or a surface swap loses nothing and a snapshot always carries the text the editor thread follows. Finishing it clears the flag; finishing it with no text removes it, while every other draft survives an empty edit because its attachment can be the quote itself. Context already written comes back past the bounds: a failed send, a fork, and a reverted or edited message restore everything they took. A browser annotation and a VS Code editor comment pass the bounds too, because their field has closed by the time they reach the store and a refusal would lose the text. Pins retain every valid composite key across runtimes without silent age/count eviction and are never pruned from the first startup list. Confirmed local deletion and routed deletion events clear immediately; after an authoritative baseline exists, a later complete omission also cleans persisted state. Ambiguous session-only legacy drafts and pins are not claimed.

Inline-comment drafts are one map under one storage key that every window of the app writes whole: desktop windows, Mini Chat, browser tabs, VS Code webviews. Each window adopts another's write from its `storage` event, so a comment made in the diff window shows in the chat window's composer, a send or removal in one window clears it in all, and a window's next write already carries what the others wrote. On the event a window first flushes its own pending write, then reads what storage holds now rather than the event's value, and never writes the adopted map back: two windows that wrote at once both end on the last write instead of replaying each other's older copy. A session whose drafts did not change keeps its arrays, so composers that show it do not re-render, and an open comment field nobody typed in follows the stored text and writes nothing on close. An unreadable value is ignored, never taken as an empty map. Two windows writing within the few milliseconds the event takes to arrive still lose the earlier write; that takes simultaneous actions in both windows.

### Why inline-comment drafts follow the other windows and not a per-window copy

The persist middleware writes the whole map, so a window that never read another's write erased it: a comment made in the diff window vanished from storage the moment the chat window changed any draft. Re-reading storage before each write would need its own deferred-flush machinery for a store that writes on every keystroke of a comment; adopting the `storage` event keeps the windows equal with the existing writes. Storage per session would shrink the race to one session's bucket, at the cost of a format migration for a race no single user hits.

Input history keeps both runtime-wide and runtime/directory/session buckets in one bounded browser-storage envelope. The per-bucket cap is configurable from 1 through 100 and defaults to 40. Recall defaults to the current session's bucket merged with the visible transcript's user prompts; the runtime-wide bucket is opt-in through the Chat setting. Lowering the limit trims older entries from every bucket at once and cannot restore what it discards. Every scope change, limit change, append, and session cleanup rereads the latest durable envelope before applying its mutation, so a stale tab preserves history written by another tab. A failed write retains bounded before/after snapshots. The next mutation applies that local delta to the latest durable data, preserving pending appends and session deletions together with unrelated changes from other tabs. A successful durable write clears the pending delta.

Server-owned queue acceptance records the original prompt and restorable attachments against its captured runtime/directory/session identity. Rejection records nothing. Automatic delivery and manual take do not record the accepted item again. VS Code retains recording at dispatch, using the full messages actually taken for sending.

Composer draft edits remain immediate in memory and use a trailing durable-write debounce. Pending text and confirmed mentions flush synchronously when the document becomes hidden, freezes, receives `pagehide`, switches identity, or unmounts; authoritative deletion cancels pending work before any lifecycle flush can run. The shared chat-draft envelope reuses its parsed snapshot until the storage value changes. Inline-comment draft byte accounting indexes serialized buckets and recalculates only the changed session bucket during normal edits; deferred storage still performs the final full-envelope serialization and lifecycle flush.

### `useTerminalStore.ts`

`useTerminalStore` owns terminal tab arrangement per directory plus PTY scrollback.

Tabs retain the server's interactive or command launch mode during adoption and attachment. A `terminal` tab in command mode (a reply command) keeps that mode when its session is cleared, persists it and hydrates exited with no session, so a reload never starts an interactive shell in it; its id equals its server session id, so reconciliation adopts the session back into it.

Scrollback is deliberately **not** stored on the tab. `buffers` is a separate map keyed by
directory and tab id, and `getBuffer()` returns a shared frozen empty buffer for tabs that
have produced no output. PTY output arrives at streaming frequency, so keeping it inside
`sessions` made every output chunk allocate a new tab, a new directory entry and a new
`sessions` map. That invalidated every tab-strip subscription, re-ran the project-action
run monitor, and made Zustand persist rewrite the session-storage snapshot per chunk.

Invariants to preserve when editing:

- Directory keys come from `normalizeTerminalDirectory` (`lib/pathNormalization.ts`) and
  nothing else. Server `cwd` strings, sidebar project paths and the panel's own directory
  all pass through it, so a folder has exactly one entry on every platform. Read `sessions`
  through `getDirectoryState`, never by indexing the map with a path normalized elsewhere.
- Output actions (`appendToBuffer`, `replaceBuffer`) must leave `sessions` referentially
  unchanged; only `buffers` and `nextChunkId` may change.
- Buffer entries are owned by their tab. `closeTab`, `removeDirectory`, `clearAll`, and
  rebinding a tab to a different terminal session must drop the entry.
- Output for an unknown tab is ignored rather than creating an orphan buffer.
- Only `sessions` and `nextTabId` are persisted. `partialize` reuses its previous
  projection while both are referentially unchanged, and the storage adapter skips a write
  for an unchanged projection, so streaming output performs no persistence work.
- Consumers that react to output must subscribe to `buffers`, not `sessions`.
- Action tab IDs remain stable while each command execution receives a fresh terminal ID.
  Starting or adopting a different execution resets its buffer sequence and preview together;
  reconnecting to the same execution and observing its exit preserve scrollback.
- Reconciliation selects one record per action before updating tabs. A running execution wins
  over retained exited records independently of listing order. An in-progress stop remains
  stopping until the same execution exits or explicit termination failure restores running.
- `terminalSessionObserver` shares one event-driven observation per terminal adapter across
  the visible sidebar, headers and panels for this computer's server. The existing empty-cwd
  listing returns all its sessions in one request; directory subscribers receive only their own
  records. A directory in an isolated space or on another machine has an observation of its own,
  which lists that directory on its server, since the empty-cwd listing never reaches it and a
  slow machine must not hold up this computer's refresh. A sidebar subscriber reconciles the
  complete list, including omitted known action directories on this computer's server.
  Initial observation, control-stream connection, terminal lifecycle invalidation, runtime
  switch, focus, visibility and online recovery request a coalesced refresh. An upstream's
  terminal notice refreshes each watched directory on that upstream. A notice from this
  computer still refreshes every observation, including machines whose relay streams are idle.
  Hidden/offline clients pause, failed reads preserve state, and the last consumer unsubscribes.
  A failed invalidation remains pending and retries after 2 seconds, doubling up
  to 60 seconds while a visible online observer remains. Success resets the backoff;
  disposing the observation cancels it. There is no periodic listing timer. Replaced runtimes cannot publish old
  responses. Mutation revisions are captured for every subscribed scope before the request.
- Passive action adoption may restore output but has no launch-time authority to open browser
  tabs. Preview navigation belongs to the initiating host directory even for a parent action.
- Server session listings capture the directory's per-action mutation revisions when the
  request starts. Coalesced callers share that first snapshot. A response cannot replace or
  remove an action execution mutated after its request began, while a fresh successful empty
  response still clears an omitted run.

### Why events and not polling

The server announces terminal lifecycle changes through the existing OpenChamber control
stream, so an idle header causes no terminal-list traffic. A five-second loop kept reading
an empty list while idle. Connection and visibility recovery read authoritative state to
cover missed events; invalidation bursts share one pending refresh. VS Code has no
OpenChamber control stream and explicitly does not support server terminals; focus recovery
remains available without opening a server-only stream there.

## Git / PR Stores

The Git and PR stores are the most important stores to understand before editing this directory.

### `useGitStore.ts`

`useGitStore` is a centralized active-runtime, per-directory Git cache.

Core model:

- active runtime owns one `directories` map keyed by directory
- each directory entry contains:
  - repo detection, and `repoUnreadable`: Git's message when Git could not tell whether the directory is a repository (`GIT_REPOSITORY_UNREADABLE`; a refused `safe.directory`, a Git that cannot start, a timeout). `isGitRepo` stays `null` then and every git surface shows `GitRepositoryUnreadableState` for the project root (Git's words, a retry, no "Initialize Git"), never a "not a repository" answer. A nested repository the user picked that reads as one shows its own content instead of the root's state. A nested repository selected under the root that Git cannot read is dropped like a stale selection instead, so the picker stays reachable. A directory whose status is already on screen keeps it through one such failed read and shows the state on the next one in a row; one known only from a cache, with no status yet, shows it at once instead of waiting forever. Any answer from Git clears it.
  - status, and `linesOwed`: the status came from a light read and no full read has landed yet, so it lists files without line counts. It is set from the mode of the read, never from whether `diffStats` is present, because the VS Code runtime's full status carries none. The first counts of such a status are not a change to its files: they keep cached diffs and `lastStatusChange`, where comparing against missing counts used to mark every file changed.
  - branches
  - log
  - identity
  - diff cache; `beginDiffRead` lets a view that reads a diff itself name it as in flight, so `prefetchDiffs` skips it
  - per-directory loading flags
  - freshness timestamps

Important properties:

- `directories: Map<string, DirectoryGitState>` is the source of truth
- loading state is per-directory, not global
- `ensureStatus()` and `ensureAll()` are the preferred entry points for consumers
- `fetchBranches()` reads local refs. `fetchBranches(directory, git, { remote: 'live' })` also asks every remote, which over SSH can make a hardware key ask for its PIN, so only a control the person clicks to ask for it passes that option (New worktree's "Fetch branches"). Opening a panel, a new chat, a picker or returning to the window never does. A later local refresh keeps the never-fetched branches that answer reported. Closing a PIN window refocuses the app, so the draft target's focus refresh skips a directory whose request still runs (`isAskingRemotes`); refreshes after a Git action do not wait for it
- a non-repository answer is cached for the repository-check window; `recheckRepository()` is the one way past it, for a directory that just became a repository (Initialize Git in the shared not-a-repository state, `views/git/InitializeGitButton.tsx`). It invalidates adapter caches through `notifyGitStatusInvalidated` and forces a fresh probe and status
- in-flight dedupe exists for status and `ensureAll()`; status dedupe is scoped to the per-directory status mutation revision, so a refresh requested after a mutation never joins a pre-mutation in-flight request. A shared status read never rejects: its failure is part of the answer, and `fetchStatus` throws it only in the callers that passed `throwOnError`, whichever of them started the read (`stores/gitStatusRead.ts`). Handing every caller the same rejecting promise made a background `ensureAll()` fail, unhandled, for another surface's read
- nested repository discovery (`nestedReposByRoot`, `nestedRepoSelection`, `ensureNestedRepos`) is per-root state for the repositories under a root — its submodules and nested checkouts — whether or not the root is itself a repository; a discovered list is stored as one entry with its completeness (`complete`, `incomplete`, or `unknown` for a server that does not say), discovery failure is a `null` marker (never a valid empty result), a runtime without the discovery route (VS Code) commits an `'unsupported'` marker, a forced refresh that fails keeps the previous entry, list and completeness alike, and an in-flight discovery whose runtime switched is discarded at commit time instead of repopulating the cleared map. The entry type and its pure selectors live in `stores/nestedRepoDiscovery.ts`: `selectNestedRepos` reads the list or marker (`useNestedRepos(root)` is its hook), `selectNestedReposCompleteness` the completeness, and `selectAutoNestedRepoExclusions` the repositories auto-select skips under a root that is no repository and has no selection: those dropped as stale plus those whose last probe said no repository or unreadable (`useAutoNestedRepoExclusions(root)` is its hook; a repository not probed yet stays a candidate). The request and the three completeness values come from `lib/gitDirectories.ts` (`listGitDirectories`, `GitDirectoriesUnsupportedError`). The list keeps the server's order: the repositories outside other repositories first, then the ones inside them. Selections are persisted per runtime + root, and `useEffectiveGitDirectory(root)` resolves the directory git surfaces operate on (the selected nested repository when there is one, `root` otherwise). Picking the root itself in the picker removes the selection instead of storing the root. A selection whose repository fails its probe is dropped and remembered session-only (`staleClearedSelections`) so auto-select does not re-pick it and loop walk+probe; manual picker picks bypass the memory. `hooks/useNestedGitDirectory.ts` owns the resolution flow (root probe, discovery, auto-select only for a root that is no repository, stale-selection recovery, the picker's `repositoryOptions`: the root first when it is a repository, then the discovered ones, then — once a repository is selected — that repository and the ones discovered under it, each listed once, so a selection adds the repositories deeper than the root's walk reaches and never loses the level above it) for every consuming surface (Git tab, diff view, pull-request view, walkthrough view, mobile changes, work-status project readout), and `git/NestedRepoResolutionStates.tsx` renders the shared pending/failed/unsupported/empty states. `hooks/useProjectRepositories.ts` builds on that flow for a surface that shows every repository under the root at once: it lists the repositories, reads each one's status through `fetchStatus`, and reports which have changes and which is active (`hooks/DOCUMENTATION.md`, *Every repository under a project root*). It adds no state to this store: the statuses stay in `directories`, the active repository stays `nestedRepoSelection`, and the one fact the store does not record, that a read ended without an answer, lives in the hook. A status read is merged into the stored one by `stores/gitStatusMerge.ts`: a light read brings no `diffStats` and no `upstreamComparison`, and for a branch without an upstream no count of commits ahead, so the stored `diffStats`, `upstreamComparison`, and, on the same branch without an upstream, `ahead` and `aheadBase` are kept. A detached HEAD keeps neither: it is called `HEAD` at every commit, so the name does not show that it moved. A light read that changes nothing else leaves the stored status object as it is. The context rail's Git badge counts the changed files of every listed repository together, with the same root the Git tab passes and the same list and rows (`useProjectRepositories` with `background`, `countChangedFiles`), so it agrees with what the Git tab lists whichever repository is active: a folder row that is a listed repository is not counted beside that repository's files. While the badge can show, the rail reads those statuses itself, since nothing else does until a git surface opens (agent-tool hints carry the session directory, which is the root). While the Work Status card hides the badge it reads only a remembered nested selection's status, once and again on each refresh hint for the root or that repository, because the card's readout of that repository has no other reader for a root hint
- worktree bootstrap polling and session/worktree machinery stay keyed on the project root even while a nested repository is selected; only git data and actions follow the selection
- runtime reset replaces all live entries with that runtime's persisted branch seeds and invalidates old completions
- status, branches, log, identity, repository probes, and prefetch diffs commit through runtime and per-channel generations
- a status answer outdated by a newer read or by a git change is dropped, except the first one of a directory that is behind file edits only: with nothing on screen yet it is stored with `lastStatusFetch: 0` ("no current read"), and the next answer replaces it. While agents work, each file change outdates the read in flight, so a panel that waited for a current answer stayed on "Checking repository" for as long as they worked (`awaitsFirstStatus`, `stores/gitStatusRead.ts`). It never follows a newer "not a repository", an unreadable repository or a runtime switch, nor a git action that ended after the read began: a branch switch, commit, stage or revert would show the old branch or list again. An invalidation counts as a git action unless its sender says `files`. Editor saves say so, and tools that write files, and shell or `execute` calls whose text runs no git beyond reading (`lib/gitCommands.ts`). A script that runs git without naming it passes for a file edit, so its old list can show until the re-read ends
- status mutations advance a revision so older refreshes cannot undo optimistic or confirmed index changes. The loading state is not tied to publishing a result: the newest visible status read owns it and clears it when it settles, a silent read never takes it, and an older visible read leaves a newer one's alone
- a successful status-affecting git mutation also advances that revision: the HTTP adapter's cache invalidation notifies the store through `lib/gitStatusInvalidation.ts` (the VS Code bridge adapter has no client-side status cache and emits nothing, so the `lib/gitApi.ts` facade notifies for it, and only for it). A mutation's invalidation names the runtime that answered it (`runtimeKeyOfResponse`), so a reply that lands after a switch to another server leaves that server's status read of the same path current
- `fetchStatus({ force: true })` and `fetchAll({ force: true })` cross both the store and runtime transport caches; a forced reconciliation must reach the active runtime rather than reuse an unexpired browser status snapshot
- status requests do not start while a managed worktree bootstrap is pending, and a response admitted before bootstrap began is discarded if it completes after the directory enters `pending`; the `--no-checkout` population window is not user working-tree state
- branch persistence is versioned, bounded (50 directories, 8 runtimes) and runtime-scoped: one storage key per runtime and directory plus an index, holding only local branches; earlier layouts are removed unread
- diff data has per-directory and aggregate count/UTF-8-byte limits; oversized single entries are rejected

#### Why an established root still discovers what is below it

A `git init` above real repositories (Initialize Git, a terminal, an agent) used to make the empty root win: discovery stopped, a nested selection stopped applying, and every git surface showed a history-less root with no way back (#4886). Such a root now resolves like a non-repository root, except that the picker lists the root first and auto-select never picks for it: the root is a repository the user may have created on purpose, so leaving it is the user's pick.

An established root keeps that picker for the same reason: a submodule is a repository under the project that the Git tab cannot otherwise reach, and the picker is the only place to switch to it. Choosing a submodule is explicit — auto-select never picks for a root that is a repository — and picking the root removes the selection. Discovery remains bounded, so a repository the scan does not reach is not listed: the scan covers 3 levels below the root, repositories inside repositories included, within a folder budget (`packages/web/server/lib/fs/DOCUMENTATION.md`). A repository deeper than that is listed once a repository above it is selected, because the selected repository is scanned as a root of its own. The stored completeness says whether the scan covered everything within its 3 levels. The rejected alternative was treating a discovered repository as the default for an established root: the root's own changes and history would vanish from every git surface on open. VS Code has no discovery route, so it keeps the earlier behavior.

#### Why a discovered list and its completeness are one entry

`nestedReposByRoot` holds `{ repositories, completeness }`, `null` or `'unsupported'` per root (`NestedRepoDiscoveryEntry` in `stores/nestedRepoDiscovery.ts`). Completeness describes one particular walk, so it exists only together with the list that walk produced: a failed or unsupported discovery has none, a failed refresh keeps the old list with the old value, and one store update commits both. The rejected alternative is a second map keyed by root, which can pair a list with the completeness of another walk, or keep a value for a root whose list is gone. `unknown` is a third value and never folded into the other two: a mobile app can talk to an older server whose answer has no `complete` field, and treating that as `complete` would hide a cut list while treating it as `incomplete` would warn on every project. The completeness selector answers `null` while there is no list: discovery pending, failed or unsupported.

#### Why the branch cache keeps local branches, one key per directory

The cache exists so the composer's branch selector paints on a cold start; every seeded directory still refreshes in the background (`lastBranchesFetch` stays 0). It used to hold the full `git branch -a` answer for every directory in one localStorage value. Worktrees repeat one repository's refs, so on a real install it reached 11 M characters (about 21 MB, near the origin's quota), remote-tracking refs were 78% of it, and every fetch for any directory parsed and rewrote all of it: about 40 ms of main thread before `setItem`. Now a write serializes one directory's local branches and a small index, so its cost does not grow with the number of directories. Remote refs arrive with the refresh. The rejected alternative kept the full list in per-directory keys: writes get cheap, but storage stays near the quota, and a full quota makes this and every other key stop persisting. The entry and the index are separate writes, so a full quota can persist an entry without its index; each seed removes entries the index does not list, which keeps them evictable. The earlier layouts are dropped, never converted: converting meant parsing the 21 MB value once more, and the cache refills on the next fetch.

#### Why automatic selections are not persisted

`autoNestedRepoSelections` marks guesses made with `selectNestedRepo(root, repository, { persist: false })`. Every persistence write excludes them, including writes for another root. The hook drops a guess once the root has its first commit; an unborn root retains it. Only explicit picker choices survive that transition and a restart.

The selection envelope uses version 2 under the existing storage key. Version 1 mixed automatic and manual choices with no intent marker, so it is discarded on read. Users can pick again, and non-repository roots discover again. Restoring those ambiguous records as explicit choices would make a committed root open an unrelated child after upgrading.

Surfaces with `recheckOnOpen` force discovery for both the project root and the selected repository on opening. A terminal can add a repository without emitting an invalidation event, so a cached empty or failed answer cannot be final. There is no polling while the surface stays open.

#### Why auto-select skips repositories inside a dot-directory

With nothing selected, the resolution flow used to auto-select the first discovered repository. For a folder that is not a repository but contains tool installs, discovery's first entry is a dot-directory (`~/.oh-my-zsh`, `~/.cache/...`), so opening a home directory attached the git surfaces to an unrelated repository the user never chose (#5357). Auto-select now takes the first candidate whose path carries no dot-segment, and picks nothing when every candidate is hidden: a repository under a dot-directory is tooling that happens to contain a `.git`, never the repository the user opened the folder for. Discovery and the picker are unchanged — hidden repositories are still listed and can be selected by hand — so the only thing given up is a guess. A wrapper folder with one visible checkout keeps opening straight into it. The rejected alternative was a global or per-project switch to disable nested discovery: it answers the same complaint with a setting every user would have to understand, while the picker already offers the choice this one would. The home directory itself is never searched (`discoversNestedRepos`): a project there exists to hold chats outside any project, the repositories under `~` are installs and unrelated checkouts, and the walk is slow, so its git surfaces show the plain not-a-repository state.

Diff prefetch admits at most two outstanding transport requests per runtime and directory across overlapping batches. Its 15-second deadline stops waiting for a result; it does not cancel server work. A timed-out request retains its path and concurrency slot until the transport settles, including across cache resets, so later batches cannot repeat it or exceed the limit. Saturated prefetch skips further work instead of queueing retries. Late timed-out results never enter the cache, and successful or rejected transport completion releases capacity. Duplicate or saturated demand does not invalidate a batch already running. The Git view schedules prefetch only while active; explicit file opens remain independent of background prefetch capacity.

`useGitIdentitiesStore.ts` owns the active runtime's author profile inventory, global author summary, default author, and temporary selection. Runtime endpoint reset clears all of them synchronously. Every load and mutation captures the runtime key and store generation before awaiting; profile mutations also carry per-profile generations, so a completion from another runtime or an older same-ID edit cannot publish. Profile responses pass the shared strict public DTO parser and cannot contain legacy authentication fields. In VS Code the webview adapter keeps profiles in webview memory for the lifetime of the view; neither the store nor the extension host persists them.

### Tracker stores

`useTrackerAuthStore` holds each tracker's auth status, keyed by tracker id; the trackers themselves come from `lib/trackers/registry.ts`. `refreshTrackers(apis.trackers)` reads the registry, marks any previously tracked provider missing from an authoritative `ready` provider list as `{ connected: false }`, and then refreshes every served tracker's status on connect in `App.tsx`, `MobileApp.tsx` and `ElectronMiniChatApp.tsx`; VS Code has no trackers. `trackerAccountIdOn` resolves the usable account for a given site origin case-insensitively and falls back to the current account only on trackers whose accounts carry no site origin. `isTrackerInstanceConnected`, `isTrackerInstanceDisconnected`, `hasValidTrackerAccount`, and `lostSiteLessTrackerProviders` expose authoritative per-site and site-less disconnect checks once `hasChecked` is true. `watchTrackerDisconnects` covers reads in flight: a pasted link or a picked item whose account disconnects before the whole read settles is refused, even when another account is current by then. A failed status read keeps the last status with its error and leaves an unchecked tracker unchecked so transient errors never masquerade as disconnects. Trackers are signed in on the runtime instance, so `runtimeEndpointReset.ts` drops every status and the registry's list on a switch, and a generation guard keeps an answer for the previous instance out of the new one.

`useSourceBoardStore` remembers, per runtime, the board's project, tab (`repository` or `tracker:<id>`) and each tracker's container (`trackerContainerByProvider`). Data stored before trackers had their own tabs (`tab: 'linear'`, `linearTeamId`) reads as `tracker:linear` and Linear's container.

### Source-control stores

`useSourceControlAuthStore`, `useChangeRequestContextStore`, and the transitional `useGitHubPrStatusStore` own provider-neutral source-control state. Bound status keys include runtime, provider instance, immutable account ID, repository ID, binding revision, directory, branch, and primary remote. Context keys include their directory and change-request identity. Despite its transitional name and legacy display aliases, `useGitHubPrStatusStore` performs network reads only through `SourceControlAPI.changeRequestStatus` with an exact `SourceControlReadContext`; it has no ambient `RuntimeAPIs.github` fallback.

Core model:

- each entry stores:
  - current PR status payload
  - loading / error state
  - whether initial status was resolved
  - refresh timestamps
  - watch count
  - runtime params
  - resolved identity

Important properties:

- `ensureEntry()` initializes a key lazily
- `setParams()` attaches runtime context
- parameter changes advance an entry revision; stale queued, successful, and failed requests cannot update a newer authority
- `startWatching()` / `stopWatching()` are for true live PR consumers only. Nothing polls a watched entry: `noteBranchActivity(directory)` (an agent turn finished there) and `noteWindowReturned()` (answers older than `60s`) refresh it, both wired by `lib/trackedItems/interest.ts`
- `refreshTargets()` supports one-shot multi-target bootstrap without turning on live watching
- an entry's open pull or merge request is a tracked item carrying its provider id and instance, read with the bound account (`getBranchTrackedPull`, `useBranchTrackedPulls`); the server pushes its live state and `applyTrackedPulls` lays it on every entry of that request, skipping entries whose full refresh is newer and leaving semantically unchanged entries untouched.
- PRs, merge requests, issues and discussions linked to sessions (any source-control provider) and tracker work items (Linear issues) are not in this store. A tracked thread is `{ provider, instance, kind, owner, repo, number, accountId? }` (`kind` `pull`, `issue` or `discussion`; a discussion's live state is `{ title, state: open | resolved | outdated | duplicate, answered }`) with an open provider id (`sourceControlProviderIdSchema`, so `linear` never reads as a thread) and a required instance. A tracked work item is `{ provider, kind: 'work-item', identifier }` keyed `${provider}|${IDENTIFIER}`; a Linear record stored before work items had a `kind` reads as one, under the same key, and its live state is `{ identifier, title, state: { name, category } }` (a record in the older `state.type` shape is dropped: it is a cache, and the server answers again). A GitHub thread without `instance` (the only shape that ever left it out, on the wire and in stored records) reads as github.com, so `trackedItemKey` produces the same strings and stored records stay valid. The server follows them (`packages/web/server/lib/tracked-items/`) and pushes changes over the OpenChamber event stream; `useTrackedItemsStore` holds what it sent, persisted for 12 h (at most 300 records, re-parsed on hydration, an older answer never replaces a newer one, and one that only advances `fetchedAt` keeps the held state object), keyed by runtime and item key. Surfaces declare what they show with `useTrackedItems` (`lib/trackedItems/interest.ts`), which sends the union only when it changes and again after a reconnect, and reads with `useTrackedPullVisualSummaries` / `useTrackedIssueStates` / `useTrackedWorkItemStates`; `useTrackedIssueStates` reads a discussion as an issue's badge does (resolved is completed, outdated is not planned, duplicate is duplicate), so every issue badge shows one unchanged. Pull and merge request badges go through `getLinkedChangeRequestVisualSummary`, the same colour rule as a branch's PR.
- runtime reset disposes timers, watchers, API references, and request ownership while inert namespaced snapshots remain isolated
- auth and context requests are deduplicated per provider instance and reject completions from an older runtime generation
- context failures preserve the last complete cached result instead of becoming authoritative empty data
- persisted status cache is versioned, TTL-filtered, and bounded for page refresh continuity, not broad background syncing
- status hydration accepts only entries carrying account, repository, and binding-revision authority; legacy entries cannot seed a bound request
- hydration verifies every serialized key authority dimension against the embedded identity; a current-shaped mismatch is discarded rather than re-keyed
- simultaneous bindings for one provider instance retain independent entries; bound selectors require the exact account, repository, revision, directory, branch, and primary remote
- a successful missing or `needs-attention` binding read clears prior status for that directory and invalidates in-flight completion; a failed binding read preserves prior cache
- a closed/merged PR is the branch's history, not live status: it is displayed and persisted, but never treated as authority
- closed/merged associations are read again on the same signals as missing PRs (an agent turn in the directory, a window return past `60s`), so a newer open PR (or authoritative `pr: null`) replaces them without a manual refresh
- hydrate restores a persisted closed/merged PR but resets its `lastDiscoveryPollAt`, so revalidation runs on the first watcher tick after a reload
- a successful refresh that returns `pr: null` replaces any previously cached PR authoritatively; a failed refresh keeps the previous one

`useWalkthroughStore.ts` keys entries, model and language choices, active requests, and progress pollers by runtime plus the full walkthrough target. Working-tree and branch targets need only their Git source. A pull-request target also carries the immutable `SourceControlReadContext` that discovered it, so equal PR numbers under different accounts, repositories, bindings, or provider instances cannot share client state. The client sends that context on every PR walkthrough operation and rejects successful read or generation responses unless they echo the exact authority tuple. Runtime reset aborts active requests, stops pollers, and clears pending entry-point targets before the new endpoint can reuse them.

#### Why linked pull request summaries are held per live state and not in the shared summary cache

`getLinkedChangeRequestVisualSummary` in `linkedChangeRequestSummary.ts` keeps its summaries in a `WeakMap` keyed by the tracked record's live state, one per summary signature, so a summary lives as long as the state it was derived from. `useTrackedItemsStore` keeps that state object until an answer with different content arrives; an answer that only advances `fetchedAt` updates the record around the same state. The shared summary cache behind branch and entry summaries holds 300 keys and drops the oldest when it is full, and nothing limits how many linked pull requests a window reads. Past the cap it evicts summaries that mounted rows still read, every read builds a new object, and the subscribed sidebar rows re-render until React throws #185.

## Ownership Rules

These rules are important. Breaking them tends to reintroduce idle CPU churn, stale UI, or rerender fanout.

1. No broad `directories` or `entries` subscriptions in normal UI components.
2. No root pollers for Git or PR.
3. No broad idle sweeps across many directories.
4. Prefer store `ensure*` methods over direct runtime API calls from views.
5. Visible consumers should drive refresh. Hidden consumers should not.
6. Header should not depend on PR store.
7. A closed context panel (or hidden git surface) should not create live PR work.
8. File tree Git status should update only when the file tree is visible.
9. Global session refresh must remain bounded and failure-isolated per directory.
10. Global session cache must not drive live activity indicators or message-loading state.

### Configuration stores and the Settings directory

`useAgentsStore`, `useCommandsStore`, `useSkillsStore`, `useMcpConfigStore` and
the provider half of `useConfigStore` describe directory-scoped configuration.
Provider and agent catalogs use the actual worktree directory when selected;
the parent project still supplies its OpenChamber project defaults.
An open session's catalog is its own folder's, also in `initializeApp` on a
start or reconnect and also for a folder outside every project (a chat): only
with no session open does startup load an unknown folder under the active
project. Borrowing the active project's catalog for an open chat offered that
project's agents, which the session cannot run (#5522).
An agent id shown anywhere is named the same way: `agentLabelById` reads the
catalog of the directory that agent runs in (the transcript, side chat, child or
dispatch target) and keeps an id that catalog does not hold exactly as written.
Until a catalog arrives a built-in keeps its translation; English only
capitalizes the id, so there the id itself shows. `subagent` stands for a run
that names no agent and is not an id. Two agents can share a display name, so
the delete confirmation in Settings also names the id.
OpenCode drops a switched-off agent from its catalog, so `knownAgentsByDirectory`
remembers names seen since start for the Settings list only.
A chat draft has no folder until its first character, so it reads the managed
Chats root, on start or reconnect too, where its commands and skills already
come from, and starts on the Chats defaults. The app's directory stays on the project, so opening a session in
that directory re-activates its catalog with no directory change to trigger it.
Reading the active project's catalog instead started the chat on that project's
`default_agent`, and the first send failed with the agent missing (#6283).
`loadSkills()` resolves `true` also when `/api/config/skills` answers with
`openCodeSkillsUnavailable: true`: the list then merges the scanned skills with
the ones already known (`skillsPartialRead.ts`) and may still miss some.
`skillsCompleteByDirectory` (`selectSkillsCatalogCompleteForDirectory`) records
whether the last successful read was complete; a caller that acts on a skill
being absent, such as case-insensitive slash lookup, checks it rather than the
load result.
`loadSkills(directory, { interactive: true })` is for a read someone is waiting
on, the composer's `$` picker: it skips the background-network queue, where a
read stands behind the git reads of every registered project. Every other
caller stays queued, and a queued read that is admitted
after an interactive one finds the list fresh and sends nothing.
The picker's rows come from `selectSkillsForPicker` (`skillPickerRows.ts`). For
a folder the server has not answered for yet, they are the user-level skills of
the list that loaded last for any folder, without MCP skills, which belong to a
folder: every new chat and worktree is a new folder, and its picker would
otherwise open on a spinner. The folder's own list replaces them when it
arrives, a failed read keeps them, and a server switch drops them. Nothing else reads them: a folder's
skills stay unknown to settings, slash lookup and sending until its own list
loads. The picker resets its highlighted row only when the listed names change,
so a background refresh that lists the same skills leaves the selection alone.
Two surfaces read them at once: the app (chat, autocompletes, pickers), which
wants the active project, and Settings, whose own project selector may point
somewhere else.

Each of them therefore keeps two things:

- a per-directory map (`agentsByDirectory`, `commandsByDirectory`,
  `skillsByDirectory`, `serversByDirectory`, `directoryScoped`);
- a flat mirror (`agents`, `commands`, `skills`, `mcpServers`, `providers`) that
  tracks the **active** directory only.

`config-store` hydrates provider catalogs only for the matching runtime, and only from blobs written before the selections-only format (persist version 1), which carry no catalogs and are never treated as incompatible. Since 1.x and 2.x used the same unversioned key, a cached list whose models lack 2.x variant arrays is discarded for its directory and marked unloaded; the active mirror is checked separately. Valid 2.x lists, other directories, agents, and saved model and effort selections remain available. A successful provider read replaces the discarded list.

A project whose OpenCode config OpenCode rejects (`ConfigInvalidError` and the
other `Config*Error` names) is recorded in `useConfigStore.projectConfigErrors`,
keyed by config directory, runtime-only. `loadAgents` stops retrying on it and a
successful load clears it. `initializeApp` treats it as that project's failure,
not the app's: startup completes so other projects stay reachable, and
`ProjectConfigErrorToast` shows the file and message while that project is
active.

Any other failed `initializeApp` attempt records `lastInitFailure` (runtime-only,
cleared on success and on runtime switch): which step failed —
`serverUnreachable` (no answer or a gateway error), `openCodeUnavailable` (the
server answered but OpenCode is not healthy), `loadAgents`, or `unexpected` —
plus the error text when there is one. The startup recovery screen reads it, so
only a real network failure tells the user to check that the server is running.

#### What they hold: OpenCode 2 entity shapes

The mutation payloads these stores send are the v2 entities documented in
`packages/web/server/lib/opencode/DOCUMENTATION.md` ("Entity routes (v2
shapes)"). Agents carry `system`, `steps`, `request.body.temperature` /
`top_p`, a joined `provider/model#variant` string and an ordered `permissions`
rule list; commands carry `template` and `subagent`; MCP servers carry
`disabled`, `codemode` and `timeout: { startup, catalog, execution }`.

#### Why the MCP switch writes `disabled` and not only disconnects

The on/off switch in the MCP dropdown and the Work status panel goes through
`useMcpStore.setEnabled`. OpenCode keeps a runtime disconnect only while the
location lives: after an idle hour or a restart it starts the location again
and connects every server its config enables, so a switched-off server came
back. `setEnabled` writes `disabled` into the file that defines the server, a
global file for a global server, so off in one project is off everywhere that
definition applies; OpenCode watches the file and stops or starts the server
itself. A server no config file defines (one an integration adds) can only be
disconnected, and switching on a server its config already enables is a
reconnect. Settings keeps its separate connect and disconnect buttons, which
are runtime-only.

The MCP page's "Keep MCP switches in the chat temporary" checkbox
(`mcpSwitchRuntimeOnly`, a profile preference, off by default) turns
`setEnabled` into a plain connect or disconnect that never reads or writes a
config file, the way OpenCode's own switch works. People who keep servers
`disabled` in the config and turn one on for a single task want the file left
alone; the cost they accept is the one above, so a switched-off server comes
back when OpenCode starts the location again.

The choice lives in `useMcpSwitchModeStore`, keyed by OpenChamber instance, and
not in `useUIStore`: one remembered value would carry over to the next instance
and change how its switches work. An instance that never saved it reads off.
The map is persisted so that a click before the settings read, or after a failed
one, still leaves the config files alone.

#### Why saved MCP OAuth recovery checks live status first

The status shown in Settings may predate a runtime disconnect. The retry
reads the selected directory and confirms the same integration still needs
authentication or has failed before it connects. If already connected, the
read refreshes only the selected badge. An earlier full read can refresh
other badges but cannot overwrite that confirmation. A newer read that
already reported the server connected, disabled or removed wins over a
delayed failure from the retry, so that failure sends no connect. A retired
directory or runtime, or an aborted selection, cannot complete that read
into a connection. A connection already sent to OpenCode cannot refresh or
publish diagnostics to a retired scope.

Two rules follow from the routes:

- **The list is not the config.** `opencodeClient.listAgents` answers OpenCode's
  RESOLVED `AgentInfo` (built-in defaults and global config already merged), and
  the v2 `CommandInfo` carries only a name and a description. Anything that
  edits, duplicates or renames an entity reads its own stored entry instead:
  `useAgentsStore.fetchAgentEntity` / `fetchAgentPermissions`, and the
  per-command `…/config` read inside `useCommandsStore.loadCommands`.
- **A worktree draft reads its first session's folder.** A project
  opened on a folder of its repository keeps its commands in that folder, and a
  worktree draft's directory is the worktree root. While the draft's start
  folder is resolving, the composer lists and requests nothing
  (`resolveCommandDirectory` returns `pending`). Once the folder resolves, or
  falls back to the root, commands, skills and file search read that folder,
  the same folder its agents come from. Only the composer that shows the draft maps it;
  a pinned column keeps its own session's directory. The draft's directory stays
  the root, because the target picker matches it.
- **`request` and `permissions` are replaced wholesale by a PATCH.** A caller
  must send the full block it wants persisted; sending only the field it changed
  drops the rest.

Config reads also report `legacy: true` when the entity's file still uses v1
spellings, and mutations answer with the `path` they wrote. The stores surface
`legacy` and `path` on the entity so a page can show the quiet note; no file is
ever moved.

Thinking variants keep the effective value in `currentVariant` so existing send
paths capture a stable configuration. `currentVariantSelection` says where that
value came from: a string is an effort chosen in the picker or by the shortcut,
`null` is an explicit `Default`, and `undefined` is automatic initialization,
which lets the inherited default apply.

An effort belongs to the model it was set for (issue #4601). A configured
effort is inherited only by the model configured next to it:
`getDefaultVariantForModel` returns the project effort for the project model,
the settings effort for the settings model, and nothing for any other model. An
agent's effort applies only on the agent's own model. `setProvider` and
`setModel` drop `currentVariantSelection` when the model changes, explicit
`Default` included, so the composer resolves the new model's effort from this
session's saved choice for it, else its configured default, else no effort. The
picker's tooltip names an inherited effort as the model's default; only the
`Default` option itself is shown muted.

`Default` sends no effort at all: OpenCode's `ModelRef.variant` is an optional
string and rejects `null`, so `toModelRef` (`lib/opencode/model.ts`) turns the
`null` into a model reference without a `variant` at every OpenCode call that
takes one. It cannot resolve back to the inherited
default: the settings default would take effect again, and the next assistant
reply echoes that effort back as an explicit choice, so the picker jumps off
`Default` one message after the user chose it. For the same reason the
per-session selection store records an explicit `Default` (as `null`) instead of
clearing the entry — a cleared entry is indistinguishable from never having
chosen, and the settings default wins again on the next agent or session switch.

Only a place where the user chose may write `null`. Restore paths — message
history, a preserved manual override — pass their own "found nothing" through
as `undefined`, because a session whose history carries no effort is not a
session where `Default` was picked. A restore that manufactures `null` latches
the session onto `Default`: `null` outranks the agent and settings defaults by
design, so the concrete effort it displaced can never come back.

Every write of `currentVariant` writes `currentVariantSelection` with it. They
are one selection; updating only the effective value leaves the picker showing
one effort while sends carry another.

Every loader and mutation takes an explicit directory; omitting it means the
active project, which is what non-Settings callers pass. A load for another
directory writes the map and leaves the mirror alone, so browsing another
project in Settings cannot change what chat sees. Components select through
`selectAgentsForDirectory` / `selectCommandsForDirectory` /
`selectSkillsForDirectory` / `selectMcpServersForDirectory` /
`selectProvidersForDirectory`, which return stored arrays.

Command discovery compares responses only with the requested directory's cache.
A first successful response always creates that entry, even when empty or
identical to another project's commands. Cached and unchanged loads restore the
active-project mirror; asynchronous completions check the active directory at
commit time. Failed loads leave the current cache untouched. Discovery passes
its directory directly to the SDK wrapper without changing the client's shared
directory context.

Agent loads use the same baseline: a response is compared only with the requested directory's cached list, and the first successful response always stores one, also when it matches the active-project mirror. The mirror can still hold the project the user just left, and Settings reads only the directory's own list. A load writes the mirror only when its directory is the active one as it finishes.

Settings resolves its directory through `useSettingsDirectory`, backed by
`useUIStore.settingsProjectPath`. That selection is Settings-local and not
persisted: it follows the active project until the user picks another one. The
Settings project selector must never call `setActiveProject` — that relocates
the chat, the session list and the file tree.

Failure is still not empty: a failed load restores that directory's previous
list rather than clearing it.

### Model metadata

The model details use a valid runtime release timestamp as the release date,
formatted as a UTC calendar day. Localized display of a date-only release
keeps that UTC calendar day. Missing, zero, invalid, or out-of-range
timestamps do not produce a date. An exact catalog entry can supply the date
when runtime time is unknown. Its existing limit fallback remains in effect
when OpenCode reports no context window.

Month-only knowledge cutoffs (`YYYY-MM`) also use UTC when localized, so
negative timezone offsets cannot move the cutoff into the previous month.

Custom-provider entries can borrow knowledge cutoff, release date, and last
updated values from the default catalog. Model canonical provider takes
precedence over provider canonical, and lookup uses the actual modelID.
An explicit canonical miss stays unknown. With no canonical identity, a
complete modelID may match only one catalog entry; ambiguous IDs stay unknown.
Runtime pricing, limits, capabilities, identity, and name are never borrowed
through this fallback.

### Why custom-model matching stays exact

Display names, family, and stripped prefixes or suffixes do not establish
model identity. An unknown Fast alias stays unknown, while a derived Fast
entry with a known actual modelID can receive descriptive dates and keep
its own gateway price.

### Switched-off skills

`skillsByDirectory` is the installed inventory and keeps a skill a policy
switches off; Settings lists it with an "Off" mark. Everything the chat offers,
attaches or resolves (`/` and `$` pickers, the send path, `/name` routing in
`session-ui-store`, draft starters, the session context count) reads
`selectAvailableSkillsForDirectory`, which drops the skills whose deciding
`skill.use` statement is a deny (`skillSwitch.ts`). The statements come
from OpenCode's `/api/config`, read beside each skills load into
`policiesByDirectory`. A failed read keeps the last ones, so an outage never
turns a switched-off skill back on; a directory whose statements were never
read has no entry (unknown, which Settings shows as such) and its next load
reads again instead of caching the list as fresh.

`setSkillEnabled` changes nothing until the server has written the file, and
fails when the server wrote nothing although the outcome should change (the
rule sits in a file it cannot parse, or in config with no file). It then
shows the write at once and reads OpenCode's statements again until its file
watcher has applied it. A user skill's rule is in the global config, so the
write is shown in every loaded directory, which reads again on its next load.
A load or recheck started before a newer write is not committed
(`skillSwitchWrites`), so the switch never snaps back to an old read.

A skill's id is its folder, so a rename changes it: `renameSkill` carries a
switched-off skill's rule to the new id, and deleting every copy of a skill
removes its rule. Otherwise the renamed skill would come back on, and the
old rule would keep a row (`keepSwitchedOffSkills`) for a skill that is gone.

## Selector Rules

Use leaf selectors.

Good:

- `useGitStatus(directory)`
- `useGitBranches(directory)`
- `useGitBranchLabel(directory)`
- `useGitRepoStatusMap(directories, enabled?)` (disabled holds its last result)

Bad:

- `useGitStore((state) => state.directories)` in feature components
- `useGitHubPrStatusStore((state) => state.entries)` in feature components
- render-time scans over every PR entry for a single project/group badge

Why this matters:

- Zustand reruns selectors on every `set`
- rerenders are avoided only if the selected result stays referentially stable
- broad subscriptions magnify fanout even when only one directory changed

## Performance Rules

### 1. Preserve references for unaffected entities

If directory `A` changes, directory `B` should keep the same derived reference where possible.

### 2. Keep loading state per entity

Do not add new global `isLoadingWhatever` flags for keyed cache work.

### 3. Avoid hidden work

If a surface is not visible, it should not keep refreshing Git/PR state.

Examples:

- `PullRequestSection` may watch a PR while visible
- `SessionSidebar` may bootstrap missing PR data for expanded visible groups
- hidden sidebar should not watch PRs

### 4. Prefer one-shot event hints over polling

Example already in use:

- successful mutating tools emit a centralized Git refresh hint through `sessionEvents`
- visible `GitView` / `DiffView` consume the hint and refresh current-directory status

This is preferred over background polling.

### 5. Treat `diffStats` carefully

`GitStatus.diffStats` may be omitted by light status fetches.

Rules:

- do not erase richer existing `diffStats` with a lighter payload
- if a UI surface requires per-file `+/-` stats, it must ensure a full enough status payload exists

### 6. Keep diff cache bounded

Diff cache has explicit limits because large repos can otherwise blow up memory.

Do not raise limits casually.

## Refresh Model

### Git

Expected model:

- `GitView` / `DiffView` ensure current-directory Git state when visible
- the Git view gates its status-derived content and actions while a managed worktree bootstrap is pending, then keeps the gate closed until one forced fresh status read succeeds; refresh failure exposes retry without revealing the cached bootstrap snapshot
- explicit Git actions refresh status/branches/log as needed
- every status-affecting git mutation invalidates the HTTP adapter's status cache on its success path (failed mutations invalidate nothing), so the follow-up refresh is authoritative instead of the pre-mutation cache entry
- the sync event handler issues one Git refresh hint when a live file-mutating tool first reaches `completed`; this does not depend on `ToolPart` mounting, and duplicate terminal events do not replay the hint
- tool hints are coalesced per directory: the first completion opens a 250 ms window and every completion in that directory during it is answered by one pathless hint at its end, so a burst of parallel or back-to-back tool calls costs one status read. Direct hints (editor saves, reverts, explicit actions) are delivered at once. A runtime switch drops hints still waiting (`sessionEvents.cancelPendingGitRefreshes`)
- every Git refresh hint invalidates the store request generation and the HTTP status cache before visible consumers request status, so they share one post-mutation read instead of accepting a cached or pre-mutation response
- the new-session draft target re-reads its branch list and worktree topology when the window regains focus or becomes visible and when its branch picker opens, throttled to one read every two seconds; the composer is visible only in that state, so a hidden surface does no work and no timer polls
- a successful dirty save from the in-app file editor issues a path-scoped Git refresh hint; clean autosave checks remain no-ops
- refresh hints with authoritative file paths invalidate only those cached and currently rendered diffs before status refresh; pathless tools request status reconciliation without broadly remounting DiffView
- targeted diff remounts preserve the user's current file-section anchor and intra-file offset before paint instead of resetting the stacked view to the top
- no root-level background Git polling

### PR

Expected model:

- `PullRequestSection` is the only true live PR watcher
- `SessionSidebar` may do one-shot bootstrap for expanded visible project/worktree groups if PR info is missing
- sidebar bootstrap reads the authoritative repository binding for each demanded directory; missing and `needs-attention` bindings issue no status request
- sidebar status keys include the bound account, repository, revision, provider instance, and primary remote, so rebinding cannot overwrite or reuse another authority's result
- source-control status and detailed-context caches use soft count targets: watched or loading entries remain protected, and failed unique-context churn evicts older inactive entries instead of growing without bound
- no live PR work for header: the visible Git view asks once for its branch's status through `useBranchPullRequestRequest` (TTL-deduped, no watching), which feeds the header chip
- no background PR sweeps outside visible demand

## Known Intentional Fallbacks

There is still one explicit fallback path worth knowing about:

- `SessionSidebar` may call `checkIsGitRepository(...)` during initial worktree/project discovery when store state is not populated yet

This is currently acceptable as a narrow bootstrap fallback.

Do not widen it into a polling or broad refresh system.

## When Editing These Stores

Before changing store shape or selectors, ask:

1. Is this keyed by the right identity (directory, branch, session, root)?
2. Will this force unrelated consumers to rerender?
3. Should this be visible-demand-driven instead of background-driven?
4. Is there already a store cache for this data?
5. Am I duplicating fetch ownership in a component when it should live in a store action?

## Validation Checklist

After meaningful Git/PR store changes, verify manually:

1. Idle desktop app stays quiet on draft/chat screen.
2. Git view still loads status, branches, log, identity.
3. Diff view still opens the correct file and stays in sync.
4. Worktree sessions still show branch labels in header.
5. Expanded sidebar projects/worktrees can show PR state without requiring prior selection.
6. Hidden surfaces do not reintroduce live background work.

## Invariants

### Catalog and configuration ownership

- Catalog refresh is best-effort per resource. A failed read retains its last list so a later event or page visit can recover it independently of other resources.
- Policy readers refresh after catalog writes reach OpenCode. A config event covers every catalog kind because one config file can declare providers, agents, commands and injected plugins together; project registration remains the sync layer's responsibility.
- Provider refresh retains the shown catalog, including effort labels in message footers, until its replacement arrives. Credential changes schedule a second read because provider plugins can finish model discovery after the immediate read without announcing another model change.
- Refresh ownership includes SDK identity and the captured runtime so an intervening A-to-B-to-A switch cannot revive obsolete refresh work.
- Provider and agent IndexedDB writes serialize per record so simultaneous saves preserve both halves. IndexedDB unavailability leaves the live-loading path intact.
- The agents store resolves the directory store lazily because importing it at module scope forms a cycle through configuration reload. Ambient config resolution and invalidation use the same active-project-first key so a worktree's session directory cannot invalidate the wrong Settings catalog.
- Hidden agents remain editable only when their config lookup confirms `native === false`. A failed lookup leaves built-in status unknown, so internal agents cannot become editable custom entries by inference. Config sub-resource failure stays distinct from a confirmed absent config.
- Command metadata uses one bulk read when supported and per-command reads on older servers and the VS Code bridge. While Goal Mode is on, the composer suppresses OpenCode's built-in `goal` command in the slash menu and the starter picker because Goal Mode already owns it; with Goal Mode off both offer it, following the setting live. User-defined commands with that name and commands whose metadata read fails remain available.
- Global OpenChamber defaults share one settings request across nearby directory activations. A failed settings read gains no success TTL, so the next activation can retry.
- Agent permission arrays retain their evaluation order because the last matching rule wins. Agent request-body edits preserve unrelated keys that the form does not own.
- A model the directory does not list cannot disprove a remembered effort. Inherited choices remain until a known model contradicts them. An inherited `null` is an explicit Default and outranks lower-priority defaults.
- Equal selection setters still perform session-memory and model-resolution work even when they skip the persistence-producing `set` call. The unchanged check includes the directory snapshot because a missing snapshot still needs creation.
- Running OpenCode limits override models.dev limits because authentication can change a model's usable context window. For uncatalogued models, the base untiered price is quoted and reasoning stays unknown without variants or compatibility evidence. Metadata enrichment waits for idle time because it is optional startup work.
- Worktree project-default mapping can resolve from persistence before async discovery finishes. An isolated-space directory inherits no host-project defaults. Config catalogs remain scoped to the worktree's own directory.
- Startup can finish with a missing or untrusted project so other projects remain reachable. An unchanged rejected config is not retried. Health probes that the server already held do not add the old polling delay again.
- Voice credentials stay on the server. Legacy browser keys migrate before key-status reads, which coalesce per runtime because every read-aloud button asks. A runtime without the route exposes unset status. An unchosen local dictation model remains server-resolved.

### Skills, MCP and plugins

- Settings retains switched-off skills absent from OpenCode's inventory, including built-ins absent from disk scans, so the user can turn them back on. An exact-denied id retains a known row or a noneditable id-only row until its rule disappears.
- A skill switch cannot lift a wildcard deny or remove a deny without an editable file. Its recheck ultimately uses OpenCode's statements even if another rule overrides the accepted switch write. Skill policy ids derive from the containing folder or loose filename and can differ from display names.
- Skill discovery uses server-reported environment flags because the browser cannot read them and the upstream list omits project skills the agent can use. The one flag OpenCode still reads, `OPENCODE_DISABLE_CLAUDE_CODE` or `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS`, excludes `.claude`; `.agents` is always loaded, since OpenCode 2 dropped `OPENCODE_DISABLE_EXTERNAL_SKILLS`. Name collisions prefer `.agents`, including symlinked copies. Unknown flags preserve the list, and Windows paths normalize before root matching.
- A disk-only skill response is incomplete. It preserves previously known built-ins and config-discovered skills, while absence of a managed-root skill is authoritative.
- The server's skill-catalog list is authoritative even when empty because machine policy can hide every built-in catalog. Freshness alone governs empty-list reuse.
- MCP forms rebuild config objects, so an emptied field removes its key. Entries require `type`; startup timeout applies only to spawned local servers. Code Mode Default and legacy negotiation remove their keys so OpenCode's per-server defaults apply.
- MCP runtime-only classification waits for the directory's first config read so configured servers do not flash as runtime-only. Status refresh touches only previously demanded directories, because reading an unused directory starts its service graph.
- Forgetting stopped MCP status retires pending reads too. Otherwise a late response makes the shutdown announcement refresh that directory and start it again. Runtime switches retire status reads because identical paths can name different hosts.
- Config-read failure prevents guessing whether an MCP server has a file to keep it off. Switching off also disconnects a server started manually against disabled config. Connection tests restore off only when the user had turned the server off; disconnecting a previously failed, unauthorized, pending or unread server would disable the server the test just started.
- Plugin runtime-read failure means unknown status for every plugin. A successful update check supersedes older inventory reads; a failed check preserves them and the inventory already shown. An update row stays running through its post-update read so a stale update flag cannot offer another run.
- A local path plugin's registry result is keyed by its config-resolved path, not its spec, so two declarations of one relative spec keep separate results.

### Session authority and unsent content

- A stalled or cycling session page is incomplete and must reject. Returning partial coverage as complete permits destructive reconciliation and recovery-cache overwrite.
- Session signatures include fields patched without advancing `time.updated`. Turn-end unread markers, views and selection changes publish immediately; spend-only and updated-only turn changes wait for turn end because the sidebar does not display per-step spend. Deferred changes still advance mutation protection without publishing a list.
- Isolated-space marks apply before a global snapshot publishes because snapshot consumers resolve ownership immediately. Persisted seeds cannot establish an unchanged-record head boundary. Recent-only reads merge without completeness authority.
- Legacy synthetic queue instruction parts deliver exactly as captured even though new messages no longer create them. A queued goal's explicit objective overrides its delivered text; otherwise that text supplies the objective. Legacy `immediate` delivery normalizes to `steer` because upstream offers only `steer` and `queue`.
- Legacy and VS Code permission on/off payloads map enabled to `auto`. Without a classification provider safety behaves as ask. Inherited modes follow the nearest explicit lineage setting. A space also receives the composer's shown new-session default explicitly for compatibility with older space servers; `undefined` sends no override.
- Enterprise policy is runtime-authoritative and enforced outside UI visibility. Only a 404 permits the older routing-only policy fallback; other failures retain known policy and report failure. Its responses cannot cross runtime generations.
- Agent-memory writes serialize, and only the newest load publishes, so an older disabled answer cannot latch a newly enabled feature off. Failed loads preserve entries; a confirmed disabled feature clears entries while retaining the refresh path. Project deletes and undo operations stay pinned to their requested project, and another project's entries never appear under the current heading.
- A `/btw` panel's identity comes from parent-session metadata; its store owns only transient presentation. Saved model validation waits for a usable live catalog and otherwise keeps the saved choice. A live missing model falls back before forking so the fork cannot start with an unusable model slug.
- External inline-comment owners can supply ids for correlation. Collisions are rejected so edits cannot retarget an unrelated draft. Browser screenshot bytes stay in memory while the draft carries the attachment name. A short note replacing a desktop-file reference may stay in input history; the file content does not.
- Project-context write coordination stays outside rendered state to avoid rerendering consumers on every write transition. Individual todo changes send only that change so concurrent agent additions survive; whole-list writes carry their source-store identity and reject after a store switch. Pin writes send only the pin so concurrent body edits survive. Creation adopts the server's complete result because the caller can act before the panel loads.
- Project labels preserve literal folder spelling, including dot-directories. A settings reconciliation preserves this window's valid active-project choice because another window's active pointer carries no navigation intent here. VS Code workspace folders override a persisted registry and receive additions through the extension host.
- Project removal stops idle isolated spaces while preserving those with working agents. Space teardown loads lazily to keep it out of the store's module graph.
- Server drafts serialize writes per draft and retain failed-save local text as newer than the server. Final removal prevents pending saves from resurrecting sent or discarded drafts. Loads started before writes cannot overwrite them; failed deletion restores a still-server-owned draft. Stored attachments travel by id and load bytes when another device opens the draft.
- Folder snapshot reads bypass the browser request cache so a hanging write cannot block them. Batches preserve changes queued after dispatch, and a failing write retains its own backoff. Malformed pending entries drop individually; malformed tombstones remove nothing.
- Session pins derive from server-shared metadata with optimistic clicks and unmigrated local pins overlaid. Unknown session ids stay in tab sets until absence is authoritative because a partial list cannot destroy the user's working set. Closing a tab never deletes its session.
- Pin intent can precede creation of its tab and remains transient. Moving a tab or sending pins a preview. Multi-run members reuse their shared tab slot without changing its preview state. Apart from that slot, opening, pinning, dragging or moving a tab never closes another pinned tab.
- Multi-run lanes receive standing project context like ordinary sends. A lane's goal starts before its prompt; goal failure leaves it unstarted, and prompt failure stops that goal because a goal without a turn never settles and blocks auto-fusion. A failed unpopulated checkout is removed with its branch.
- A folded work has no selectable child rows, so range selection cannot include its hidden sessions. A selected session shown in another scope toggles the same session off.
- The composer's snippets belong to the server that owns the open chat, the one Settings opens on. The composer reads the session's directory first. Highlighting, the `#` picker, sending and Quick Create use one directory per composer, so a `/btw` question or a pinned chat never borrows the main chat's list; a comment uses the directory of the composer that will send it. A runtime switch, or a chat on another machine, drops the list and retires the reads still running, so a server that does not answer shows no snippets instead of someone else's. Reconnecting to the same server keeps an open Quick Create draft.
- Snippet registry authority expires with its directory's load cache because files can change outside this client. Only a complete fresh list can rule out expansion locally. Post-mutation reads bypass pre-mutation requests, and retired callers receive the replacement list. An expansion or preview overtaken by a write is asked again, so a replaced body is never sent. Rename and move update list and editor selection together.

### Git and linked-item caches

- Branch-base overrides include runtime, directory and branch because Git cannot always establish a parent and a choice for one checkout must not shadow another branch's detection. Remembered comparison choices are bounded on explicit selection, never while acquiring a view.
- PR status concurrency preserves sockets for interactive requests and participates in the aggregate network budget. Separate caps can otherwise occupy every socket. Failed live-summary attempts still advance cadence so outages do not cause a tight retry loop.
- Passive PR readers use the freshest entry across remote keys for the same binding; newly selected remote keys seed from known status to avoid a checking flash. Registered contexts, including an empty registration, decide authority. Without registration only one unambiguous repository binding is trusted because freshness cannot distinguish bindings.
- Older server PR snapshots cannot regress fresher local status, and live updates keep both change-request and CI aliases consistent. Bootstrap retries apply only before any PR is known; a cached historical or open PR uses normal discovery signals.
- Canonical linked-PR URLs use the instance's origin and a case-folded path through the request number, dropping query, fragment and trailing view routes. Equivalent links must produce stable selector objects, however many linked pull requests are on screen; a new object on every read loops React subscriptions.
- Git System identity remains selectable without a configured author because it means no override and cloning still works. Source-control credential metadata supports account management; connected-account checks require credentials the descriptor can actually use for transport. Refresh includes instances referenced only by identities so removal of an instance's last account cannot leave a false connected state.
- Forced auth refresh follows a credential mutation and cannot join an ordinary older read. Forced readers share a replacement; older completions cannot overwrite newer writes, and unchanged identity lists retain their reference. In-flight ownership is registered before notifications so reentrant readers join it.
- An unsupported nested-discovery answer replaces only unknown or failed state, preserving successful discovery. A first commit invalidates repository-resolution assumptions even if ordinary status fields stay equal. A newer local branch read still incorporates never-fetched remote branches obtained by an explicit remote read.
- Diff bytes are measured once at insertion so eviction cannot repeatedly encode the cache. Prefetch skips large files and runtimes without per-file reads, and isolates individual failures. Optimistic whole-file stage/unstage moves known line stats with the row until authoritative reconciliation.
- Disabled Git selectors hold their last result and stop following updates so surfaces retain branch lines during exit animations without rerendering after closure. Discussion-to-issue projections and linked pull request summaries retain object identity per held state because fresh objects on every selector read loop subscriptions.

### Device state, panels and storage

- Deep-link trust is device-local security state and never roams through server settings.
- Favicons cache per origin so same-site navigation and additional tabs avoid placeholder flicker. Data URLs stay in memory because persisting them costs more storage than the saved request warrants; insertion-order eviction is sufficient for a cheap refetch. Requests use the reporting view's session so isolated-space icons traverse that space's proxy. Failure retains the placeholder silently. Browser history includes runtime and directory because equal paths on different hosts expose different servers.
- Context-panel tab budgets apply per surface because each surface has its own strip. The tab being opened or viewed survives even if protection leaves 1 extra tab. Each zone closes and selects independently; closing its last tab does not jump to an unrelated surface.
- File preview replacement removes the old editor entry too, and closing files keeps panel tabs and editor state aligned. Closing the last real file retains the empty editor/tree placeholder; closing that placeholder closes the surface. Closing files never changes tree visibility, because a tree the user hid stays hidden until they show it; only opening the empty file surface from the rail reveals a hidden tree. A move rebuilds path-derived ids and replaces stale destination tabs. The tree and editor can each hide, but at least 1 remains, and selecting a file shows its editor.
- Terminals, pinned chats, tracker items and PR comparisons can target other directories without changing app navigation. Cross-project Changes and walkthrough targets persist as the panel's own directory because their requested PR selection is memory-only. The rail returns to the panel's project when opening those surfaces.
- Agent browser tabs always allocate in the background, even when another tab has the same URL, preserving the user's panel visibility and selection. User-requested new tabs also preserve existing tabs; labels follow navigation. Tracker item tabs retain the branch tab beside them, including after the last item closes.
- Context-panel persistence drops modes the runtime cannot render, including browser tabs in VS Code. A saved-plan tab requires its owner; an unowned legacy saved-plan descriptor cannot revive as an openable plan. Zone sizes migrate from the last-used directory, and preview-to-browser migration rebuilds mode-derived ids and resolves URL collisions.
- Docked and expanded zone sizes are independent and shared across directories and surfaces. `expandedContextZone` belongs to the live window. The legacy `expanded` fields in saved views have no effect. Visibility and tab selection stay per directory. Closing or switching away from a zone suspends expansion until that edge is visible again. Persistence applies only a sanity bound; actual maximum size depends on available space and minimum chat width. An automatic sidebar fold is undone on collapse or restart. A Work Status overlay closes when inline layout fits again to avoid duplicate content.
- Layout eligibility and actual Work Status visibility are transient frame state. Server-owned availability flags are nonpersistent because another runtime may lack those services. Link-driven Settings requests are consumed once.
- Hidden-section sets preserve visibility of newly introduced sections. The last visible mobile drawer tab cannot be removed because the drawer still needs content. Full-page surfaces remain mutually exclusive, and disabling a feature closes any corresponding open surface.
- Archived buckets begin hidden until preferences hydrate so archived sessions cannot flash at startup. VS Code keeps its compact inline archive behavior while other runtimes use the Archive page. Shared sections and pin lists reset to built-ins on runtime changes; the boot-time ownership check waits for runtime selection so a restored host keeps its own saved sections.
- UI migrations distinguish old defaults from explicit choices where the stored format allows it. Synced choices restore after local default migration. Shortcut overrides reset when their previous prefix system collides with the current one. Removed main-area fields cannot rehydrate a blank desktop page.
- Interface scaling changes the root rem unit so utilities, icons, spacing and semantic type scale together. Memory-review timestamps never move backwards because a stale unmount must not restore cleared new-content badges. The Settings dialog's open state remains transient.
- Source-board project and nested-repository choices are independent of app navigation and Git-view selection. Project/team ids stay scoped to their runtime; screen widths remain device-wide. External tracker, board and PR handoffs are consumed once, including across retained-panel remounts.
- Terminal snapshot chunks replay at their captured PTY width before fitting the viewport; otherwise wrapping fragments survive. Composite directory/tab keys use NUL because neither component can contain it. Default labels increase from the highest remaining numbered label so closes and reloads cannot produce duplicates; custom labels are untouched. An older finished action listing cannot cancel a newly allocated run whose server session is not yet visible.
- Native-mobile server update checks describe the connected server separately from the app build and do not report a second web-client usage event. Failure stays distinct from up-to-date. Background checks use the shared network budget; desktop installer errors, unavailable-update reasons and richer sidecar release notes survive lesser responses. Restart stays locked while the app shuts down and a failed install remains retryable.
- Walkthrough keys separate revisions and repositories, including repositories behind one binding, so a refusal for an unbound repository cannot poison another repository's cache. Its default small-model choice stays on the composer's provider, falling back to the composer's model when that provider offers no small model.
- Web-search reads retain same-scope state on failure and only the newest load commits. Writes outrank earlier reads, rollback applies only without a newer choice, and catalog refresh runs only after a consumer has demanded data. Unknown integration access is not no-key; an unreadable project override stays unknown without disabling the page.
- Bulk safe-storage key enumeration uses the adapter's one-pass listing because repeated `key(index)` rebuilds the full visible list. Debug fetch tracking stays opt-in, lives on `window` across HMR and exposes polled snapshots rather than streaming store subscriptions; repeated enable tears down prior tracking before wrapping fetch again.
- Extracted document attachments share a group id, and removing 1 entry removes the whole group. The message limit controls fetch, active ceiling and Load More together; background trimming derives from that limit.
- Context-fill accounting prefers the server's final-round-trip `tokens.total` because turn breakdowns accumulate repeated prompt reads across tool calls. Older servers fall back to the breakdown sum. Completed compaction makes context size unknown until a later measured response, since its own request describes pre-compaction input and omits retained context from its output; running or failed compaction preserves the prior measurement.
- Prefix-cache hit rate uses noncached input plus cache reads and writes as its denominator because upstream `input` excludes cached tokens. No positive inclusive input means no meaningful percentage, so consumers hide that reading.
