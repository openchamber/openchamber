# Sidebar screen

`SidebarScreen` is the NSH counterpart of React's `SessionSidebar` with its
`SessionProjectCollection`. It reads the native session and git lists
(`native-source.ts`) and the shared stores, builds the sidebar's row model with
packages/ui's `buildSessionSidebarRowModel`, and hands it to the
`session-sidebar` unit.

On session deep links, the connected project preview starts alongside session
admission; the sidebar shares an in-flight preview. Initial Git and grouped
roots wait until the preview has a visible row and a display frame, or until
the bounded fallback releases the load for an empty or hidden sidebar.

On a web page whose address names a chat, `AppRoot` mounts `SidebarScreen` after
that chat's first frame (`sidebarReady`), because building the rows would delay
it. `AppRoot` has the native lists (`workspaceNative`) by then and passes them in,
so the first frame has the preview's rows, if they have arrived, and nothing moves when they arrive
(`start without jumps` in the lab's `start.mjs`). A failed, missing or
empty chat, or a draft over it, mounts the sidebar at once, and 5 seconds is the
limit. Until then `AppRoot` binds the lists itself (`followNativeLists`) for the
header's title, and a session search asked for early opens once the sidebar is
there, unless the focus has moved since (`search-request.ts`).

- `collection.ts` builds the project tree: ownership, grouping, the row model,
  and the visibility actions (section and Projects headers fold, Show more and
  Show fewer) that React's scroller runs itself.
  Folding a project or group forgets its Show more, and an open child chat is listed
  past its parent's Show more (`useOpenSidebarTargets`).
- `zones.ts` places a worktree with only archived chats by their time. The archived sessions
  come from `collection-sources.ts`: the ported `useSessionProjectCollection` always has none.
- `read-ahead.ts` starts reading a chat's history when its row is pressed, before the release opens it.
  Unlike React's `useSessionPrefetch`, nothing is read for a pointer that rests on a row: a plain press is fast
  enough without it.
  `neighbour-reads.ts` has React's read of the chats beside the open one, as React does. The page's address turns it
  off with `read-neighbours=off`: such reads hide a slow opening, so `loop pair --timing` measures without them. It runs React's own hook, without its part for a resting
  pointer, and keeps each neighbour's page for the status figures (`readNeighbourAhead`). Like React's it starts once the sidebar has been open. A chat with a staged
  revert is left out, because Rust would not keep what it read. Rust parks the history (`sync/read_ahead.rs`), and
  opening the chat shows it without a skeleton. An event that comes during the read marks it for
  another read on opening; a chat with a staged revert is left to its opening. A full history cache takes nothing more, and
  what was read ahead is dropped before any chat that was open. When the chat opens
  before the read ends, the answer fills it and a normal read follows, because the read the opening
  began planned for an empty chat and would misplace older pages.
- `SessionProjectScroller` keeps the scroll view and keyed list mounted as
  the row model changes. Its callers pass reactive getters one prop at a time
  so evaluating a spread cannot rebuild the collection or scroller. Drag
  previews and folder confirmation own their updates independently.
- The native reads cover the registered checkouts. Sessions of any other directory (a plain
  sub-folder, a gone worktree, a nested repository, a machine) and of a checkout whose own read
  has not landed or failed come from the shared global list, as all of React's do.
  `nested-owners.ts` finds the project of a nested repository's linked worktree, and a session
  whose folder is gone goes to the archive unless it is pinned, filed, in work or running, or
  a project or checkout still has that folder. A listed one carries the gone-folder mark.
  A chat outside projects (the Chats section) never goes to the archive this way.
- `native-loads.ts` owns those reads and their retries. An answer about gone folders counts only for
  the connection that asked, and a row listed as active by either source is never shown as archived.
- `SessionNodeItem` computes `editing`, since the rows read a live model: only that answer may swap
  the row for its rename field. `SessionRowRename` saves on a press outside its form, unless the
  form is already gone.
- A reused list cell reads its item reactively after a splice. Desktop session
  rows keep their own owner for the same row key; their props read the current
  item and group state so a collection write does not remount the session row.
- The browser sidebar reads the first native directory snapshot immediately,
  then coalesces cumulative snapshots for at most 100 ms. Reading the latest
  snapshot at flush includes every directory that landed. Cancel pending
  timers on disposal and flush immediately on source changes or in a hidden
  document.
- The native lists load per connection. Every native load answers "not
  connected" until the server is open, so `collection.ts` makes its loads
  (sessions, Git, archived sessions, children, folder checks, OpenCode
  projects) once the native source's `connection` is open, keeps what it asked
  per connection, and asks again after a reconnect or a failed session load.
  Git topology comes from registered project roots. Both session lists
  (active and archived) load for every checkout Git discovers because
  OpenCode's directory filter only returns sessions in the requested
  directory. Git reads settle before the first sidebar list batch so checkout
  discovery does not trigger a list write for every project. The native
  workspace loads the selected directory's first page while Git discovers
  worktrees and publishes those active rows immediately. The six-slot bulk
  read continues from that page's cursor and publishes the remaining active
  rows and archive snapshots together. The child index supplies disclosure markers;
  opening a parent loads its child records. When the index is unavailable,
  and for upstreams outside its coverage, the directory read includes
  children instead.
  Folders read the zones' chat group through a signal set once the zones
  exist, because the zones also read the folders.
- `zones.ts` builds the sections above the projects as React's collection does:
  the sections the user keeps (`resolveVisibleSidebarSections`), Pages, Chats,
  Pinned, In work and custom sections, with the sessions they take out of the
  project tree. Custom sections read live facts, plan sessions and multi-run
  membership (`useSidebarLiveFacts`, `useSidebarPlanSessions`,
  `buildMultiRunIndex`), with an hourly clock for activity filters.
  The editor counts the draft's full membership from the same result as the
  preview rows, before the sidebar's "Show more" limit.
- `header.tsx` gives the header the display settings and their setters and
  the sections manager, as React's `SidebarHeader` reads them from the stores.
  The Customize sections button sits in the top bar, outside the panel's anchor,
  so a press on it counts as outside. The header measures it and the panel
  ignores that press, leaving the button to close it.
  The sections popover anchors to the sidebar header even when its trigger
  sits in the title bar. Its scroll area sizes to the content until the panel
  reaches its viewport limit.
- Spaces and other machines' checkouts and sessions come from
  `useSidebarRemoteWorks`, as in React: they own sessions, group them in their
  project, name them on In work and Pinned rows, and the folder store's remote
  sessions list under their folders.
- `projects.ts` adds the projects other computers report to the server's own, as React's
  `useMachineProjects`. Their sessions and checkouts come from the shared list: `ownProjects` in
  `collection.ts` keeps every native disk read (Git, session pages, folder checks) to this server's
  folders, and `native-loads.ts` never asks this disk about a `/nodes/` folder, since the answer
  "not found" would archive a live session. Split by computer, `zones.ts` gives each computer its
  heading and its own sections; rows below carry `underMachine`: the heading already
  names the computer, so their own mark is left out. Hiding other computers
  (`showOtherMachines`) takes their projects, sessions and archived sessions out of every list.
- Saved drafts sit in their project or worktree group, a worktree with a draft
  or an open draft counts as begun work in In work, and a worktree being removed
  keeps its In work place until it goes, as in React. Grouping by time lists
  the works on a timeline (`buildTimelineEntries`) with a daily clock.
- `folders.ts` gives the tree the shared folder store: folder rows, their
  fold state, create, rename, delete, dropping a session on a folder and the
  folder authority each owner has. As in React, no folder accepts a drop until
  the global session list is complete (`status` is `ready`), so a failed or
  running load changes no folder. A row checks this when it is pressed and again
  when it is dropped, so a list read that starts and ends in between does not
  stop the drag. A project or worktree whose own read failed
  holds back only its own scope. A scope is incomplete until its directory
  is loaded: the child store manager's bootstrap state is complete (as React
  reads it), or the native list has read it, which is how NSH's sync bridge
  fills that directory's child store without a bootstrap run.
  Custom sections and the sections manager read the same folders. Archived
  sessions are filed into their project's archived folders as React does
  (`useArchivedAutoFolders`), once the global list is complete and worktree
  discovery has settled: the checkout that owns a session decides its folder.
  A project whose worktrees could not be read files nothing.
- `project-folds.ts` keeps the folded projects in the server's project list
  (`sidebarCollapsed`), as React's `useSessionProjectViewState`. This device's
  copy shows until the list arrives, and a fold made before that is replayed
  over it. Saving sends the whole list, so the server drops projects whose
  folder is gone, in React too. Projects of other machines are remembered only
  on this device. The projects store announces the snapshot one update before
  it holds the snapshot's projects, so the list is read from the store a
  microtask later: the sidebar's own ordered list is later still. A fold made
  before the first connection names the server is carried over to that server.
- `block-drag.ts` folds the projects, and for a section drag the sections too,
  while a project or section is dragged, from React's `useSidebarBlockDragStore`.
  The saved fold state does not change, so the end of the drag restores it.
- While projects sort by recent activity, `heldProjectOrder` keeps the order
  the mouse found until it leaves the list (React's `holdOrder`). A menu of the
  list counts as the list, as React's portals do. After the menu closes, the
  order waits 100 ms for the mouse to be reported over the list again. In the
  browser `onMouseEnter` comes only from a mouse, but without `pointerType`, so
  test for `"touch"` and `"pen"`, never for `"mouse"`.
- A failed save of a section or project order is not rolled back, as in React:
  the order stays on screen and the settings queue reports the failure.
- `session-actions.ts` gives session rows React's archive and delete
  (`useSessionActions`): the row's subtree from its children and the session
  lineage, then `runSessionSubtreeAction` with its toasts and Undo.
  While the children load, the row may go away or show another chat. Without a
  question the chosen chat is still removed. A question closes with its row, so
  none is asked then. Switching the server cancels both.
  `collection.ts` also saves a dragged section or a project dragged inside a
  custom section (`saveSidebarSections`), as React's scroller does on drop.
- `hidden-removals.ts` hides a chat from the active and archived lists while its archive or
  delete request runs (React's `usePendingSessionRemovalStore`), on the desktop and in the phone
  sheet. A refused request shows it again at once. After success the native list still holds the
  row until the server's event arrives, so the row stays hidden until that list drops it, at most 5 s.
- `shown-references.ts` collects the linked issues, pull requests and worktree branches of the
  sections that are open, and `useShownReferences` asks the server for their state as React's
  collection does. Without it the marks have no state and stay grey.
- `worktree-lists.ts` picks each project's worktrees. The native list shows until
  the app's own discovery (`app/worktrees/worktree-topology.ts`) has published one;
  from then on the published list wins, since it carries titles and pins and changes
  as soon as a worktree is created or deleted.
- `project-actions.ts` answers the project menu and the status rows as React's
  `SessionProjectScroller` does: Archive all, Issues and PRs, Spaces, show in the
  file manager (only when the server is this machine), folder access and trust.
- Project, group, folder and chat rows in `ui/session-project-scroller.tsx` read their
  row through an accessor (`liveRow`) and are never built again while their key stays.
  The list changes on every session update; a rebuilt row takes its open menu, its
  rename field and the pointer state with it.
- Dragging a project or section lives in `ui/sidebar-block-drags.ts`: it holds the dragged
  row where it is while the list folds, then picks the sibling whose centre is closest. Rows
  are measured again after the list changes or scrolls, not on every pointer move, which
  would freeze the page at the start of a drag. The distance counts from the press, not from
  where the responder took over. `ui/row-drag-scroll.ts` is the one loop that scrolls the
  list at its edges, for chats, projects and sections alike; it starts only once the pointer
  has moved towards that edge, as dnd-kit does in React.
- React's held project or section header paints its own background over the preview's tint,
  so `RowDragPreview` gets `tinted={false}` for them; held chats keep the tint.
- `worktree-work.tsx` draws worktree, Space and machine works as React's
  `WorktreeWorkRow`, with `useWorktreeWork`, the tracker opener and the
  project's folders; `index.tsx` mounts the New folder dialog its menu asks
  for (`requestNewFolder`). Delete worktree goes through
  `sessionEvents.requestDelete` as in React, which the shell's session dialogs
  host answers (`app/shell/session-dialogs-host.tsx`). Not wired: guest marks
  and the Shift-held variants.
- `pages.ts` lists the Pages section's built-in pages from the UI store and the
  active guests' pages (`useGuestPages`), in the stored order and without
  hidden pages.
- A machine checkout revealed from Settings (`useOnMachineCheckoutReveal`) resets the search in `index.tsx`,
  `collection.ts` expands its section and project (`useRevealMachineCheckoutInTree`), and the list scrolls to it
  (`ui/machine-checkout-scroll.ts`), on desktop and phone.
- `native-source.ts` gives a review and a saved `/btw` session the parent they
  grew out of (`session-lineage.ts`) before the rows reach the collection.
  Every child then has the same `parentID` as its siblings, so the ordinary
  sibling sort covers what React sorts separately in `sessionCollection.ts`.
  A saved `/btw` session is known only by the server's `fork` record, which
  the native row carries as JSON.
- `search.ts` runs React's sidebar search: `useSidebarConversationSearch`
  over the native, chat and archived sessions (title and content matches,
  active and archived pages, the search-in scope through `searchScopeQuery`),
  with result locations and projects, revealed sections and the status and
  total count the header shows. The scope and metadata come from
  `ported/.../sidebarConversationSearch.ts`, a copy of React's pure functions
  that leaves out `sync/session-children-window` (its top level installs the
  parent resolver); child results are dropped by the native rows' parent, not
  the windowed child-link index. `search-rows.ts` gives each result row
  React's open (`openSessionLink` after `requestReasoningReveal(null)`), age,
  excerpt and other matches (`useMessageSearch` for as long as the list
  shows); each other match's line is 16/24 px, as React's hit button sets no
  type class and takes the page's. The open_session_list shortcut focuses the search through
  `search-request.ts` and the ported `useSessionSearchEffects`.
- Every session event changes the lists without a read, as React's event
  pipeline does: `sync/session_events.rs` patches the loaded rows (title,
  agent, model, running, outcome, cost, viewed), moves them between
  directories and the active and archived lists, adds created sessions and
  removes deleted ones. One drain of the stream writes the lists once. A page
  that was read while events arrived is older than they are, so the event log
  repeats them on it before it is published. Its mark is taken before the
  child index is read: a child created after that is in neither the index nor
  a page of roots. A moved session travels with its row, because a page of
  its new directory may have been read before the move.
- The same events reach TSX (`Workspace.subscribeSessionEvents`), where
  `src/state/session-events-bridge.ts` (through `session-event-notices.ts`) gives them to React's own
  `classifyStreamPayload`, `applySessionEventsToGlobalSessions` and
  `applyGlobalSessionStatusEvents`. Row status, unread and failed marks, turn
  durations and the order by activity come from those shared stores. Events
  sent while the stream was down are lost, so each new connection reads the
  running sessions again (`buildActiveListReconcileEvents`, and the snapshot
  in `sync-bridge.ts`). opencode-kit patch `0004-session-record-timing` keeps the server's time on
  the record events, since the stores drop an event older than their record.
- Permission requests and forms travel the same way (`permission.*`, `form.*`), and so do the waiting
  pages of the control stream (`openchamber:page-waiting`, `openchamber:page-settled`). They fill
  `useGlobalBlockingRequestsStore`, which the rows' waiting badges read on the desktop and the phone;
  the host snapshot fills it after a connection. A folded row's subagents are not loaded, so
  `native-loads.ts` loads the parents of a session that waits and is not listed. A badge opens the session that asks, which may be a
  folded child, and reveals the request. `src/state/session-request-toasts.ts` shows React's toast
  for a request of a session that is not on screen and takes it away once the request is answered.
  The snapshot only adds requests, so after a lost stream `src/state/session-request-recovery.ts` reads
  the live lists of the directories that have any: one answered meanwhile loses its badge, a new one
  gets a badge and, as in React, no toast. On the web `src/host/window.ts` answers `document.hasFocus()`
  from the page's real focus, because the app runs in a blank frame that never has it and every request
  would count as off screen.
- Catalog and MCP status events take their own channel
  (`Workspace.subscribeCatalogEvents`). `src/app/catalog-events.ts` gives them to
  React's `scheduleCatalogReload` and `scheduleMcpStatusRefresh`, which read the
  shared agents, commands, skills, plugins, MCP and provider stores again. The child store
  manager it passes stays empty: no NSH page reads a directory's config from one.
  The same channel carries the progress, task name and setup of an isolated space, which go to
  `useSpacesStore` as in React's `sync-context`, and a new OpenCode version, which goes to
  `OpenCodeUpdateToast` through `src/app/opencode-update-host.ts` in both shells.
- `group-status.ts` says what an empty group shows: loading, a failure with
  Try again, or nothing, with the rules of React's `useSidebarGroupStatus`
  over the shared list's load and the native reads. A failed native read is
  also tried again on its own, after 1, 2, 4 and 10 seconds, then every 45.
  Trust pauses and workspace initialization have no source here yet.
- A native row's metadata follows the server: OpenChamber metadata lives in
  the server's own store and moves no OpenCode revision, so the native
  control-stream follower (`ext/openchamber-native/src/sync/control_sync.rs`;
  in a page it reads the stream through the browser's own `fetch`,
  `sync/page_fetch.rs`, the desktop on a blocking worker) writes the whole metadata each `openchamber:session-metadata` event carries
  into every loaded row of that session, as React's event pipeline patches its
  store; an event without a session id or an object as metadata is dropped,
  as React drops it. Each change gets a revision (`SessionMetadataChanges` in
  `sync/workspace.rs`); a session load records the revision it started at and,
  when it lands, keeps every later change over what it read, so a load never
  writes older metadata over a newer announcement. Track as in work, Mark done
  and pins reach the row and its menu without a reload, from any client, and
  the global session store takes the same changes (`src/state/session-metadata-bridge.ts`).
- Pinned sessions (`pinned-ids.ts`) are the shared pinned store's ids. A native
  session's own metadata adds a pin only while the global session list does not
  have that session: otherwise a pending unpin would lose to the old metadata.
  They lead their project's list, and sessions follow the
  shared ordering store's ranks while the sidebar shows, as in React.
- `ui/session-menu-wiring.ts` gives that menu, for the chat it was opened on, its
  turn activity, the offline computer's reason, Open in new tab, Open in mini
  chat (only when the desktop bridge has the command), the computers to move to
  and the extension actions.
- The session actions menu (`ui/session-actions-menu-items.tsx`, the sidebar
  row's and the chat header's) reads the shared stores where React's
  `SessionActionsMenuItems` reads them: lead, take over, hand to lead
  (`useProjectLeads` plus the native sidebar's active sessions), keep warm, open in side panel or run overview, custom pin
  lists, read state and AI rename; its props only override them for unit
  fixtures, which pass them so no hook needing the i18n or sync runtime
  context runs in the harness (AI rename mounts its hook only without
  `aiRenameAction`; packages/ui callbacks get `translateUi`, not `useI18n`).
  Hand to a lead resolves native leads against the same project boundary as
  React. A loaded native record takes precedence over its shared-list copy,
  so a lead visible in the sidebar can be a target before the shared list
  loads, and a stale shared copy cannot override the native record's role.
  The header's menu derives pinned and work state as React's
  `HeaderSessionActionsMenuItems` does, from the shell's placement.
  The menu builds Move to folder itself, as React's `renderFolderMenu`, from
  the placement's folder owner and the folder store; New folder files the
  session into a folder made inline on a project row, or through the New folder
  dialog `index.tsx` mounts (`requestNewFolder`) from zone rows and the header.
  `SidebarScreen` mounts the new pin list
  dialog and the lead appearance host on the shared request stores; the host
  opens unanchored (as a sheet), since the request carries no view to anchor
  to. Mini chat is not offered: the test build has no mini chat window.
- `row-bindings.ts` gives each session row what React's `SessionNodeItem`
  reads through `useSessionRowPlace`, `useSessionRowLiveState` and
  `useSessionRowWork` (one `useHook` per row, made once by the tree item), and
  the tree item's folder create and parent unfold. The place carries the folder
  authority the row menu's Move to folder needs; the work carries Track, Mark
  done and the pinned-out-of-work item. `useSessionRowContext` is not bound
  yet: the row keeps its secondary meta for project, branch and place marks.
  An open chat without a row of its own, such as a subchat under a folded
  parent, marks the parent's row (`useShowsOpenHiddenSession`; the phone list
  reads it in `mobile-session-list.tsx`).
  The global session status store follows the server's events. An open chat also marks its own subagents busy there from the active list it reads (`showRunningSubagents`), unless the store already heard of them; their later events and the active list read after a reconnect clear it. The active list can name a subagent the session list does not hold yet, often right after a page load. `reconcileActiveSessions` reads that session from the server, because without its record neither the parent's mark nor its row in the chat can be drawn, and nothing asks again. Until it knows
  a session, a row takes the native rows' busy flag (its parents
  as "subagent"), as the session switcher does (`switcher-status.ts`), and
  derives streaming, the status dot and work's streaming from it with React's
  formulas. The turn duration reads React's timing stores
  (`useSessionActivityStartedAt`, `useSessionFinishedTurnDurationMs`): a
  finished turn's recorded length shows; a running turn counts from its start
  event, or from the host status seed when it started before this page. The row's hover actions follow React's
  `resolveSessionRowActionLayout` (Track only when the row can track work,
  moved clear of end badges, meta hidden while the menu is open), with its
  actions reserve and title mask.

- A press anywhere on a session row goes through React's rules (`useSessionRowInteractions`, wired in
  `row-bindings.ts`). In selection mode it marks the chat with its child chats, and Shift marks the range from
  the last marked row. Outside it, Shift opens the chat in the side panel and Alt toggles read. The bulk bar
  reads the current list when an action runs. Archive and Delete first load children the list has not fetched,
  and the confirmation counts them.
- Pinning a chat or worktree takes it out of In work when the settings keep the two apart: `zones.ts` runs
  React's `useClosePinnedWork`, which also closes work left open by an older version.

- The space between sections is React's `sectionSpacingAfter`, passed to `SessionSidebarRows` by the scroller and the phone list: without it every section heading sits flush under the row above. A session row inside that list has React's 1 pt margin (its `[&_[data-session-row-box]]:my-px`), read from `ListedSessionRow`, since NSH has no descendant selector; outside the list it keeps 2 pt.
- `SessionSidebarRows` gives `List` a snapshot with `at` and no `spliceFrom`, not the rows array. The browser's list turns the difference of two arrays into one splice, so a pin that adds a row and moves another rebuilt every row between them, and the row whose menu was open lost the focus. A snapshot is matched by key and keeps those rows.
- A project row must not rebuild its label or icon on hover. Chrome drops the `pointermove` whose `pointerover` removed the element under the mouse, and a fast drag then stays one move behind. Read hover inside the JSX, not in a constant of the render function.
- Sticky headers use the native list's `stickyHeaderIndices`. Its cells are separate native views, so raising a view inside the Pages cell cannot put it above the Archive cell. The first visible row in the list's natural coordinates selects the one cell to pin. Keeping only that index stops the native list from pushing the header away before the next one reaches the top. An inert copy of the old header fades over the newly pinned cell for 150 ms, except under reduced motion.
- Session previews keep the native tooltip delay and reject late open requests once the row has lost hover and focus. `createHintReach` (`src/ui/hint-reach.ts`) owns their open state on desktop, so the links inside can be clicked: the preview stays while the pointer is in the gap beside the row, moves toward it, or is on it, as Base UI's `safePolygon` does. An issue badge's hint and the hints of a worktree row and a group header wait 750 ms instead. Opening a worktree redraws its row under a resting pointer, which reports a new hover, so the row's hint stays closed until the pointer has moved from the place of the press. A right click on the title of a chat or worktree focuses it, and the row asks for its hint itself when its menu closes from the keyboard: the engine gives the focus back without an event, so the native tooltip would not ask. Any other hint that opens closes the one left waiting. The row's action buttons are `apart`, as in React's own provider for them: crossing a button on the way to the preview neither opens its hint at once nor closes the preview.

## Unchanged data keeps its objects

Session lists, git facts and saved drafts are read again and again, mostly with the same content.
The list recomputes every session row when it gets a new object, so what feeds it hands out the
previous object while the content is the same: `nativeSidebarLists` per session and per list, and the
memos in `collection.ts` and `zones.ts` through `sameData` (`state/same-data.ts`) or `shallow`.
React does this for the session list in `useStructurallyStableSessions`. `sameData` compares functions
by identity, so an object with a new callback counts as changed.
`useSessionGrouping` stays outside this rule: its builder reads the children, ranks and branches through
refs and keeps its identity when they change. Its new result object is what makes the groups run again.

## Unadmitted modules used

- `components/session/sidebar/folders/useArchivedAutoFolders.ts`
- `components/session/sidebar/list/timelineEntries.ts`
- `components/session/sidebar/utils.tsx`
- `lib/worktrees/worktreeRemovalState.ts`
- `stores/useSessionDraftsStore.ts`
- `components/session/sidebar/list/useSidebarRemoteWorks.ts`
- `components/session/sidebar/sections/useSidebarLiveFacts.ts`
- `lib/multirun/runs.ts`
- `components/session/sidebar/list/useMachineProjects.ts`, `hooks/useMachines.ts`, `hooks/useReportedMachineSession.ts` (other computers)
- `components/session/sidebar/folders/sessionFolderDrop.ts`
- `components/session/sidebar/sessions/sessionFolderIdentity.ts`
- `stores/useSessionFoldersStore.ts`
- `hooks/useGuestSurfaces.ts`
- `lib/runtime-url.ts`
- `components/session/sidebar/list/projectSort.ts`
- `components/session/sidebar/sessionSidebarRowModel.ts`
- `components/session/sidebar/sessionSidebarVirtualization.ts`
- `components/session/sidebar/sessions/sessionOwnership.ts`
- `components/session/sidebar/recent/sessionLocation.ts`
- `components/session/sidebar/sections/sectionActions.ts`
- `components/session/sidebar/sections/workFacts.ts`
- `components/session/sidebar/works/sidebarWorks.ts`
- `lib/pinnedInWork.ts`
- `lib/utils.ts`
- `lib/sessionPins.ts`
- `stores/useEnterprisePolicyStore.ts`
- `stores/useSessionDisplayStore.ts`
- `stores/useSessionPinnedStore.ts`
- `sync/notification-store.ts`
- `sync/session-ordering.ts`
- `sync/session-unread.ts`
- `components/session/sidebar/sessions/sessionSubtreeActions.ts`
- `stores/childSessionsWindow.ts`
- `lib/i18n/useI18n.ts`
- `components/session/sidebar/works/useWorktreeWork.ts`
- `components/session/sidebar/sessions/useZoneProjectNames.ts`
- `components/session/sidebar/folders/newFolderRequest.ts`
- `components/sourceBoard/openTrackerItem.ts`
- `components/sourceBoard/useOutsideRepository.ts` (reference hints, through `src/ui/sidebar-ref-links.tsx`)
- `components/session/sidebar/useSidebarConversationSearch.ts`
- `hooks/useConversationSearch.ts`
- `hooks/useMessageSearch.ts`
- `lib/messageSearch.ts`
- `components/search/searchScopes.ts`
- `lib/router/openSessionFromRoute.ts`
- `components/chat/search/reasoningReveal.ts`
- `sync/lead-avatar-picks.ts`, `sync/session-lead.ts` (lead appearance host)
- Session actions menu: `components/session/sessionReadActions.ts`,
  `components/session/sessionSidePanel.ts`,
  `components/session/useSessionAiRenameAction.ts`,
  `components/session/sidebar/sessions/useProjectLeads.ts`,
  `components/session/sidebar/sessions/sessionMenuPlacement.ts`,
  `components/session/sidebar/sessions/sessionWorkToggle.ts`,
  `lib/chatDirectories.ts`, `lib/i18n/useI18n.ts`, `lib/locations/traits.ts`,
  `lib/multirun/useMultiRuns.ts`, `stores/useSessionWarmingStore.ts`,
  `sync/session-pins.ts`, `sync/session-take-over.ts`,
  `components/session/sidebar/list/machineProjects.ts` (folder menu scopes)
- Row bindings (`row-bindings.ts`):
  `components/session/sidebar/sessions/useSessionRowPlace.ts`,
  `components/session/sidebar/sessions/useSessionRowLiveState.ts`,
  `components/session/sidebar/sessions/useSessionRowWork.ts`,
  `sync/viewport-store.ts`, `sync/session-turn-duration.ts`,
  `sync/session-activity-timing.ts`,
  `components/session/sidebar/sessions/sessionRowLayout.ts`,
  `lib/worktrees/sessionWorktreeMove.ts`

## Hot-path reaches

- `folders.ts` → `sync/sync-runtime-context.ts` (admitted) → `sync/child-store.ts` → `sync/eviction.ts`, and →
  `sync/session-message-loader.ts` → `sync/optimistic.ts`, `sync/message-ordering.ts`, `sync/session-cache.ts`
  (folder authority reads the child store manager's bootstrap state).
- `zones.ts` → `sections/useSidebarLiveFacts.ts` → `lib/openchamberEvents.ts` → `stores/messageQueueStore.ts` → … →
  `sync/optimistic.ts` (custom sections' live facts).
- `header.tsx` → `sync/notification-store.ts` → `lib/nativeNotifications.ts` → … →
  `components/chat/lib/timelineRoles.ts` → `sync/optimistic.ts` (Mark all as read).
- `pages.ts` → `hooks/useGuestSurfaces.ts` → `lib/guests/actions.ts` → `lib/messages/contextParts.ts` → … →
  `sync/optimistic.ts` (guest pages).
- `session-actions.ts` → `sessions/sessionSubtreeActions.ts` → `sync/session-children-window.ts` → `sync/session-actions.ts` →
  `sync/optimistic.ts`, `sync/session-cache.ts`, `sync/message-ordering.ts`, and → `stores/globalSessions.ts` → `sync/sanitize.ts`,
  and → `list/sessionCollection.ts` → `sync/sync-context.tsx` → `sync/event-reducer.ts`, `sync/child-store.ts` (archive and delete).
- `worktree-work.tsx` → `works/useWorktreeWork.ts` → `works/workActions.ts` → `sync/session-actions.ts` → the same sync modules,
  and `sourceBoard/openTrackerItem.ts` → `hooks/useEffectiveDirectory.ts` → `sync/sync-context.tsx` (work rows).
