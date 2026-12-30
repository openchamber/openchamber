# Extensions (guests)

## Ownership

This module is the client half of installed extensions: the catalog and its parsers, the one activity gate every surface shares, rail surfaces and the phone's equivalents, actions, commands, items and links, sidebar marks, tool presentations, extension frames (direct, relay, shared-surface socket), install/update/uninstall, device storage, the microphone, the model picker a guest asks for, and the workspace/shell projections and project icon a guest reads. The server owns installation, approval records, frame grants, the guest service proxy and the wire schemas in `packages/sdk`; this module only decides what the app shows and what it hands a frame.

## Invariants

- `knowledge.ts` pages plans and todos from the context store for any registered project. A one-shot list waits for a refresh. The host shares one observer per runtime and project and compares the first-page snapshots before pushing. A refresh keeps loaded data `ready` until an error or a new snapshot arrives. A shared plans folder error keeps the snapshot partial even with cached shared plans present. Plan bodies use the existing plan read. Directly listed shared plans expose their file name as `shared:<file>.md`. Absolute paths, notes and agent memory stay in the host.
- `workflows.ts` projects the workflow store for sessions on the connected server. The local extension frame used by `ExtensionBlockFrame` shares the same approval check as other local extension frames. A list or open superseded by a newer read waits for that read to settle. Subscribers share one observer per server and session and keep their ready state during a refresh. A store reset leaves the snapshot incomplete. When a session leaves this server's known sessions, the observer sends an empty terminal snapshot and releases its frame subscription slot. Guest reads and opens follow the run panel's feature and tool flags. Mini Chat refuses opens before reading or changing panel state. `machine-bridge.ts` answers `UNSUPPORTED` for workflow calls.

- A guest takes part only when it is not paused and every capability its package asks for is approved (`isGuestActive`). Rail icons, attach rows, integration cards, actions, commands, tools, file editors, links, marks, mentions and the pane itself all use that one definition, and the server applies the same test before acting, so what the UI lists is what answers.
- A catalog row this build cannot read is listed in `unreadable` and every other row still loads; only a response without a guest list is a failure. An unknown value inside a known field drops that field only, never the row: a newer server must not hide extensions a build already knows.
- A catalog retry keeps the previous failure available until a new response or a runtime switch. `loading` still signals a pending read when there is no loaded catalog.
- Lead icon packs (`lead-icon-packs.ts`) come from enabled, fully approved extensions: the host's own catalog for a local lead, the owning machine's catalog and its file route for a remote one. They use the last known catalog (`useBlockGuests`), so a failed read or a machine going offline keeps the faces already shown.
- Two extensions claiming the same thing resolve by catalog order: the first wins, including a file editor whose patterns match and a provider logo for one provider id. A link tries exact origins before wildcard ones (`claimGuestUrl`), as a tool presentation tries exact names before wildcards. A guest command name never shadows a local command, an OpenCode command, a skill or an earlier guest's command, and each dropped name warns once.
- Rail surfaces are the active guests with a page or a host-drawn shared surface, in catalog order; the rail and the digit shortcuts must agree on that list. Background-only and tools-only extensions get no surface.
- The phone shows a guest's panel, its live-screen dock and the attach window or dialog only with `panel.mobile`, and the full-screen page only with its own opt-in; host-drawn data, Work Status sections, UI blocks and file editors need no opt-in. A guest that did not opt in opens neither panel nor dialog there, and the drawer follows the chat's folder, so no directory is asked for.
- Only the rail pane (`PluginPane` with `surface="panel"`) reads the item hand-off slot. A block, file editor, page, status section or popover of the same guest can be on screen at once and never takes it; dialog panes receive the item as a prop.
- `host.openSurface` keeps an already visible panel open. It applies a Project Knowledge tab or hands off an item after the panel opens, including when it was visible already. A destination request only affects panels in the current view, and Project Knowledge must have an owner that shows tabs. An item can go only to the requesting extension's own panel. When the context panel is detached, its window applies the destination and replies through the context-window channel.
- Every click on a background action owns one temporary frame and one completion. The click is revalidated against the manifest it captured before any UI opens or guest code runs: same runtime, same version, revision, entry and action declaration, still active, still entitled, and phone-approved when it opens a panel. Repeated clicks on the same target collapse into one, keyed without the payload because a session's messages can run to megabytes.
- A failed conversation load reports the failure and opens nothing; a guest never receives an empty conversation that is really a fetch failure. A failed mention search lists no guest rows and leaves the file suggestions in place, and a picked row whose context the extension cannot give produces no chip, because a message with the row's name and none of its content is not what the user chose.
- Only the agent's own replies read as `assistant`; a synthetic message is attached context and stays on the user side. OpenCode's plumbing roles (`system`, `skill`, `shell`, `compaction`, the `*-switched` notices) carry no parts and never become items. Omitted `records` means the action did not ask for the conversation, while an empty list is a real empty conversation; when the JSON would exceed the session cap the oldest messages are dropped and `truncated` is set.
- A mark on a row comes from one list per extension: the session's, the branch's, then the folder's, and the first list that has one wins, in catalog order. A branch target in a folder of no known project shows nowhere. A failed marks read is not "no marks": what was shown stays until a read answers.
- Marks are read one at a time per server, never overlapping, with one follow-up read after a change announced during the read, so a burst of changes shares one read and the last answer is the newest. Retries run at 1 s, 5 s and 20 s after a failure, because the signal that a mark is gone comes once; only a read the timer started advances that count.
- Marks and marks lists that did not change keep their identity, as do the compiled tool rules, link rules, provider-logo map and catalog array. A row whose content is the same does not re-render, and a catalog reload that found nothing new changes nothing.
- Tool rules match on the name OpenCode reports, un-normalized. An exact rule beats a wildcard from any extension; among equals the first extension in the catalog, and its first rule, wins.
- Tool templates are plain text substitution, never evaluation: a missing path renders as an empty string, a root that is not `input`, `output` or `metadata` stays as written, and only own properties are read. A header title falls back to the rule's `name`, then to `null` so the host's own display name shows.
- A card shows only non-blank strings, numbers and booleans; nothing, a blank string, an object and an array are all missing.
- A card link is only an address the host may open: it parses, it is `https`, it carries no user name or password, and it is within the link length cap. The checked string is the one handed to the browser: the function returns the parser's own `href`.
- No representation of a frame contains the runtime's bearer credential. An extension icon is fetched with the runtime's current credentials, not through an expiring token embedded in a CSS URL.
- Secrets stay on the server. The status answer names only the ids of secret fields that have a value, and install diagnostics carry fixed routes and status codes, never credentials or response bodies. OpenCode plugin options follow the same rule: `GET`/`PUT /api/guests/:id/opencode-plugin/options` and the frame bridge (`opencode-plugin-options-get`, `opencode-plugin-options-set`, and `opencode-plugin-options` push on `openchamber:guest-plugin-options-changed`) return only non-secret effective options plus `secretsSet`. `ExtensionPluginOptionsSection` renders declared `opencodePluginOptions` fields in Settings → Extensions via `useGuestOpenCodePluginOptions`, renders nothing and loads nothing when OpenCode is external (`delivery` `none` or `remote`, where the managed config never reaches it), updates live on SSE events without overwriting an active text draft, and clears secret input state immediately on submit. HTTP also carries `secretStorage` so the section explains retention before entry and disables secret input if the server cannot safely store or deliver it. The Clear action remains available. Frame replies and pushes project only SDK fields.
- Active session frames receive only derived context fill and cumulative token counters, never conversation text, through `ready.session` and `onSession`; context becomes unknown after compaction and counters remain cumulative. A frame's context `limit` is the window of the model that answered the measured step, read from the catalog of the frame's session directory (not the active project's), and the frame compares it as a number, so a catalog change that leaves it equal sends nothing; a later a later model switch never re-scales an earlier reading, and a model missing from the catalog gives `limit: null`. Usage stays out of `ready`: a usage-only change reaches the frame as one `session` message, never as a replay of ready, directory, connection, settings or item. The session workspace projection uses the same token-total calculation as the Context view over the record with its pending spend patch applied (`withDeferredGlobalUpdate`), so totals move during a turn while the global sidebar list waits for idle; it keeps its existing bounded live-work context reading. Both contracts use nullable values before usage is known and optional fields for older hosts.
- An extension with `sessions` sees every link of a session, the agent's and the user's, but never another extension's opaque `data`. Its tool target is relative to the session's folder, so it learns nothing about folders beyond that.
- The frame host supplies the extension installation and its frame directory for link mutations. The server checks the project and ownership for explicit targets, including sessions absent from the UI cache. The guest supplies neither the owning installation nor the frame directory. A link call resolves only after a session the UI holds shows the server's answer; when another metadata change reached the store during the call, the store takes a fresh read of the session, since the older answer would undo that change. A session the UI does not hold is written without a read. A link on the frame's own session also carries the plain `entries`/`linked` body, which a server older than extension links reads, so the link still lands there without an owner; a targeted link or an unlink carries neither, so that server refuses it rather than writing past the project check it lacks.
- An extension with `sessions` can open a known chat at a message. The main timeline handles the request and falls back silently to the end for a missing anchor. The acknowledgement comes before history resolution and carries no message data. On mobile the return to the chat waits a task after the acknowledgement, since the layers it closes can hold the calling frame.
- A live tool is shown only while the session runs; a lost end event must not leave a tool on screen past the turn. `inWork` mirrors the sidebar's In work rule, and v2's typed forms still read as the public activity `waiting-question`. So does a turn held by an agent's `awaitAnswer` page or secret card, read from the global blocking-request index the sidebar uses; an `answerLater` page holds no turn and stays out. Forms and permissions fall back to the same index only until the directory store covers the session (`storeAnswersFor`, the sidebar's rule), because a covering store has already cleared what the index can keep after a lost settlement; page waits never live in the store and stay index-only.
- Global session records own complete membership, archives included; child stores only fill discovery gaps. A session of a project opened on a subfolder of its repository runs in that subfolder of its worktree, so a worktree holds its subfolders.
- Shells are read from the local store, never the network. A project scope covers the project root and its worktrees, the same membership the workspace projection reports. OpenCode keeps an ended command's output until it evicts the command (the latest 25 per directory); a stopped command keeps none.
- Device-local extension preferences are removed only after a confirmed uninstall, never because a listing omitted the extension. A failed cleanup cannot undo the server's removal, and the retired installation identity makes any retained bytes inaccessible.
- Badge counts live in memory only, are cleared when the guest's panel opens, and reset on a runtime switch, because two servers can host extensions with the same ids.
- A late `generate` outcome is delivered once, to a frame with the same owner (runtime, installation, surface and project). The store is per window, and only a loaded catalog of the same runtime may revoke a kept outcome; while the catalog loads or after a runtime switch nothing is dropped for that reason.
- A status section's rows and controls keep their identity while their content is unchanged, so a sample that moves one number redraws one row and leaves the header alone. Polling never asks twice at once, reads nothing while the document is hidden, drops results that arrive after `stop`, and `refresh` resolves only after a read that started after the call has been delivered.
- A status frame publishes its controls and its collapsed-header summary at most 20 times a second each, and one extension may show at most five toasts in ten seconds; the rest of a burst is dropped so an extension in a loop cannot bury the app. A toast's buttons own their own data, so they stay usable after the guest frame exits.
- A service connection reads as not connected until its status has answered.
- A guest with `folders` takes part in the rail, pages, phone tabs, Work Status sections, actions, commands and attach rows only while the open directory, its project or its space's project lies inside one of them (`guestsInScope`). Without folders it is everywhere. With no directory open, the active project is the scope. `useGuestScopeSync`, mounted once by `GuestHosts`, publishes the scope; the hooks read it from `useGuestScopeStore`, so a session switch subscribes nothing per row and a switch that keeps the same extensions returns the same array. A surface that acts on something other than the open session passes its own scope instead: a sidebar row's session actions and marks use the row's directory and project, the New worktree dialog its project, `@` mention rows the composer's directory and its project or draft target (`useGuestScopeOf`, `keepGuestItemsInScope`), applied to the rows held while a search is pending as well, so a folder change drops a row from click and keyboard selection at once. File editors follow the open scope, except that an editor that held unsaved changes keeps its file until another file opens (`findScopedGuestFileEditor`): a save clears the dirty flag before the frame reports edits made during the write, so dropping the editor at that moment would lose them. New opens use the host's view. Folder containment uses `isFilePathWithinDirectory`, so Windows drive and UNC paths compare without case. When folders change, a tab is closed only in a directory whose project is known and outside them; one whose worktree owner is not resolved yet stays, hidden by the pane until the scope resolves.
- An extension tab in the context panel, restored or open, is hidden and its frame unmounted while the catalog is still loading or the extension's folders leave the scope out (`isGuestTabHidden`, `useGuestTabsInScope`). The tab stays stored and returns when the scope covers it, such as a worktree whose project resolves later.
- Its service, tools, logos, quota, blocks in existing messages, attach links and Settings ignore folders; open link and chip claims use the folder scope of their chat column, or of the screen for board and sidebar links. Mention search still asks the server for every extension; the composer drops the rows of those outside the scope.
- A frame's workspace reads and subscriptions live in `workspace-effects.ts`, behind the frame's `sessions` grant. `project-icon` reads the icon the sidebar draws: a custom image through the same themed `/api/projects/:id/icon` route as the sidebar, returned as a data URL, and the preset symbol with the resolved colour when the project has no image, the route refuses, or the image is over `GUEST_PROJECT_ICON_MAX_BYTES`. The read never changes the project or the frame; a failure is the preset, not an error the guest must handle.
- `host.pickModel` shows the app's own model picker in the host document and answers with the chosen model's provider id and model id, or `null`. Nothing else about the catalog reaches the frame. One picker is open per window; a second request is refused and leaves the first alone. A request is taken only from a click in the focused frame (the `answerBlock` rule), so a page cannot open the modal on load or reopen it each time the user closes it. The open picker is held with the frame's subscriptions (`guestNavigationEffects` hands the bridge's map to `model-pick.ts`, which keeps it under the empty key, one no guest subscription id can be), so it closes as cancelled wherever those are released: the frame reloads or unmounts, the extension is paused or loses approval, the runtime switches. An answer for a retired bridge is never posted. Until the models of the frame's directory are loaded the dialog says so, and says they are unavailable when OpenCode failed to start or the read `model-pick.ts` started for that directory ended without a catalog, so an unloaded catalog never reads as an empty one.
- The Add dialog sends its folders with the install request, an empty list included (`useInstallFolders`). A folder typed but not added counts; a relative one stops the install with the invalid-folder toast (`withPendingFolder`), so a half-filled field never installs an extension everywhere. When the source is already installed and the field is empty, the field takes the stored folders once per dialog. A reinstall from the dialog sends what the field shows, so an emptied field clears the limit in the same server write as the replace. Installs started outside the dialog send no folders, and the server keeps the stored ones.
- On a session or project of another machine the extensions are that machine's (`machine-store.ts`; read on entering one, when the machine says they changed, and after either stream dropped; a list that cannot be read hides the panels, since one may have been paused) and none of this computer's (`isGuestInFolders`). A machine's extension has its own panel mode (`plugin:node:<machine>:<id>`); an extension id holds no colon, so the same id on two computers is two panels. Its title always names the machine, so its page cannot pass for one of this computer's.
- `useExtensionBlocks` reads the catalog of the computer running the chat. A block keeps the machine id and extension id separate for page requests and answers. Only the panel can take a pending link item, even when a block from the same extension is open.
- Links, tool cards and provider logos come from the computer whose content they draw: `GuestMachine` surrounds a chat, its usage and a machine's Settings, and what is inside reads `useGuestsHere`. Two chats of two computers side by side each have their own. `ChatGuestMachine` also publishes the chat column's machine, folder scope and session together for link and chip claims, and a pinned chat's folder holds even when an open draft elsewhere changes the window's scope. These features use only rules and images. `guestsOn` gives a machine's extension its panel's id (`node:<machine>:<id>`), so a click or a card finds that machine's panel and never this computer's extension of the same id. Linked references and session links of a machine guest keep that panel id, so its chip opens the machine's panel; a machine workspace also accepts the older raw extension id on that machine only, never on the hub. While the machine is offline or its list cannot be read, its last rules stay, so a chat does not change under the reader. A machine's links only open its panel: an `attach` link would write in the chat, and stays an ordinary link. A rail panel always opens in the visible window's folder, and only when the visible window's scope allows that extension to show; otherwise the link keeps its normal opening and leaves no waiting item.
- A machine's page runs in a frame of a frame (`machineFrameDocument`). Both have an origin of their own, and the policy ahead of everything the machine wrote refuses every HTTP, fetch and WebSocket request. The outer one is ours and its `frame-src 'none'` is what stops the page from taking its own frame to another address, which a page's own policy cannot do; it only passes messages. WebRTC is the one way out no browser lets a policy close (checked in Chromium, WebKit and Firefox, `webrtc 'block'` included), as for an extension of this computer: a machine's page can open WebRTC connections to an address of its own with what its machine already knows, and learn the viewer's IP address.
- `machine-bridge.ts` lets a machine's page read its own machine's projects and sessions, use its service and storage there, and show a toast. Right after a click in the page it can open one of its machine's sessions, open a link or copy text. A block can also set its height and, after a click, answer the chat that contains it. The bridge refuses any message it does not recognize.
- Commands and actions come from the chat's machine. `useGuestCommands` and `useGuestActions` read the chat column's scope, and commands, actions and machine invocations keep that column's session or `workDraftId`; a pinned chat or a second column acts on its own chat even while the window's session and scope are elsewhere. Calls outside a chat keep the open window's scope. A block's attach handoff names its column, so a pinned column's composer takes it once even while the main composer shows the same session or another column comes first; a pin that moves on drops the waiting reference. A non-background action opens the visible panel for its own folder, session and item owner even from a pinned chat, without changing the active chat or leaving a hidden tab in the pinned folder; an ordinary open of the extension resets that binding to the window's folder and chat and drops its old item. The hub remembers chat access once per machine and extension, covering all of that machine's worktrees. A reinstall keeps it: the installation's `storageId` stays the same; a full uninstall clears it: the next install has a new `storageId`. A panel or block needs a click in that frame to compose, attach, generate or start a chat. A command or background action can do so only during its own invocation, with at most one start. The window checks the session, machine and installation again after the permission dialog closes. A late answer can save the decision but cannot write to the draft after the request expires. A person's commands and actions do not depend on the agents switches on either computer; only the policy's `remoteMachines` blocks them.
- The sidebar offers a machine's session actions on the open chat. A draft command belongs to its `workDraftId` and checkout. The command or action page stays open while the machine generates text or starts a session, since a new worktree can take longer than the page's usual reply deadline.
- The SDK delivers a panel action through `ready`. Sending a second `item` message for it would run the action twice. Links and tool cards still use that message for their delivery receipt.
- A click counts when the outer frame (`machineFrameDocument`), which is ours, says it was in it (`machineFrameMessageSchema`) and the page still has the focus. The window cannot tell on its own: its activation covers a click anywhere in it, and a page can hold the focus without a click (Firefox lets it take the focus, and every browser leaves it there after a click on a control that does not take it).
- Focus that goes from an app field into a machine's page without a trusted press in it or Tab closes the page (`frame-keyboard.ts`). Each check covers the time from entering the field to observing the frame focused, and only the answer to the current transfer can act on that focus. Releasing Tab while still in the field ends the permission; Chromium can also deliver Tab keyup to the body while a native transfer is still in flight. Firefox lets a page take the focus back before the window hears that it had left, so a click in the app looks too; a field that moves the focus itself (the composer) counts although it prevents the press. What is typed into another frame shown beside it is not covered: no browser tells the app when focus goes from one frame to another.
- A machine's page is mounted only while it is on screen (`machinePageShown`): under another surface, in a closed zone, on another tab of the phone's workspace or behind what covers it it unloads, and it starts over when it comes back.
- Where the browser has no clipboard API for the page (a plain `http` address), copying selects text in a field of the window, which moves the focus out of the page. The frame's bridge (`useMachineGuestFrame`) stops its keyboard guard for that moment and gives the focus back, so the copy neither shuts the page's clicks out nor counts as the page taking the focus.
- A machine's toast always names its extension and machine, and a machine's extensions share one allowance of five in ten seconds.
- A machine's link opens a public website only (`openMachineUrl`): a host with a public-looking name, never an address, a name of a private network or this server, so a machine cannot point a click straight at the viewer's computer or network. The check reads the name only: a public name whose DNS or page leads to a private address still opens, as it does from any website. A loopback link opens in the browser panel under the machine's folder, which loads it through that machine's preview, so it never means the viewer's own localhost; Mini Chat and the phone, which have no panel to open at an address, refuse it. Links open one per second, since a click stays fresh for longer than that. App schemes stay refused: what the user approved on the machine was not approved here.
- A machine's service event arrives as `node-guest-service-event` with the machine's id and is posted only to that machine's frames of that extension. `machine-workspace.ts` gives paths as the machine knows them, a parent session only when it runs there, and nothing this window keeps for itself (unread, In work).
- A second load in the same frame window closes the machine page. Moving a transcript row between Chat and Activity can reinsert the same iframe with a new window, so `MachinePluginPane` counts loads by window. Counting by page key closed the block on a view switch.
- An offline machine keeps its last block list. Once the hub's machine list no longer includes it, old replies show the missing extension note instead. Until the first list arrives, a missing machine can still be loading.
- The page of a machine's block is kept like a block's page over the relay (`readKeptGuestDocument`), until that machine's list is read again (`machineGuestReads`): its package revisions start over when it restarts, so they alone cannot tell two builds apart.
- Where the native app cannot keep its plugins out of frames (`usePreviewFramesIsolated`), no machine page is shown.
- Full-screen extension pages (`surface="page"`) may report unsaved changes through `lib/guests/page-dirty.ts` when `features.pageDirtyGuard` is advertised. Each mounted document owns an opaque token separate from the bridge message effect, so theme or context rerenders never wipe dirty state while iframe reloads, unmounts, extension disable/uninstall, explicit `host.close()`, and runtime switches release it immediately. An already-open dirty page stays mounted across folder-scope changes (`useOpenGuestPage`) until the user leaves or the extension is disabled/uninstalled. Opening Settings overlays without unmounting the page and is not blocked. Confirming Leave grants scoped single-transition approval rather than clearing the dirty registry prematurely, so a failed transition keeps protection intact; Stay leaves sessions, drafts, drawers, and browser history untouched and rejects guest `openSession`/`startSession({ navigation: 'open' })` calls with `HOST_REJECTED`. On Electron desktop, dirty state mirrors to main via `desktop_set_unsaved_page_guard` (host-owned title only, never guest-authored reason text) to drive `will-prevent-unload`, local `backgroundWindowClose` destroy confirmation, and user-initiated quit confirmation.
- `open-extension-from-link.ts` owns opening an extension from any notification route, desktop pending click, focused toast Open action, or mobile deep link: it validates the kebab-case id (`extension-id.ts`), loads the catalog for the current runtime, waits up to 10 s for cold-start project-scope or mobile workspace-opener readiness before giving up quietly, prepares an unprepared chat draft directory before opening a desktop rail panel, enforces active/approved, folder-scope, and phone opt-in rules, and guards leaving an active dirty full-screen page whenever a caller did not pass an already-approved `leaveDecision`. Nothing on screen changes until an eligible target opens: a refused link leaves the page and Settings as they were, and a tap on the page already open only uncovers it. A focused toast's Open button (`extension-toast-action.ts`) belongs to the runtime that emitted it and opens nothing after a switch to another one.

## Decisions

Session selection that leaves the fullscreen page mounted also leaves its dirty
document and unsaved-change guard in place. Session tabs, history and search
results can update the selection without asking the user to leave the page.
Closing the page or switching to a different main surface still requires
confirmation.

### Why extension options use the account status store

Extension pages and integration cards share `onSettings`. The status response carries the public values from both, even for an extension without an account. The extension detail page saves one field at a time in order per extension. Secret inputs start empty and use `secretsSet` for the saved placeholder. A save answers without the sign-in callback, so it updates only the settings part of the cached status.

Requests always go to the active host. A host switch fails the edits still queued for the previous one and a toast names each, because sending them later would write to the next host.

`useGuestSettings` passes a frame only values its current declaration allows. A file editor keeps its frame when the package reloads, so the hook also reads the status again for it, and a removed option is gone even when that read fails.

### Why the keyboard guard uses a private press channel

If the window was busy, a second click in the page can already be queued when the app field receives `focusin`. Protection starts at the trusted primary `mousedown` that focused that field. The composer focuses while handling a press on a line. A press on its padding lands outside the editor and is canceled before the editor takes focus, so `hostMouseDown` names the editor through `forwardPressFocus`; that counts only for that editor, during the same dispatch, and not for a press canceled earlier. After dispatch, only a trusted focus on the press target with matching non-null `sourceCapabilities` counts. Those capabilities can be shared by different gestures, so the first focus change consumes the press and cancellation, keydown, mouseup or the next task ends its eligibility. Without that evidence, protection starts at focus time.

The outer frame's activation stays fresh for seconds after a click, and a short press can end before the outer frame observes `:active`. The script inserted before any guest script sends timestamps of trusted pointer presses over a private port. The outer frame accepts only the first port from its inner frame and briefly waits for delayed press delivery, since Chromium can report the frame's focus before dispatching the pointer event. The press must still fall inside the time covered by the check. Pointer input goes directly to the guest, including the first click back into it.

### Why a machine's page unloads when it leaves the screen

This computer's panels stay mounted while hidden, so they keep their state. A machine's page does not: a page in a frame can take the keyboard focus while it is hidden (Firefox, and the Chromium in the desktop app, without any click in it), and no browser tells the app when focus moves from one frame to another, so a hidden page could read what is typed into the in-app browser or another extension's panel, where the keyboard check cannot see. Unloading costs the page what it had not saved to its storage: a half-typed field, its scroll position, and one more read of its document from the machine when it comes back.
### Why open a run using the panel's project scope

The Workflows panel lists the visible chat directory, project root and known worktrees, so an extension can select a run in that scope without changing chats. A pinned chat's frame keeps its own scope; opening checks both that scope and the window's visible project after the read. A page covering the bottom zone prevents opening a run there. On phones the run opens in the Workflows tab. With a detached side panel, `openWorkflowRun` resolves once the request is forwarded. The detached window runs the action without sending back an open confirmation.

### Why plan IDs cannot be dot segments

URL parsing resolves `.` and `..` as directory navigation. Knowledge requests refuse these IDs before calling the plan endpoint.

### Why oversized plan files return `FILE_TOO_LARGE`

The project-context server enforces its byte limit on the entire file before decoding, so a listed plan can still be too large to read. Its plan route answers that case with HTTP 413 and `code: 'plan_file_too_large'`; `fetchProjectPlan` turns only that answer into `ProjectPlanTooLargeError`, and the knowledge host maps it to `FILE_TOO_LARGE` before any panel state changes. Every other read failure stays a plain error and reaches the frame as `HOST_REJECTED`, so an extension can tell a plan it will never read from a passing failure.

### Why Mini Chat can read a plan and cannot open it

Mini Chat mounts extension frames without a Notes panel. It refuses `openKnowledgePlan` before fetching or changing panel state. Reading plans and todos uses the same context store as the main window.

### Why folders hide surfaces and leave the service running

Folders answer "where do I want to see this extension", not "what may it do": approval and pause stay the permission and the off switch. A service is one process for the whole server, and stopping it whenever the user opens a project outside the folders would lose its state and restart it on every switch. The project path counts as well as the directory because a worktree's checkout usually lives outside the project's folder. The scope is published in a layout effect so the rail never paints one frame with the previous project's extensions. When a loaded catalog changes an extension's folders, every window closes that extension's tabs in directories outside them, judged the same way (a worktree through its project); tabs inside stay open. The first catalog a window reads closes nothing: worktrees may not be resolved yet, and a tab of a worktree inside the folders would close.

### Why the catalog is parsed row by row and field by field

A build meets newer servers and broken packages. One unreadable row or one unknown field must cost only itself, so every optional contribution carries `.catch(undefined)` and an unreadable row falls back per field to what Settings needs to offer removal. A whole-catalog failure is reserved for a response that is not a catalog at all.

### Why the client stores categories and not HTML

Frames are shown through a grant URL or a relay document, so a panel, a page, a status section and a block all arrive as package paths the host resolves with current credentials. That is what lets the relay runtime work at all: a browser-owned iframe request cannot travel through the JS tunnel client, so relay frames are read over authenticated runtime HTTP and drawn from `srcDoc`, which is also why their CSP travels as the document's first `<meta>` element and only approved origins stay reachable. The direct path keeps the grant inside the URL path so the page's own relative scripts, styles and fetches carry it and no sign-in proxy session is needed; a server that predates grants gets the short-lived guest-scoped query token instead. The grant request carries `inline=1`, and a server run with `OPENCHAMBER_GUEST_FRAME_INLINE=1` for a sign-in proxy with no per-path rules answers `{ inline: true }`; the app then builds the same `srcDoc` document as for relay. A static script the app cannot read fails the frame; runtime asset failures go back to the guest.

### Why runtime package assets use a bridge

An inlined frame has an opaque origin and cannot fetch its own package through the runtime tunnel or the sign-in proxy. The frame asks its parent for package-local `GET` fetches and classic scripts inserted at runtime; the host reads only that guest's package route with the current runtime credentials and passes back bytes, status and content type. The shell passes these messages before SDK hello, when a guest can start its loader. The frame keeps its existing CSP and network approvals, and each runtime asset is capped at 16 MiB. A guest fetch's abort cancels its host read; a worker fetched as package bytes can then start from a blob URL without a direct `fetch` to `data:`.

### Why relay documents are cached by characters as well as by count

A panel loads once, but a chat with several blocks of one extension would read the whole package through the tunnel for each, again on every scroll back, and a document can be tens of megabytes. The size bound is the one that matters on a phone, so a document over the cap is simply not kept. Frames that appear together join one read, and a frame going away cancels it only when it was the last one waiting.

### Why a relay read is retried once

A tunnel that reconnects mid-read loses its streams. Every request on this path is a GET and the next one waits for the channel, so one more read is safe and a slow read is not counted as the action's failure. The frame load timeout is 60 s for the same reason.

### Why the guard around unresolved relative URLs is a `<base>` element

A rewritten document keeps its own relative links. Without a base pointing at the package URL, a relative navigation lands on the host UI instead of the package, so the base element is written before any other content and the original `<base target>` is carried over.

### Why the host waits for an ack before the next frame

A shared surface sends one `frame` text message followed by one binary message with the image; the client pairs them, hands the bytes to the pane and acknowledges the sequence once the pane has drawn it. The ack is what lets the host send the next frame, so a pane that draws slowly sees fewer frames rather than a growing queue.

### Why a loaded frame document is kept

A frame that navigates inside its own document keeps the `srcDoc` it already has. The URL is resolved again only when the frame starts over, so an open panel does not reload its package for every navigation, and scoped auth is renewed on that new load rather than per navigation.

### Why the iframe bridge follows the server and not the transport

Only the mobile app keeps the guest document mounted when the same server switches between direct and relay connections (`MobileApp.tsx` reconnects without a reset when the runtime key stays the same). Its workspace, shell, knowledge and workflow subscriptions stay with that document, and fresh service requests use the active transport without reloading the guest's in-memory state. The host never resends a guest request on a switch. A different server retires the old bridge before the endpoint changes.

Web and desktop still reset the app and remount the tree on any endpoint change (`installRuntimeEndpointReset` from `main.tsx`, the endpoint epoch in `App.tsx`), so a guest frame loads again there and Work Status reads its state again after that reset.

### Why the CSS rewriter consumes comments and strings

The reference pattern must not treat URL-like text inside a CSS comment or a standalone string as a resource to fetch. Matching those spans first, and passing them through untouched, keeps only real `url()` and `@import` references on the network path.

### Why link rules are plain data with no regular expressions

The chat's Markdown plugin takes the rules as an option, and streamdown keys its parser cache by the options' JSON. Anything that does not serialize, a `RegExp` in particular, would change the key on every render and re-parse every message. The array also keeps its identity while its content is unchanged, so the Markdown plugins keep theirs; a version mark that moves with content is what re-parses a message already on screen, because streamdown's root re-renders on content and `data-*` props rather than on a new plugin list.

### Why the UI runs compiled link patterns and never compiles them

The server compiles `contributes.links` into literal keys and anchored patterns, and the client only executes them. A pattern the client built from manifest text would be a second, drifting definition of what an extension may claim.

### Why a claimed URL keeps only its path and the template's own query parameter

An address from the conversation can carry tracking, fragments or unrelated parameters. The claim hands the extension the address its rule describes, on the exact origin (port included, no `www.` folding) or, for a wildcard origin, on any subdomain of its domain on the default port (`linkOriginMatches`), so what the extension receives is what its manifest declared rather than whatever the message happened to contain.

### Why a claimed identifier must be a whole word

`KEY-123` is only a claim when it stands alone. Inside a word, a path, a URL or a version (`a/DEMO-1`, `DEMO-1-old`, `DEMO-1.5`) it is ordinary text, and an `attach` claim without a link stays text because a chip without its link is not what the user would click.

### Why label accents match independently

A guest can color a label without replacing another guest's title, icon or result. Both lists use the active machine's catalog and the same precedence. The winning accent reads one input path. A missing value leaves the original color in place, even when a broader rule could supply one.

Accents are resolved to concrete colors in `useGuestToolAccents.ts`, not to the `--status-*-text` variables: those are corrected for a status banner, while a theme can give the chat its own background. `lib/theme/chatPalette.ts` works out that background. The shared agent resolver skips hidden agents, so an accent reads the named agent's configured color from the full roster first.

### Why a widget's service answer is kept per window and not per message

`inline-widget-content.ts` keys what a service answered, and what is busy, by server, extension (its id names the machine it runs on), installation (`storageId`, version and revision), widget name and args, so the same build in three replies is asked for once and updates everywhere, and an image export draws what the screen shows. The store keeps the last 256 answers; a reload asks again. A failed answer keeps the previous one, and a widget with none draws its template. A widget whose rule declares no `content` never reads the store.

A switch to another server empties the store. An answer is written only while the request that asked for it still owns the entry, so one that arrives after a switch, or after a newer request, is dropped. A rule carries the server it was compiled for, and a claim from another server neither asks nor acts. Each request also names the installation, and the server that runs the extension refuses it once that package was replaced or updated.

### Why the tool rules are compiled once per catalog array

Every rendered tool part asks for a rule, and tools stream. Compiling on the catalog array's identity means one pass per catalog change, not per part. The hook subscribes to that array only, which changes on load, install, pause, approval and runtime switch but never while a tool streams.

### Why card link values are percent-encoded and a `..` step is refused

A manifest writes the address around placeholder values. Encoding each value keeps it inside the path step or query value it was written into, so it cannot add separators of its own; a step that resolves to `..` would walk out of the address the manifest meant, so it yields no link at all. In the host a value keeps its dots, which is why a placeholder may stand for a whole label only.

### Why a `{settings.<id>}` cap is repeated here

`GUEST_TOOL_LINK_SETTING_MAX` matches the server auth store's cap for one stored setting value. A larger client cap would accept values the server refuses.

### Why late answers are kept in the window and not on the server

The request itself never outlives the window that sent it, so keeping an answer there would mean a second lifetime to reconcile. Per window the store starts empty and delivers each answer once to the next frame of the same owner.

### Why the phone opens a workspace tab instead of a rail

The phone has no rail. A surface with a workspace tab opens it, an extension's tab only when it opted its panel in, and everything else answers as unsupported. The item hand-off and the dialog store therefore branch on the surface before they open anything, and a caller that must tell "not on the phone" from "no folder" checks `guestPanelOpensHere` first.

### Why a guest destination uses the existing selection and item slot

Project Knowledge uses the same in-memory selection as its tab buttons. An extension panel takes the item from the same slot a chip click uses, so a panel that already has a frame receives `onItem` without a reload. The SDK handoff belongs to the open directory, host runtime, and installation. An item carries a receipt port because an iframe can navigate without changing its element or window reference. The receiving SDK answers through that port after `onItem`. A newer click can replace a waiting item; the superseded call rejects, marked `superseded` so a host control that asked can tell it from a failed delivery. If the user changes projects while the panel loads, the next panel cannot take that item. On mobile, Work Status still unmounts when the workspace leaves that tab, so the calling frame may be gone when the reply arrives.

### Why the guest model picker is a dialog and not a menu at the button

The button that asks sits inside a sandboxed frame, so the host has no element to anchor a menu to, and the frame can sit anywhere in the app. A dialog (a sheet on the phone) works the same from a panel, a page, a Work Status section and a chat block. A hidden frame (a background action, a command) gets no picker: the host removes such a frame seconds after its call, which would close the picker under the user's hand. It draws `ModelPickerList`, the list every model picker in the app draws, with the composer's desktop and phone options, and names the extension under the title so the user sees who gets the answer. It offers no Auto and no effort: an extension stores a concrete model id.

### Why `host.openUrl` treats loopback specially

A loopback address is a dev server or a container port the user just started, so it belongs beside the chat the way a project action's preview does. Any other link follows the user's setting for links in chat.

### Why approved URL schemes skip the app-link prompt

A chat link like `slack://…` asks before it opens, because the model or a pasted message wrote it and nobody approved it. An extension that lists `contributes.urlSchemes` had those schemes approved by the user in the install dialog, and an update that adds one asks again, so `openGuestUrl` hands a link in an approved scheme to `openConfirmedAppLinkUrl` without a second prompt. The bridge refuses any scheme `isAppUrlScheme` rejects before the effect runs, and `openGuestUrl` refuses a scheme the user did not approve with `NOT_GRANTED`. Both checks read the reserved list chat links use, so no approval can reach `file:`, `javascript:` or a scheme OpenChamber handles itself. In VS Code the editor's own schemes stay refused by `isAppLinkUrl`. `host.openUrl` reaches `openGuestUrl` through `openGuestLink`, which passes the extension on, so a link the Tracker does not show still meets these checks. Other callers of `openGuestUrl`, like sidebar marks, pass no extension and keep the http(s)-only path. A desktop window served from a remote host has no native opener, and Electron drops a custom-scheme `window.open` there, so `openValidatedExternalUrl` reports an app link as not opened instead of falling back to it; the guest gets `Could not open URL.`

### Why stored app links ask before they open

`attach`, `startSession`, `sessionLink` and `sessionUnlink` take an app link (`obsidian://…`) as well as an http(s) address, so a note-taking extension's item survives a server restart instead of pointing at a port that is gone. The bridge (`isLinkableUrl`) and the server's extension link route (`openchamber-sessions/session-linked-issues.ts`) both check the scheme with `isAppUrlScheme`, the list `contributes.urlSchemes` uses. Storing a link needs no scheme approval, because opening it is not the extension's call: a stored link opens later from a chip, Work Status or the New worktree dialog, through `useOpenTrackerItem` or `openAppLinkWithConfirmation`, and asks first the way a chat link does. The New worktree dialog draws an app link as a button, not an anchor, so a middle click, drag or the native link menu cannot open it past that prompt.

### Why `host.openUrl` tries the Tracker first and not a new `openPullRequest`

An extension's issue or pull request link opens where the same link in a chat message opens: the Tracker beside the chat, or the Issues and PRs board on the phone, while "Open issues and pull requests in OpenChamber" is on. The browser panel is not signed in to the forge, so a private repository's page there is a 404. A separate `openPullRequest` call would need a features flag and a second code path in every extension, and it would ignore the user's setting; `openGuestLink` takes `useShowTrackerItem` from its caller instead, so one call serves every link. `openGuestLink` adds the Tracker step in front of `openGuestUrl`; sidebar marks keep calling `openGuestUrl`, because the phone's marks open their link through their own path and both should match. Mini Chat skips the Tracker because it has no context panel, as its chat links do.

### Why `host.openCommit` reads the commit itself

The guest only names a hash. The host validates it, reads the commit from the open project, selects it exactly as the Diff view's commit picker would, and opens the view in commit scope, so nothing the frame sends reaches git unchecked. When the open folder is not a git repository itself, the host looks in the selected nested repository first and then in the other repositories found below the folder, the way the Diff view does. It selects the one that holds the commit, so the Diff view shows that repository. The phone's Changes tab reads the same selection in its commit scope, once it shows that repository.

### Why opening a walkthrough reads a failed repository again

In a folder that is no repository, the automatic pick skips repositories whose last probe failed. When every candidate is known as failed, `open-walkthrough.ts` still picks one and reads it: the read either finds that it recovered or reports why it cannot be read, where skipping them all would only say that the folder has no repository.

### Why a command or resolve mounts a hidden frame

A guest answers a slash command only from a live frame. The composer uses the rail pane when it is up and otherwise mounts one hidden pane for the call, one at a time, unmounting it as soon as the command has an outcome. A guest that never connects is `unavailable`, never a silent null. Background actions apply the same budget to hidden documents, capped at eight, and add the 15 s a stopped service may need to start.

### Why the host captures the microphone

A guest frame has an opaque origin, so the browser refuses it `getUserMedia`. The host asks under its own origin and hands the frame mono samples at the rate the frame's audio graph runs at, with echo cancellation and noise suppression on because an extension usually wants a live microphone for a call. The exception is an Android phone that records only silence that way (`lib/dictation/DOCUMENTATION.md`). Captures are counted per guest, because a guest can listen from more than one frame and the rail marks which extension is listening rather than that the app is.

The `ScriptProcessor` only runs while it is connected to the destination, so a muted gain stays in the graph to keep the microphone out of the speakers. A context without the user's gesture stays suspended and its `resume()` may never settle, so the start races it against two seconds and then reports that the microphone must be opened from a click.

### Why host typography is read in a passive effect

The user's font settings reach the root element in layout effects (`ThemeProvider`, `useAppFontEffects`). A passive effect runs after all of them, so it reads the values the new settings already produced. The frame's `1rem` is the app's body text in pixels, not the root font size, because body text is authored in rem and the interface size scales the root under it.

The `radius` token is in pixels for the same reason: a rem value would resolve against the frame's smaller root. It is computed from the app's root font size and the theme's `corners`, not read from `--radius`, whose computed value is still a `calc()` in rem and, during the render that switches themes, still the previous theme's.

### Why the device metrics come from probes

The mobile shell pads itself with `--oc-safe-area-*`, which carry the platform fixes (Android's injected insets, the status bar the WebView already sits below), so those variables win over raw `env()`. Keyboard coverage differs by runtime: the iOS shell overlays the keyboard and publishes `--oc-keyboard-inset`, a mobile browser shrinks the visual viewport over an unchanged layout, and Android resizes the window so nothing is covered. The form factor follows the shell, and the value is republished only when something in it changes, so a frame hears a new `ready` on rotation or a keyboard opening, never on an unrelated resize.

### Why an expired frame URL is not retried as it is

A socket refusal before open is most often an expired URL token. The client drops the token and mints a fresh one on the next attempt instead of retrying the same refusal. An `ended` is different: the host closed on purpose, so reconnecting would only get the same answer, and the pane offers a retry instead.

### Why a host popover mounts a block and not a popover surface

A block popover opens from a click on a host element, such as an inline widget, not from inside a guest frame, so there is no owner frame to inherit an opening from. Mounting the extension's declared block reuses an entry, arguments and grants the user already approved, and `placement: 'popover'` tells the block it cannot answer. The opener's chat travels with the request (`chat`: session, directory and column) and pins the pane, because the popover mounts outside the chat columns, where the pane would otherwise read the window's main chat. A switch to another server closes it. The host element is the popover's owner (`guestPopoverOwnerBlocked` and `watchGuestPopoverOwner` take any element), so the one-popover-per-document lease and the close rules are the ones guest popovers have.

### Why a popover closes under a host dialog

A guest preview must never cover a host permission or modal dialog. Some modal boxes are not in the way: one hidden from everyone (the phone keeps its closed drawers mounted, off screen and `aria-hidden`), one the owner frame sits in (the phone's workspace drawer holds the Status tab), and the phone's sheet that holds the popover itself. The controller is one lease per document, so a stale owner can never release a replacement.

### Why an extension detail screen still names a global-config entry for a paused extension

The entry in the user's global OpenCode config stays whatever the extension's state, so the screen names it even when the extension is off, awaiting approval or refused by enterprise mode. What such an extension never gets is an offer to add the plugin; and a managed OpenCode that reads our config file (`file`) shows nothing, because the plugin is already loaded.

### Why install requests are dropped across servers

An install request is captured with the runtime instance that made it. A path means nothing on another server, so a request taken after a switch is dropped instead of installing something unexpected.

### Why an uploaded archive travels as a raw body

The `.zip` goes over `runtimeFetch` as an `application/octet-stream` body, which is what the files tree upload uses too, so relay and tunnel runtimes carry it unchanged. It answers with the same result shape as `installGuest`, so one flow handles both.

### Why device storage keys are a JSON tuple

The namespace key encodes the runtime, guest and installation identity without delimiter ambiguity: any separator would let one identity's parts spell another identity's key.

### Why the instance storage request drops `scope`

The server route predates device storage and reads the old body. Removing `scope` before sending keeps the wire shape those servers understand; the device scope never reaches the network.

### Why every extension frame gets a viewer id

A `serviceRequest` with `bytes` or `responseType: 'bytes'` goes to `POST /api/guests/:id/service/transfer` as one `application/octet-stream` body through `runtimeFetch` (`proxyPanelServiceRequest` in `lib/guests/service.ts`), the transport an extension archive upload already uses. Every other call keeps the JSON route. The fetch is dropped after `GUEST_SERVICE_BYTES_TIMEOUT_MS`, the moment the frame's own wait ends, so the server sees the disconnect and ends the service call. The answer's bytes are copied into a buffer of their own size before they go to the frame. `PluginPane` sets `features.serviceBytes` on every frame. Both routes name this window's language in a `locale` query parameter (`useI18nStore`), read when the request leaves, so a service answers in the language the user sees now. It is a query parameter and not a header because the mobile app's requests are cross-origin: a header the server does not list for CORS fails the preflight, so with an older server every service call would fail, while an unknown query parameter is ignored. A machine's page sends the same parameter on the hub's `call` route (`machine-client.ts`).

A page of a shared-surface extension sends its viewer id with every `serviceRequest`, and the host tells the service which viewer the call came from and whether that viewer holds control. The host validates the id against its live viewers, so a stale one only means the call goes out without it.

### Why guest prompts to an open subagent classify their own record

The app-wide composer can still hold a parent's selection right after a child is opened. A guest prompt to a root session, or to a review session, answers with what the composer shows; every other session uses its own record and unsent picks. The record is looked up in the panel's directory store, then every store, then the global cache, so a child whose store has not loaded is still classified (`#6555`).

### Why a guest session passes a selection at creation

v2 creates the session on a selection, so the first prompt runs on the model the extension asked for without a switch message appearing in the transcript. A worktree checkout that failed to populate reports `bootstrap-failed` and keeps the worktree for the guest to decide on (`packages/sdk/API.md`).

### Why the host answers the first-party Linear read itself

`GET /api/linear/issues/get` with host-provided auth is issued by the host, not through the guest proxy. An extension attaching a Linear issue therefore never receives that integration's credentials, and the proxy stays off the path.

### Why the pane answers tracker reads from the frame's provider

A request that named its provider would let one extension read another's tracker. The `tracker` message has no provider field: the pane derives it from the frame's guest id (`ext-<panel.id>`) and calls the tracker routes under that provider, so a panel reads only its own tracker and the account store and service credentials stay on the host side. The host labels each item with the site of the account that served it (`instance`); the guest item shapes are strict and carry no site, so `tracker-reads.ts` drops it from items, parents and children before the bridge checks the answer, and the guest contract stays as it was.

### Why the install link parser is pure

The Markdown sanitizer may run in a worker, so `install-link.ts` imports nothing and touches no DOM. `openchamber://extensions/install?url=…` installs from a repository and `?path=…` from a folder; a link can come from any page outside the app, so the desktop shell passes on only `url`, and only chat content inside the app may carry `path`.

### Why one extension can name a Remixicon but not a product mark

Guests name a Remixicon the app's sprite carries or ship a package SVG. The product marks in `scripts/generate-icon-sprite.mjs` are the host's own, so a guest cannot draw itself as one of them. A package SVG becomes an authenticated asset URL and is masked in `currentColor`; an SVG provider logo is requested in the theme's variant so it reads on either background.

### Why the provider-logo map is memoized on the catalog array

Every provider mark in the app asks for a logo, and each answer costs a pass over the catalog. Rebuilding only when the catalog array changes keeps that to one pass per catalog change; among extensions naming one provider id, the first in the catalog wins, as with tool presentations.

### Why the dirty-page leave guard lives inside `openExtensionFromLink`

Extension notification taps arrive through several paths (URL routes, desktop pending clicks, focused toast buttons, and mobile deep links). Guarding inside `openExtensionFromLink` — after resolving whether the target is active, in scope, and actually replaces the open page — prevents individual call sites from bypassing confirmation or closing Settings before the user decides, while still skipping the prompt for same-extension taps, refused targets, and desktop rail panels (which open beside a full-screen page rather than replacing it, unlike mobile panels which close the page). Callers that must guard earlier (such as browser history navigation or cross-server mobile switches) pass their `leaveDecision` in so the user is never prompted twice. On the phone, where Settings and the other covering screens are local to the shell, the shell hands over only the closing of what covers the target (`connectMobileUncover`); closing them before the target is resolved would also close the page a refused link must keep. After an internal prompt resolves `openExtensionFromLink` re-reads the runtime, catalog, and target before switching. The 10 s cold-start readiness wait bounds startup races without hanging a stale link open indefinitely if a directory snapshot or mobile workspace opener never arrives.
