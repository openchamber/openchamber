# App shell

`AppShell({ sidebar, renderSidebar, center, contextPanel, renderContextPanel, testID })` is the app frame (`renderSidebar` gets the top bar's list controls slot, as React's MainLayout mounts SidebarTopBar over SessionSidebar): the `TitlebarLeftControls` unit, the `Sidebar` unit around the `sidebar` slot, the `Header` unit, the `center` slot, the context panel and the `ContextPanelRail` unit. The header's session switcher rows come from the session switcher screen's `headerSessionSwitcherSources()`. The shell reads app state through the same stores and hooks as React and calls the same store actions.

`MainLayout` is not mounted: its children are fixed (ChatView, ContextPanel, SessionSidebar), and the shell takes them as slots. The frame repeats MainLayout's structure: the shell colour (`oc-shell`) holds the sidebar, header and rail, and the chat and the panels lie on it as rounded cards. `ChatFrame` holds the chat, the status column and `ThemeBackdrop`, which draws in window coordinates as React's fixed background does. A closed right or bottom zone keeps React's 0.375 or 0.5 rem gap (`closedZoneSize`).

The sidebar opens and closes on React's panel spring (`src/ui/motion/panel-spring.ts`, whose duration follows the distance its edge travels). `FADE_START_RADIANS` and `FADE_END_RADIANS` are where that spring has 15% and 0.15% of its way left. A closing pane stays opaque until the first and fades to the second, as React's `panelOpacity` does, and an opening one is opaque at once. While closed, its content is `hidden`: laid out but invisible, it re-laid the session list on every change and cost about a quarter more main thread time during an answer. So opening shows the content first and moves the edge a frame later, or the content would grow from no size with it. With reduced motion the edge moves at once and an opening pane fades in over 150 ms.

While the sidebar is closed, a mouse resting within 18 px of the window's edge shows it over the content (`sidebar-peek.ts` feeds `useSidebarPeek`). On the web the mouse is read from the page's own `pointermove`: an `onMouseMove` on the shell makes the engine read layout on every move. A key binding that passes the key on still hides older bindings from it, so Escape comes through the shortcut bridge (`onUnclaimedEscape`), and through a binding made before every other one when the bridge binds no Escape.

`shell-state.ts` holds the derivations Header.tsx computes inline:

- `openDirectory` is Header.tsx's: the session's worktree, its directory, or the draft's directory (`panelContentDirectory` with `useDraftRemoteTarget`, so a draft bound for a space shows its directory once the space is ready).
- `worktreeBranch` is `currentBranchLabel`: the open directory's live Git branch (what `useGitBranchLabel` reads from `useGitStore`), then the session's worktree branch, then the worktree catalog's.
- The rail's count of changed files is `useRailChangedFiles` (`rail-changed-files.ts`). It reads the folder and whether the Work status card shows in one hook. Read apart, the card's flag changes before the folder does, and the rail asks Git about a draft's folder that is being deleted.
- `chatContext` is `isChatContext`: a draft's target, or `isChatDirectoryForHome` for a session with the directory store's home.
- `hasLocationMark` is the space or machine half of `showHeaderMetaRow`.
- `activeSurface` is `activeSurfaceHeader`: the open surface page the header titles, in Header.tsx's order.
- `effectiveDirectory` is the store-only part of `useEffectiveDirectory()` the session switcher screen reads.

The SDK's global sessions are not loaded in NSH until a switcher asks; the sidebar's native session list is, so the header falls back to it for the session label and for the record used by the actions menu.

The header's Archive and Delete are Header.tsx's `runHeaderRetentionAction`: the session goes with its subtree (`collectSessionSubtreeIds`, archived children too when deleting), and a successful archive offers `undoArchive`, which reopens the session when it was the open one. The Header unit shows the toasts.

`session-dialogs-host.tsx` (`SessionDialogsHost`, mounted once in the shell) is React's `SessionDialogs` for deletion: it answers `sessionEvents.requestDelete` (the archive page's Delete, a worktree row's Delete worktree), deletes at once when `showDeletionDialog` is off for sessions, removes a worktree without asking when `skipDialogIfSafe` and its status allow, and otherwise feeds the `SessionDialogs` unit the worktree summaries, the uncommitted-changes check, whether the branch can go, whether its remote is known and how many sessions could be kept. Confirming runs React's deletes and worktree removal with the same toasts, including the teardown-failure retry. The directory explorer part stays with `AppRoot`, which already answers directory requests.

The `center` slot sits in MainLayout's `main` region with the surface pages over it, as MainLayout mounts them: the run overview (the multirun screen), scheduled tasks, archive, integrations catalog, usage, source board, overview, worktrees, spaces, and a guest page's cover. While one is open the chat stays mounted and hidden, `rightSlot.setChatCovered` says so, and the header titles the page with its back button (`activeSurface` in `shell-state.ts`, Header.tsx's `activeSurfaceHeader`). Selecting a session or opening a draft closes them. The `center` slot sits under a `KeepAliveVisible` provider that is false while a page covers the chat or Settings is open, MainLayout's `active={!isSettingsDialogOpen && !isSurfacePageOpen}`: the composer then blurs and its Enter, Mod+Enter and suggestion keys stop, so a hidden draft cannot be sent. A nested `KeepAlive` keeps an outer hidden state. Each page mounts only while it is open; the source board stays mounted, hidden, once it has opened, as SourceBoardView.tsx keeps its state. The pages mount as the shell's units, each reading what it reads itself; the spaces page gets `useSpacesJourneyRead` as SpacesView.tsx does, and `overview.tsx` (`OverviewHost`) gives the overview page what OverviewView.tsx's `OverviewPage` reads: `useOverviewData`, `useOverviewReviewRequests`, the received pages waiting for an answer, the triggered runs asking you, the blocking requests' titles, and its actions (`markOverviewSessionsDone` after `settleRunningOperatorChildren`, `removeOverviewWorktree`, `useOpenTrackerItem`, `useOpenReceivedPage`, `revealPanelQuestion`). Done on a session with running operator children asks first (see App questions).

The header's tabs read their live marks and run their actions through `ui/session-tab-wiring.ts`: turn activity, questions, unread, AI rename and project mark, Shift-click to the side panel, Alt-click to toggle read. Props passed to `SessionTabsStrip` override them for fixtures.

`machine-work-host.tsx` (`MachineWorkHost`, mounted in the desktop and the mobile shell) shows the Use project on a computer and Move session to a computer dialogs from React's `machineWorkDialogState`, with React's own requests.

Keyboard shortcuts: the shell mounts the shortcut bridge (`host/shortcut-bridge.ts`) off phones, so the commands packages/ui code registers (`useKeybind`) answer their keys, runs MainLayout's `usePaletteShortcuts`, and has the header register rename and archive (`registryShortcuts`). Off phones it also mounts `GlobalShortcuts` (`global-shortcuts.ts`), the application shortcuts React's `useKeyboardShortcuts` registers, each running React's handler on the shared stores (the Command Palette, the keyboard shortcuts dialog (`app/help`, mounted by the app root), the Conversation Timeline, the source board, the prompt navigator panel, the session list, which focuses the sidebar search through `app/sidebar/search-request.ts`, Settings, sidebar, new session, worktree and lead drafts, session tabs and history, theme, terminal, context panel expand, model selector, thinking variant, favorite models, composer focus); the bridge gives them their effective combos. The ones NSH has no behavior for yet are listed with the reason in `HELD_GLOBAL_SHORTCUTS`, and `abort_run` and `search_prompt_history` stay with the composer (`GLOBAL_SHORTCUTS_OWNED_ELSEWHERE`; the history search is bound in `app/composer/prompt-history.ts` while the composer has the focus).

The header's session menu gets a real placement (`session-menu-placement.ts`): React's `resolveSessionMenuPlacement` over the projects store, the native lists' worktrees and sessions together with the global active sessions, the native OpenCode projects (the sidebar's authoritative projects) and `useSidebarSpaces`. Its `ownsWork` gates Track as in work and Mark done, and its `projectId` the Hand to lead targets, as in React. A Header mounted without it (MainLayout) offers no work items, so it never writes work state where React would not.

The context panel rail's directory is `useEffectiveDirectory()`, as ContextPanelRail.tsx reads it, and its Workflows icon follows React's `useWorkflowsSurfaceShown`: shown when the UI store's workflow feature is available and there is a directory. `unavailable-pull-panel.ts` closes the pull request panel when no code host account is connected and no linked item is open, as ContextPanelRail.tsx does. `unavailable-browser-tabs.ts` closes Browser tabs left in the profile where the Browser panel does not work. The Git dot uses React's background `useProjectRepositories` and counts the same rows as the Git panel. It stops reading while the Work Status card shows or Git is hidden from the rail. The native desktop app passes an open-in-window action to the rail and to the panel header's window buttons, as React's `ContextZoneWindowButtons` takes it from `useContextPanelDetach`: the docked header offers it on every zone, and the detached window's own header does not, since its panels are already in that window. NSH renders the second window in the main window's engine, so both read the same runtime, effective directory, session and panel stores. Only the detached window renders the zones while it is open. The main window keeps the chat, work status and a rail for showing or returning the panel. Returning or closing the window puts the current zones and tabs back beside the chat. The panel closes when the main shell unmounts or switches runtime. Browser and phone builds do not get a native window action.

Extensions: the shell runs React's `GuestScopeSync` (`guest-scope.ts`, also mounted by the mobile shell): `useGuestScopeSync` publishes the guest scope from the effective directory and the current session, a machine's project included, and `useMachineGuestsSync` reads the list of the machine in scope. The rail gets `useGuestSurfaces`, as ContextPanelRail.tsx reads it: this computer's active extensions with a panel, then the in-scope machine's, each named by the catalog. A panel's body is the guest host's `GuestPane` (`app/guests`) or `MachineGuestPane` (`app/guests/machine-guest-pane`), chosen by mode in `ui/guest-mode-pane.tsx`, the only consumer file that imports the host; titles stay with the catalog and closing with the shell.

The header's usage ring (`HeaderContextUsage`) gets its reading from the work status card the center makes (`workStatusContextUsage`, `src/app/chat/work-status-card.tsx`) and its directory from `useEffectiveDirectory()`, as the header reads `useCurrentContextReading` there.

The shell resolves the action owner from the open folder, its worktree or space, then the active project. Managed Chats and a space draft that is still preparing have no runner. On the desktop layout, the header and keyboard dialog share one runner for the runtime, project, and execution folder. Project Actions settings publish their existing update event; the runner reloads that project's action list. The selected action uses React's existing storage key, scoped by runtime and project.

### Why the runner follows terminal authority off the terminal pane

An action can run while the terminal is closed. The runner reconciles its directories against the server when the native terminal revision changes, uses the same terminal API and tabs as the terminal pane, and guards output, stop and preview callbacks by execution ID. Its scope owns its stream subscriptions and timers; dropping the scope leaves the server process and shared tab intact. Starting a shared action reads the current setup before asking for trust.

`account-consent-host.tsx` (`AccountConsentHost`) is React's `AccountConsentPrompt` from WindowLayout: another machine asks to sign this computer in to its account, and the window lets a person allow or decline it on any screen of the main window. `useAccountConsentRequest` reads the waiting requests at start and on every account-consent event. The detached panel window and the mobile shell do not mount it, as in React.

The shell mounts one shared setup trust dialog for both drafts and open sessions, so a request can still be answered when the composer changes. The mobile shell mounts its own sheet. A selected SSH forward is read through the NSH desktop bridge, which is present only in the native desktop window.

`TerminalView` (`src/ui/terminal-view.tsx`) builds its screen again only when its mode changes, and keeps one viewport per tab. A viewport built anew fits again and a fit asks for a session, so rebuilding on every model change repeated a failed create without end and hid its error.

The web build reads terminal output as the desktop app does: `Routes.terminalSocket` opens the page's own WebSocket to the connected server, so the terminal pane, the runner and preview discovery all follow the live stream there.

The row holding the chat and context panel excludes the sidebar and rail. Its `onLayout` gives `renderContextPanel` a live width accessor for panel sizing. The chat area inside it, React's `[data-chat-area]`, holds the chat and the right zone without the left one and publishes `chatAreaWidth` for the work status card. Until the zones' code has loaded, `deferred-context-panels.tsx` holds each zone's place with the saved sizes and leaves only the closed zone's gap if the code cannot be loaded. The rail's place is held the same way, so the chat does not move when either arrives. The Session card's column needs the chat area's width, which layout reports a few frames after the first one, so until then the shell derives `chatAreaWidth` from the window, the sidebar and the rail. With a zone open on the left it waits for the layout. The Session card's column (`work-status-column.tsx`) belongs to the chat, as in React's chat frame: it stands beside the chat above the bottom zone, which runs under it, and it exists before the zones' code loads. It has no size of its own: the panel in it opens and closes its width with React's panel spring. It takes no width while the right zone is open without room beside it, or while a page covers the chat. A side zone sizes itself in the row minus the other side's saved width, or minus the card's column when the right zone is closed (`other-side-zone.ts`, React's `otherSideReserved`), so an expanded zone never pushes the other one or the chat off the screen. The held place uses the same rule. In a row too narrow for both minimums, React draws a dragged zone below 320 until the next change although it saves 320; NSH keeps it at 320 during the drag and after. Measuring the row keeps the width current when the window or sidebar changes size.

Some screens load their code when they first open (`app/load-surface.ts`). When that load fails, the screen closes, React's notice with Reload appears (`usePartLoadFailedNotice`) and the next open tries again. React's recovery looks for the browser's import error. On the web the engine fetches the modules a chunk needs, its errors have other words, and they come from the page around the app, whose `Error` is another class, so `loadSurface` goes by their message and passes on the error React knows. A server that answers a missing `.wasm` with a page gives a WebAssembly `CompileError`, which counts too.

The Git, Diff, Walkthrough and Files panes, the note editor and a saved plan load the same way (`testbuild/panel-surfaces.ts`), as in React's `ContextSurfacePanes`. A panel's tab stays mounted while it is closed, so after a failed load of one of the four panes only the notice's Reload tries again. The terminal's code comes with the panel, as in React, so a terminal opens after the connection to the server is lost. A pane can mount while another tab is shown, so `useInContextPanelHeader` returns an accessor: read once, it would keep the pane's toolbar in the layout of that moment.

The context panels, the session switcher and the dialogs load with the page instead of on their first open. After a failed load, opening the command palette, Help, About or Add project loads the dialogs again; the panels, the switcher and the other dialogs of that chunk (the trust question, Save as snippet, the space dialogs) stay away until a reload, which the notice asks for. A phone app has no reload yet, so it gets no notice.

Pages over the chat and the project actions dialog load their code the first time they open (`app/lazy-screen.tsx`), as React's `OnDemand` does. On the web an app chunk brings along the engine modules its components need, and the page loads them all before the chunk runs. A static import of one of these pages from the shell therefore adds its modules to every start. A second open shows the page at once. When a load fails, the page closes so the chat comes back, React's notice with Reload appears (`usePartLoadFailedNotice`), and the next open tries again.

The shell runs React's `watchZoneFit` (`components/layout/zoneFitWatch.ts`, what `ZoneFitArbiter` mounts) for the open folder with that row's width. Opening a zone that does not fit folds the session sidebar first, then displaces the other side zone; closing it gives them back, and a sidebar the user opened by hand stays. A detached panel window does not run it. Extension panes count as open while their zone is displaced (`isZoneDisplaced`), so a zone that steps aside for another does not tell its extension it was closed.

### Why the detached window uses the same panel layout state

Desktop NSH renders both windows in one engine, so switching which window draws the zones keeps selections and tab updates live without copying or merging state. The windows use the same zone placement and sizes. If nothing is in the bottom zone, the panel window uses its center for an open side zone without changing the stored placement. NSH restores the native window's bounds by window id. A profile-local marker holds the runtime key while the panel is detached, so startup on that runtime reopens it after the shared UI store has loaded. The desktop app restores the last active chat through the shared session restore path when it reopens a panel. Returning the panel, pressing its native close button or switching runtime clears the marker. App quit keeps it and flushes pending tab writes to the shared UI store.

NSH web loads the same app with `?contextWindow=<owner id>` in a browser popup and mounts `ContextWindowFrame`. The QuickJS realms do not share stores. The WASM host opens the popup synchronously on the button press and relays a same-origin, owner-scoped `BroadcastChannel`. The owner sends the visible zones and current selection, queues panel actions until the popup acknowledges, and takes back the last layout reported by the popup. A runtime change retires the old pairing. The URL contains only the owner id; the popup connects through the normal web bootstrap and applies follow state only for its own runtime identity. Native desktop keeps its window adapter. Phone layouts hide the control. Existing React web, Electron, VS Code and Capacitor entry points are unchanged.

The detached window uses the same comment providers and composer address as the chat. Terminal selections and comments use the shared inline draft store. Add to Chat on an opened received page writes a removable reference to the chat's linked draft store, and the native composer delivers it as a shared-page context part on send. A focus request raises the main window only if the panel still has focus.

The shell mounts `ContextWindowFrame`, not `ContextWindowLayout`. The second adds fallback panels for the unit pages and imports every context panel, so using it here puts the editor, terminal, diff and files code into the first load.

## Stats

`UsageStatsView` is the live Stats page in the desktop, web and phone shells. It reads the same range, report, tool counts, activity tokens and saved history as React through the shared stores and OpenCode client. The project picker follows sidebar order. Its selection belongs to the open page; the date range and the last custom dates survive closing it. History matches a selected directory against the current runtime's OpenCode project ID.

### Why the Stats unit takes data from a separate binding

`UsageStatsContent` takes the current report and actions so the fixture can draw success and failure without a connection. The live view owns the effects; both shells open the same view, and a failed read stays an error or retains the last report on refresh.

## Issues and PRs

The NSH desktop host keeps the board mounted after its first open and uses React's repository and tracker readers, project mapping, and reference and mutation helpers. The web test-build shell uses the same host. The NSH mobile shell mounts it in the phone layout while its full-screen board is open. The React web, Electron, VS Code, hosted mobile, and Capacitor entry points are unchanged.

The board starts from the project chosen in its picker, then the active project, then the first one, on desktop and phone alike. Its repositories are searched from the project's folder, so a chat in a worktree or a nested repository does not narrow them. Opening a chat makes its project active. Phone omits the controls that open PR comparisons in the desktop panel because its workspace cannot display those requests.

### Why the body has its own keyed hook host

React remounts `SourceBoardBody` when the repository directory, All repositories mode, tracker provider, or tracker container changes. The NSH host keys the reference browser and pinned state the same way as the rendered body, while leaving the outer board mounted so it can restore search focus and keep the saved split width. The React hook consumes pending focus and keeps the pinned item in the result set; the standalone view's tracker focus callbacks are used by the fixture instead.

On phone, opening the board starts the provider catalog read if the registry is idle or holds a stale list. A repository binding can supply the board tabs before the catalog arrives, but the reference reader waits for the catalog before issuing list requests.

The view keys its discovery and active branches so the active body mounts when the host first publishes a reader. Within the active branch, changes to the browser result keep the body mounted for the same scope.

### Why the assignee editor reads before showing its pencil

An issue can have known assignees while its host does not support listing eligible replacements. The scoped assignee read distinguishes that refusal from a retryable failure before showing the pencil. It cannot override the provider feature, linked-item or write-access gates. The picker refreshes choices when opened.

### Why worktree data follows the dialog request

A tracker item can start in its mapped project or an override. The worktree adapter reads branches and repository authority from the request's project and opens a draft at the resulting worktree path. It checks fork checkout trust through the same runtime API before proceeding. The composer reference handoff and the Changes and Walkthrough requests write the same stores as React; their NSH consumers are not wired yet.

## Title bar

`src/host/title-bar.ts` owns the window's title bar: the window attributes `App.tsx` gives its `<Window>`, the insets and height the header, the sidebar top bar and the left controls read (`currentTitleBar`), and whether a press on them drags the window (`windowDragEnabled`, off while a dialog or a menu is open). `title-bar-layout.ts` beside it holds Header.tsx's and early-startup.mjs's numbers as a pure function. The shell passes them down; the header unit keeps the browser's 40 pt row without them.

- macOS hides the system bar and keeps the window buttons, at Electron's `trafficLightPosition`: the same point, the close button's top left corner from the window's. The bar's `height` is the header's, so the buttons' container reaches down to them.
- Windows and Linux without a native frame use `WindowsWindowControls`. `AppShell` integrates the buttons in its header; the window's shared wrapper supplies a draggable bar with the same buttons on every other screen. The wrapper also supplies `WindowResizeEdges` on Linux. Windows resizes a frameless window itself.
- Before the chat only the title bar strip drags and zooms the window, except on the chooser, which React drags by its whole body (`startScreenDrag`). On macOS the engine drags the hidden bar where no view sets `windowDrag`, so a full-window screen leaves the prop out. `false` would turn the strip off too.
- A control inside a drag region needs `windowDrag: false` only when it takes no press (the title, a draft's tab): a view with a press handler is excluded already.
- The window buttons' side is physical: in a right-to-left interface the 88 pt go to the header's end.

### Why the attributes are in both nsh.json and `<Window>`

The first window merges `nsh.json`'s `"window"` under its own props before it opens, so the bar is hidden from the first frame either way. The macOS version and the platform are known only at run time, so the props carry the right values; `nsh.json` covers a window that opens without them. `<Window>`'s `titleBar` replaces the whole object, never one field.

### Why 88 pt comes back in full screen while the buttons show

Where the menu bar stays above a full screen window, NSH fades the buttons into the app's own bar while the pointer is at the top, and AppKit's bar would cover the header there in Electron. `titleBar().left` is above 0 only while they show, so the header makes room instead of sitting under them.

### Where Linux reads its frame setting

At startup NSH reads `desktopLinuxNativeFrame` from the same local `settings.json` it uses to find the local server. The window is frameless unless the file sets the value to `true`. The connected server does not control the frame.

### Why Linux uses window refs in the app menu

NSH 0.9.0 sends the Minimize, Zoom, and Full Screen menu roles to its hidden host window on Linux. Those items call the visible window's ref on Linux. macOS keeps the native roles.

## App questions

`app-questions.tsx` shows the two questions any screen can raise: whether to trust a folder's OpenCode configuration (`lib/opencodeTrust`) and what to do with running operator children when their session is marked done (`sync/operator-children-done`). `AppRoot` and the phone's `MobileShell` each mount it once, as React's App does. Whoever asks waits for the answer, so a question nobody shows would hold that action for good. Stop is the store's own: it aborts through session-actions, whose action refs `state/native-session-actions.ts` sets.

## Unadmitted modules used

Imported through `@/` as React does, for the admission sweep:

- `components/layout/rightSlot`
- `components/session/sidebar/sessions/sessionSubtreeActions`
- `components/session/spaces/spaceFailureText`
- `components/session/sidebar/sessions/sessionMenuPlacement` (`session-menu-placement.ts`)
- Overview (`overview.tsx`): `sync/global-session-status`, `components/overview/useOverviewData`, `components/overview/overviewActions`, `components/chat/sharePages/received/openReceivedPage`, `components/chat/sharePages/received/receivedPagesStore`, `components/session/sidebar/utils`, `components/sourceBoard/openTrackerItem`, `lib/overview/overviewModel`, `lib/workflows/panel`, `lib/workflows/triggered`, `lib/worktrees/worktreeManager`, `sync/global-blocking-requests`, `sync/operator-children-done`
- Global shortcuts (`global-shortcuts.ts`): `components/chat/composer/editor/dom`, `lib/cycleThinkingVariant`, `lib/sessionNavigationHistory`, `lib/sessionTabs`, `lib/spaces/space-model-offer`, `lib/workspace/toggleExpandedZone`, `lib/worktreeSessionCreator`, `sync/selection-store`, `sync/session-lead`
- `hooks/useEffectiveDirectory`
- Issues and PRs (`source-board*.ts` and `source-board*.tsx`): `components/references` readers and draft helpers, `components/review/useChangeRequestReview`, `components/sourceBoard` actions and repository discovery, the tracker and source-control registries and stores, and worktree setup and checkout helpers. The live label filter uses `components/references/useRepositoryLabelReader`. The test-build import gate reports their outstanding admissions.
- `hooks/usePaletteShortcuts`
- `hooks/useKeybind` (through the header unit)
- `lib/chatDirectories`
- `lib/i18n/useI18n`
- `lib/locations/location`
- `lib/locations/useDraftRemoteTarget`
- `lib/multirun/useMultiRuns`
- `lib/shortcuts/bindings`
- `lib/spaces/spaces-store`
- `stores/useDirectoryStore`
- `stores/useGitStore`
- `sync/use-session-ai-rename`

Two of them reach React's hot sync path, which check-imports also reports: `lib/multirun/useMultiRuns` (through `sync/session-event-router` and `sync/sync-context`) and `sync/use-session-ai-rename` (through `sync/session-actions`).
