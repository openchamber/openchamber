# Settings

## Purpose

`packages/ui/src/lib/settings` owns what an OpenChamber setting *is*: its key, its scope, how a value is parsed at the boundary, and where the UI keeps its live copy. The storage and sync mechanics (debounced writes, mirrors, bootstrap adoption) live in `lib/persistence.ts` and consume this module; the Settings pages consume the stores.

## Modules

- `registry.ts` — the settings registry. One `SETTINGS_REGISTRY` table plus two key lists (`LOCAL_DEVICE_KEYS`, `DESKTOP_SHELL_KEYS`) and the derived helpers other modules use: `DesktopSettings` (the document type), `parseSettingsDocument`, `applySettingsToStores`, `AUTO_SAVE_KEYS` / `readAutoSaveSnapshot`, `MIRRORED_KEYS`, `buildSettingsRegistrySnapshot`.
- `parsers.ts` — value-level boundary parsers (zod schemas wrapped as `SettingsParser<T>`). `undefined` means "reject", never "default".
- `registry-snapshot.ts` — renders the plain-JSON snapshot for the two consumers that cannot import the UI's TypeScript: the OpenChamber server (`packages/web/server/lib/settings/settings-registry.json`) and the VS Code extension host (`packages/vscode/src/settings-registry.json`). Regenerate with `bun run settings-registry:generate`; `registry.test.ts` fails when a checked-in copy is stale.
- `metadata.ts`, `search.ts` — Settings page metadata and the search index (unchanged by the registry; see [Settings controls and layout](../../../../../.agents/skills/openchamber-ui-guidance/references/settings-ui-patterns.md)). Entries for what the connected server serves are generated, not listed: each source-control provider adds `integrations.source-control.<id>` (titled by its literal label) and `.connect`, each tracker with words of its own adds `integrations.<id>` and, by capability, `.add-workspace` and `.mapping`. `SettingsView` passes both registries' descriptors to `buildSettingsSearchResults`, so a provider the server adds is searchable with no entry here. A title is a key with optional params, or a literal for a product name. `pageTitle.ts` maps each page slug to its translated title; the metadata's English title serves code and search keywords, and every user-facing title comes from that map, so Settings and the command palette name a page alike. Search availability mirrors the control's render guard, since an entry for a control the device hides would take the user to an empty spot; shortcut entries are generated for every in-app action, the system-wide (`desktop` category) ones live on General and are excluded here, and the `providers.classification` entry and those under it open the Classification providers sub-page that `SettingsView` selects.
- `search-voice.ts` holds the Voice page's search entries.
- `vscodeNavigation.ts` defines and parses navigation intent crossing the extension-host bridge. It carries a page, optional item and Settings directory, plus provider-connect and new-snippet entry intent. It carries no saved settings, credentials or conversation content. `apps/vscodeSettingsNavigation.ts` connects chat-side Settings requests to the native tab and applies delivered intent there; settings persistence keeps its existing owner.
- `newSettings.ts` owns the "new" badge and its best-effort browser-storage baseline (`openchamber.settings.newBadgeSeen.v1`). It compares static search anchors with that baseline once per load, then filters pending anchors by current device availability. `getNewSettingPages` returns pending pages and `acknowledgeNewSettingPage` acknowledges available anchors on one page. `isNewSetting` retains the load-time answer for row badges, which the shared Settings rows read for their `settingsItem` through `SettingsNewBadge`. That badge shows only under the anchors `SettingsView` provides as available on this device, so an opener never announces a control the device hides and nothing outside Settings carries one. Anchors on the Account page get a badge only while the account status says accounts are available and the account service is the production one (`status.production`); against any other service, or with accounts not available, the page shows no badge.

## Invariants

- **A key that is not in the registry does not persist.** `parseSettingsDocument` drops unknown keys on the way in; `updateDesktopSettings` sends only registry keys that are not `computed`; the server and the VS Code bridge drop anything the snapshot does not list.
- **Every key has exactly one scope.** `instance` (a fact about the machine the server runs on, never synced), `profile` (the person's preference, shared by every client of the instance), `device` (state of this install/surface). `LOCAL_DEVICE_KEYS` are device fields that only ever lived in `useUIStore`'s persisted slice; `DESKTOP_SHELL_KEYS` are instance facts the Electron main process writes straight into `settings.json` and no client reads.
- **Per-surface profile fields** (`perSurface: true`) are a fixed, owner-decided set: the theme ids and mode, the chat-layout switches that depend on screen size, the typography sizes, and the sessions sidebar view mode (`sidebarViewMode`: every kind defaults to the timeline, VS Code always renders the grouped projects view, and a choice made on one kind must not flip another), the List view's session layout (`sidebarListSessionGrouping`: by project or by time) and its section and row toggles (`sidebarShowChatsSection`, `sidebarShowWorkSection`, `sidebarShowPinnedSection`, `sidebarDetailedZoneRows`), and which of the user's own sidebar sections the surface hides (`sidebarHiddenSections`; the sections themselves, `sidebarSections`, are one arrangement for every surface). A change made on one surface kind is stored for that kind only: every settings request carries the client's kind as the `surface` query parameter, never a header, so the request needs no CORS preflight from the cross-origin desktop and phone shells and works against older instances (`surface.ts`: `vscode`, `desktop`, `mobile` for the phone app and the hosted mobile shell alike, else `web`), the store writes the value under `fields[key].surfaces[<kind>]` and leaves the base untouched, and a read resolves that kind's value first, the base value otherwise, or nothing (the client keeps what it holds). Writes without a surface (migrations, the one-time seed) set the base. The Settings UI is unchanged; the difference is only where the value lands.
- **Omitted fields keep their values unless the server owns the default.** An omitted `instance` field bound to `useUIStore` takes its initial value (`useUIStore.getInitialState()`). An omitted `profile` field normally keeps its value. The Goal progress-check mode and seconds, `mcpSwitchRuntimeOnly` and `fileEditorLineBlame` opt into `defaultOnRead`: a successful read from the active runtime supplies Default, 60 seconds, off and off for omitted fields. Partial save replies, failed reads and stale reads do not apply those defaults. The speech-to-text instance fields live in the config store, which reloads them from the local mirror that `persistToLocalStorage` clears for an omitted key.
- Project request paths use `lib/pathNormalization.ts` at the parser boundary, matching project stores and the SDK adapter. Parsing and serializing a Windows drive root preserves `C:/`; comparison or ID formatting must not turn it into a drive-relative request path.
- Project parsing preserves `labelSource` (`auto` or `manual`) only beside a non-empty label. Unknown sources are dropped without rejecting the project. Save echoes and subsequent reads must retain manual provenance so the store's legacy auto-label migration cannot change a user's rename.
- Explicitly opening a project uses the `projectMembershipRevision` from a fresh settings read, after any pending close for the same project. To close a project, the store sends the `membershipVersion` from the record it is closing. Ordinary project edits carry neither intent. The settings debounce preserves `projectAdditions` and `projectRemovals` alongside the final project list, and read overlays and local settings mirrors never carry request-only fields.
- **Writes carry intent.** Fields with `ui.autoSave` are watched by `lib/appearanceAutoSave.ts`; changes made while `isApplyingServerSettings()` is true (a sync copying server values in) are a new baseline, not a write. The model-preference fields are watched by `lib/modelPrefsAutoSave.ts`, which delegates to the shared settings debounce, and are therefore `autoSave: false` here. Fields whose store setters already write through `updateDesktopSettings` (the config store), write several keys at once (`draftStarters` with its markers), or are owned by a dedicated auto-save are `autoSave: false` too.
- **Sibling-dependent applies are explicit.** A `ui.write` receives the parsed snapshot as `SettingsSiblingView`, which names the only siblings a write may consult (`draftStarters*Added`, `workStatusHiddenSectionsExplicit`, `workStatusSectionOrderExplicit`). Extend the view when a new field needs one.
- **Device fields never cross the wire.** `updateDesktopSettings` drops `device` keys before the debounce, the server and the VS Code bridge drop them again, and the mirror never held them. Their home is the local store (`useUIStore` persisted slice, `mobileKeyboardMode` browser storage, `desktopSplashColors` in the desktop shell's own store via the window-theme IPC). A server document that still carries device keys from before the split is applied exactly once per runtime as a seed (`openchamber.deviceSeeded.v1:<runtimeKey>` in browser storage) and ignored afterwards.
- **Two files on the instance.** `settings.json` keeps instance facts and legacy keys; `preferences.json` beside it holds every `profile` key as `{ value, updatedAt }` (`version: 1`). The server (`packages/web/server/lib/settings/settings-files.js`) and the VS Code bridge (`packages/vscode/src/settings-files.ts`) seed `preferences.json` once from an existing `settings.json`, keep a copy of the profile's base values in `settings.json` on every write (a build from before the split reads only that file, so a rollback keeps the user's preferences; current builds ignore the copy because `preferences.json` wins), and never touch a `preferences.json` they cannot parse; clients see one merged document and never address the files. Server modules that read a profile key off the disk (small model, session goal/assist, walkthrough) use `readMergedSettingsSync`.
- **Markers, not code, carry the special cases.** `adopt: 'bootstrap-only'` (workspace pointers), `derived` (computed by the writer from other fields), `secret` (accepted on write, never returned), `computed` (server-emitted, never persisted), `surfaces` (which surface kinds have the field).
- **Parsers are plain functions over `unknown`.** Each receives the untrusted document and returns a value or `undefined`; `undefined` rejects, never defaults. Malformed entries inside a collection (a project, provider logo, shortcut, model reference, tunnel preset, skill catalog) are dropped individually, so one bad entry does not reject the rest. Hidden-section ids no longer known are dropped because they would hide nothing and accumulate forever.
- **Empty and whitespace stay meaningful.** `parseTrimmedString` keeps `''` because some keys use it as unset; `parseTextUpTo` keeps whitespace because it is content; `parseStringList` keeps duplicates and order because they are the user's, while `parseStringSet` deduplicates. `agentMemoryDreamingModel` and `agentMemoryDreamingVariant` accept `''`, which means the default model or variant.
- **Server-backed controls are absent in VS Code.** Default permission mode, message search, session recap and next-message suggestion, session goal checker, session review offer, fallback model and Jev routing need the OpenChamber server, so their controls and search entries are hidden there. The Chats defaults are hidden there too. VS Code opens a chat only in a window with no folder, and that chat still starts on the Chats defaults from the shared settings file, as it does on the New sessions defaults. The message search index exists only while `messageSearchEnabled` is on. Per-session permission modes accept the booleans from before the modes; the server converts them on its first read.
- **Some instance facts are owned elsewhere.** `serverUpdateChannel` is the npm-installed server's own channel (Settings → About in its browser page); the desktop app uses `desktopUpdateChannel`. `pwaAppName` and `pwaOrientation` are instance facts because the server serves the PWA manifest from them, even though only the installed web app shows them. `browserProvider` names `builtin` or an installed extension id, and the server falls back to `builtin` when that extension cannot serve. `customProviderLogos` is written by the server's provider-logo routes together with the image file; the client only reads it.
- **Isolated spaces are not store-backed.** `isolatedSpacesIdleStop` and `isolatedSpacesSshHost` are read and written through the spaces route (the page's `PUT /machine` for the host), which also updates running spaces; writing them directly bypasses that. The host is `[user@]host[:port]`, or empty for none. The feature switch is read by the server at start, so a change takes effect at the next start. The page and its search entries are never available in VS Code, and before the feature's first release the page appears only with the feature key on.
- **Secret fields are write-only.** `desktopUiPassword`, `managedRemoteTunnelToken` and `managedRemoteTunnelPresetTokens` are accepted on write and never returned. `hasDesktopUiPassword` and the tunnel status endpoint tell the page what is set, and an empty string clears the desktop password.
- **Apply order carries meaning.** `applySettingsToStores` walks the registry in order: `sessionRetentionOnlyArchived` comes before `sessionRetentionAction`, so leaving archived-only mode can restore the incoming archive choice. `workStatusSectionOrderExplicit` is applied on its own too because the order write is skipped when the parsed order equals the local one; a list and its explicit marker are written in one store update so subscribers never see the list without its marker.
- **Some fields stay one value for every surface.** `sidebarSessionBatchSize` is one number for every surface; the phone has no control for it and follows the desktop.
- **Local device keys and shell keys are accounted for, not parsed.** `LOCAL_DEVICE_KEYS` name store keys that never cross the wire and therefore carry no parser; `globalDraftStarters` is the store's name for `draftStarters` and is deliberately absent. `DESKTOP_SHELL_KEYS` are written by the Electron main process straight into `settings.json` and never accepted from a client; `desktopSplashColors` arrives over the window-theme IPC and replaces the flat `splash*` keys older builds wrote.

`desktopKeepAwakeMode` belongs to the desktop shell. Electron reads the older `desktopKeepAwakeEnabled` flag when the mode is absent. The local desktop settings picker writes both values together through IPC.

## Adding a setting

`notifyOnPullRequests` is a profile preference, default on in `useUIStore` and the server defaults. The Notifications page exposes it on clients of an OpenChamber server; VS Code does not run that server follower. The server checks the preference at delivery time, including when no UI is connected.

`notifyOnSubagentErrors` is an independent profile preference, default off in `useUIStore` and the server defaults, separate from `notifyOnSubtasks` and under the global `notifyOnError` switch. The Notifications page shows it as an indented sub-toggle under Agent errors; while Agent errors is off the row stays disabled and keeps its remembered value. On clients of an OpenChamber server both rows stay editable while Enable notifications is off, because that switch covers only pop-ups and pushes follow the event switches; VS Code has only pop-ups and hides them, so the search result highlights Notification delivery there. Unless the preference is on, the server and VS Code webview suppress only confirmed child session errors before cooldown and dispatch; root sessions and unconfirmed parents still notify.

`notifyOnWorkDone` and `notifyOnWaitingOnYou` are server-only profile preferences, off by default. Both have empty, language-aware template defaults so a profile written before the events existed can still open the template editor. If notifications are off, their Settings search results highlight Notification delivery so the user can enable them there.

1. Add one entry to `SETTINGS_REGISTRY` with `scope`, a parser from `parsers.ts`, and a `ui` binding when a store holds the live value. Use an existing setter so its side effects run.
2. Run `bun run settings-registry:generate` and commit both JSON snapshots.
3. If the server must validate the value beyond the registry gate, add its branch to `sanitizeSettingsUpdate` in `packages/web/server/lib/settings/settings-helpers.ts`; the drift test in `settings-helpers.test.js` needs a valid sample value for the new key.
4. Add the Settings control and search entry per [Settings controls and layout](../../../../../.agents/skills/openchamber-ui-guidance/references/settings-ui-patterns.md).
5. The "new" badges follow from the anchor. The shared rows (`SettingsSection`, `SettingsControlGroup`, `SettingsStackedField`, `SettingsFieldRow`, `SettingsCheckboxRow`) render `SettingsNewBadge` for their own `settingsItem`; a control built without them puts `<SettingsNewBadge items={['<anchorId>']} />` next to its label, or the page badge points at a row that says nothing. A new control the page hides until something is opened carries its badge on that opener: the Chat and project tabs badge the anchors their tab maps hold, the notification switch badges the event rows, a tool's switch badges the options it reveals (`reveals`). Page badges count only available controls. Opening a visible page acknowledges its available anchors; hidden anchors remain pending. Row badges stay for the rest of the load. On mobile the title badge appears only on the navigation stage and counts visible pages. A fresh install seeds every build anchor and starts without badges.

`DesktopSettings`, `SettingsPayload`, the client sanitizer, the mirror, the apply step and the auto-save all follow from step 1; no second list has to stay in step for persistence.

`sttPrompt` is the profile preference for the transcription prompt. Its live copy is `useTranscriptionPromptStore`, a store of its own so `useConfigStore` does not grow; the Settings field writes it through `updateDesktopSettings`. It is kept as typed: a save echo is applied back to the field, and a trimmed one would remove the line break being typed. Dictation trims it before sending, and an older document without the key leaves it empty. The store remembers which host the prompt belongs to and reads empty on any other host: sync skips keys a snapshot omits, so without that a host that never saved a prompt would send the previous host's vocabulary.

`sessionCostAlertsEnabled`, `sessionCostWarnThreshold` and `sessionCostCriticalThreshold` are profile preferences: off by default with $5 and $20, amounts in US dollars as OpenCode reports them. Yellow stays below red everywhere a pair is read: the Settings field shows an error and keeps saving nothing until the pair is ordered, the parser takes an amount only while the document's pair (defaults filling a missing side) is ordered, and the server drops an out-of-order pair in an update and keeps the stored pair when a write of one amount would put it out of order. Amounts that are not positive and finite are dropped too, so a bad value keeps the previous one. Their live copy is `useSessionCostSettingsStore`, which, like the transcription prompt, remembers the host it was read from and reads the defaults on any other host, so a host that never saved them stays off instead of alerting with the previous host's amounts; the Settings section writes them through `updateDesktopSettings`, so they are never auto-saved to whatever host is current.

`referencePreviewNewestFirst` and `referencePreviewCollapseDescription` are the item preview's display switches, profile preferences off by default. Their registry entries live in `referencePreviewDisplayFields.ts`. Their live copy is `useReferencePreviewDisplayStore`, which remembers the host the same way and drops its values when another host becomes current, so a host whose read carries neither key, a fresh one or one returned to after its profile was reset, shows both off; the preview's display menu writes them through `updateDesktopSettings`.

`mcpSwitchRuntimeOnly` is a profile preference, off by default, whose live copy is `useMcpSwitchModeStore`, a persisted value per instance. It opts into `defaultOnRead`, so a successful read without the key turns it off and a failed read keeps the instance's last value. The MCP page's checkbox writes it through `updateDesktopSettings`.

`quickMessages` is a shared profile preference edited on its own page, Settings → Quick messages. It holds up to 50 `{ id, name, text, projectId? }` entries in display order; an entry without `projectId` applies to every project. It starts empty, and an empty list hides the line below the composer. Broken or repeated entries are dropped, and an update whose entries are all broken is ignored so that it cannot wipe the saved list.

`selectionQuickReplies` is a shared profile preference edited in Chat → Composer → Sending. It starts with one thumbs-up reply, `Sounds good`, and holds up to five `{ icon, prompt }` entries. Each button attaches the selected text and its trimmed prompt as a `chat-quote` draft. An explicit empty list hides all quick replies. The sanitizer keeps only known icons and caps the prompt length.

The chat has one activity view, so no setting chooses a mode. `activityRenderMode` and `chatRenderMode` are legacy keys with no store binding: nothing shows or writes them, and they are parsed only so `keepEarlierReplies` can be derived. `keepEarlierReplies` is on by default. A document sets it through its own `keepEarlierReplies`, or by still saying `activityRenderMode: 'text'`, the removed Show notes mode, unless `chatRenderMode` is `sorted`. The default was off until store version 33: a slice saved before it gets the setting turned on once, because a stored `false` there was the old default far more often than a choice, and a document's own `false` still wins. The stale mode leaves a slice saved before version 31. `updateDesktopSettings` never drops `keepEarlierReplies` as unchanged: the value the server returned may be the derived one, and writing it makes the choice the document's own.

## Decisions

### Why an unmarked Flat list is ignored

`gitChangesViewMode: 'flat'` without `gitChangesViewModeExplicit` is the old
default, so the parser drops it and the store keeps its own value. Servers
from before the marker return it for every user and discard the marker on a
save. Reading it as Tree view instead would undo a Flat list pick on every
sync with such a server. An unmarked `tree` was always a choice and reads as one.

### Why the old approval prompt stays readable

`selectionApprovalText` supplies the single thumbs-up reply for profiles and
local UI snapshots saved before the list existed. An explicit list takes
precedence, including an empty one, so removing all replies does not restore
the legacy prompt. New edits save only `selectionQuickReplies`.

### Why an omitted instance field shows the default and not the remembered value

`useUIStore` keeps the tool switches and other instance fields in its persisted slice, which belongs to the browser origin and outlives any one server. A save that never reached the server, or a desktop window switched to another host, left the slice holding a value the server never stored; the server read the missing key as off, while Settings kept showing on and no later read corrected it (issue 8014, Memory). The server is the authority for instance facts, so its omission now shows the default. Profile fields keep the store's value; this rule covers instance facts only.

### Why `activityRenderMode` stays registered and is not deleted with the modes

Documents saved in the removed Show notes mode still say `text`, and those users chose to see every reply. Dropping the key from the registry would remove it from the parsed document's contract while `parseKeepEarlierReplies` still depends on it, and rewriting stored documents would need a migration on every runtime that stores settings. A read-only key costs one registry line.

### Why file notifications refresh through persistence

Server-backed web, Electron including Mini Chat, hosted mobile and Capacitor
clients invalidate the settings read cache and perform a non-bootstrap refresh
when the control stream announces a file change or reconnects. The read
revision advances as each event arrives, so a read already in flight, or one
waiting for store hydration, cannot apply the older document; events that
arrive during a refresh coalesce into one reread. Settings GETs stay out of
`runtimeFetch` read coalescing, so the reread never joins the older request. Workspace pointers remain
bootstrap-only and pending local writes retain precedence. VS Code owns an
extension-host store and does not subscribe to this server watcher.
An invalidated bootstrap read retries against the latest document while its
runtime remains active, preserving startup workspace restoration. Live
refreshes themselves remain non-bootstrap.

The control stream owns notification parsing and delivery; the server's
settings watcher emits `settings-changed`. File authority and legacy profile
reconciliation belong to `packages/web/server/lib/settings/DOCUMENTATION.md`.

### Why the Settings view passes its voice availability snapshot

Search and new-setting badges receive the voice fields the view subscribes to, so memoized results refresh when those fields change. Non-React callers can omit the snapshot and read the current config store; separate invalidation-only dependencies hid this relationship from hook checks.

### Why the Gemini model entry reads the selected machine and not the connected server

The Providers page shows the machine picked for the OpenCode pages, and that machine can run an older or newer OpenChamber than the connected server. `useSettingsSearchAvailability` therefore loads that machine's routing state while Settings is open, whichever page is showing, so a result exists only where the page offers the choice. The connected server's enterprise mode still hides it, as it does on the page.

### Why badges use item-level availability

Badges and acknowledgment use the search registry's page and item availability predicates with the current device context. Hidden controls remain pending until opened on a device that can show them. Filtering only whole pages would announce and acknowledge controls the user cannot see. The initial baseline still seeds every build anchor so a fresh install starts without announcements.

### Why row badges follow the anchor and not an opt-in prop

Page badges count every new anchor, so a row badge each control had to opt into left pages that said "new" with nothing on them saying what. Reading the badge from the row's `settingsItem` keeps the two counts the same set.

### Why the first baseline comes from the build and not from a list of announcements

A client with no baseline seeds every anchor the build has, so a fresh install sees nothing new. The alternative, listing the anchors this release announces, cannot tell a fresh install from an upgrade that predates the feature, and it lights up a new install that has nothing to compare against. The cost is that controls shipped in the same release as the badge are never announced. The seed runs when the client first renders Settings, which keeps the search table out of the startup path; a client whose first render comes after an update therefore seeds past that update's anchors too.

### Why the new-badge state is resolved once per load

Deciding what is new walks the whole search table, and the answer changes only when the user acknowledges a page; reading it again on every row render would repeat that walk for nothing. The load-time `newAnchors` keeps the page just opened showing which of its controls are new, while the next load reads the moved baseline and shows none of them.

### Why settings UI bindings use method syntax

Method syntax keeps `SettingsFieldSpec<T>` assignable to `SettingsFieldSpec<unknown>`, which is what the generic loops iterate. Property-function syntax does not make that assignment.

### Why the config store is reached through the window global

`useConfigStore` imports the shared write path, so a direct import here would be a load-order cycle. The store registers itself on `window.__zustand_config_store__`, which is absent outside a browser.

### Why built-in draft starters are re-added only when a marker says they were never offered

Removing a built-in starter must stay a durable choice, so the list is patched with the built-ins only when the corresponding marker says they were never offered. The markers travel with the user's edit, which is why the write consults them from the parsed snapshot.

### Why `getSettingsNavIcon` lives in `metadata.ts`

Light consumers such as the command palette can render settings entries without statically importing the whole settings surface into the eager startup graph.

### Why parsers are plain functions over `unknown` and not schemas

The registry can hold hand-written and schema-derived parsers alike, and its shape can be evaluated for the generated JSON snapshot without a browser.

### Why legacy values collapse onto their closest current value

The removed Sorted chat mode showed only the answers with the work folded away, and Collapsed is its closest match, so `chatRenderMode: 'sorted'` wins over a stored mode until the user picks one (which retires the key). The old wide layout is today's Full. `queueModeEnabled` is the old follow-up switch, and `'immediate'` is steer. The legacy `server` speech-to-text provider is the OpenAI-compatible endpoint, and `browser`/`wasm` are the local one. The legacy window-controls `auto` never read OS chrome configuration and behaves as `right`.
