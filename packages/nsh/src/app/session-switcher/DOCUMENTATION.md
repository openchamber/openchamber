# Session switcher and command palette screen

`SessionSwitcher({ open, onClose, onSelectSession, children, mobile, scopeProjectId, native, anchorRef, testID })` mounts `MobileSessionSwitcher` on a phone (`mobile`, by default the UI store's `isMobile`) and `SessionSwitcherDropdown` on a desktop, around the trigger passed as `children`. `CommandPalette({ open, onClose, native })` mounts the `CommandPalette` unit. `native` is the native session and Git lists; without it each screen reads `Workspace` once per mount, as the sidebar screen does.

Open state:

- Mobile: `open` drives the dialog and `onClose` is called on Escape and after a pick, as React's `MobileHeader` keeps it in local state.
- Desktop: the dropdown's open state is the UI store's `isSessionDropdownOpen`, as in React. A given `open` is written to the store, and `onClose` is called when the store flag goes from open to closed. Without `children` the desktop switcher renders nothing: the header unit already mounts its own dropdown, and `headerSessionSwitcherSources()` (`sessionSwitcherSources` gated on the store's `isSessionDropdownOpen`) is what the app shell passes there as `sessionSwitcherSources`.
- `onSelectSession(id)` is called when the current session in the session UI store changes while the switcher is open. The units select through `setCurrentSession` and close in the same press, so that change is the user's pick. A session whose directory needs admission first is selected after an asynchronous check and is not reported.
- The mobile dialog refreshes the global sessions with `refreshGlobalSessionsWhenShown` and React's `GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS` (`hooks/useGlobalSessionsPolling`). The desktop dropdown refreshes on its own.
- The palette's open state defaults to the UI store's `isCommandPaletteOpen`; closing it writes the store and calls `onClose`.

`sessionSwitcherSources({ enabled, scopeProjectId?, native, currentSessionId? })` builds the dropdown's list; `currentSessionId` is a window's own session (the mini chat), by default the session UI store's. `switcherNative(given)` is the native lists, read from `Workspace` once when not given.

`switcher-items.ts` is React's `useSwitcherItems` as plain functions. packages/ui modules it imports that are not admitted are replaced:

- Ordering (`sync/session-ordering`): pins are ignored, as both React callers do, and live ranks are not available, so every session falls back to its baseline, the activity time (`idle`, else `updated`, else `created`).
- Admission (`sync/session-admission-rule`): a chat directory or one a project or its worktree holds (`lib/sessionProjectResolution`). Remote upstreams and space archives are not admitted.
- Project match (`sidebar/utils`, spaces store): the worktree index, then the longest project root holding the directory. Spaces are not matched.
- Branch (`useGitAllBranches`): the native Git snapshot of the session's directory, then the registered worktree's branch.
- Unread (`sync/session-unread`) and the compact age label (`sidebar/utils`) are the same rules over the global sessions store.

`switcher-status.ts` derives turn activity from the native session rows: a busy row is `running`, and its ancestors are `subagent`. The phone rows add React's own reads, one `useHook` per row: `useSessionTurnActivity` (`sync/global-session-status`, for workflow, background shell, image, pull request and extension waits) wins when it has an activity, the native one otherwise (nothing in the test build feeds `useGlobalSessionStatusStore` yet), and `useHasSessionTurnDuration` (`sync/session-turn-duration`) decides whether the row shows the activity duration instead of the age. The phone switcher is a tablet popover when React's `useTabletLayout` (`lib/device`, over the NSH window shim) says so, at the `anchorRef` the owner passes.

`palette.ts` builds the palette's local groups: open file tabs of the effective directory, sessions (recent without a query, ranked by `rankConversationMetadata` with one), archived sessions, commands, settings pages and projects. Commands are the ones whose action works in the test build, in React's order, and run React's own actions from `lib/paletteCommands` where React does: new session, quick worktree (`lib/worktreeSessionCreator`), new worktree dialog, new lead (`sync/session-lead`), add project (the app root answers `sessionEvents` with the directory explorer), sidebar or mobile switcher, terminal, context usage, reasoning traces, OpenCode status (`lib/openCodeStatus`), settings, overview, source board, pin session, copy session id, copy session link (`ui/session-menu-actions`, as in a chat's menu: the app's frame in a browser has no address of its own), archive, notes, todos and restart OpenCode (`lib/restartOpenCode`). Terminal, context usage, notes, todos and pin act on `useDirectoryStore.currentDirectory`, as React's do; `setCurrentSession` keeps it on the open session's directory. A command with a shortcut action shows its combo, or React's untranslated `Unassigned` when it has none. Commands that need modules not admitted are left out rather than shown without an action. Settings pages are React's `SETTINGS_PAGE_METADATA` without home, kept by each page's `isAvailable` over `useSettingsRuntimeContext` (run through `useHook`, desktop unless the idiom is phone or pad, as the settings screen does), matched on the title, the English title, the group and the keywords, and drawn with the page's nav icon (MCP's own mark for MCP). Opening an archived session goes through React's `openSessionLink`; a file (open or found) is checked with React's `validateContextFileOpen` over the registered runtime files API and opens only when it passes, otherwise `toastContextFileOpenFailure` says why. The palette closes on the pick, where React's stays open until the check passes. File search is the palette's `search`: `useFileSearchStore.searchFiles` in the effective directory (files only, nested worktrees left out), ranked by `scoreCommandPaletteFiles` as React ranks them; a failed search gives no file rows, as in React. Message search is `palette-messages.tsx`: the palette reports its query and view (`onQueryChange`, `onModeChange`), and React's `useMessageSearch` runs through `useHook` twice, for all messages and for archived ones, on the query debounced by 200 ms, 3 hits each in the main view and 30 in the messages view, while the palette is open and the UI store's `messageSearchEnabled` is on. Hits are kept as React keeps them (archived marked from the global sessions, the archived answer used only when every hit in it is archived) with the same directory rule as the session rows. The unit gets `messages`: load more for each list, whether Show all applies, and the status line React shows (too short, searching, error, failed, unsupported after `readMessageSearchStatus`, the backfill progress, and no results in the messages view). A hit opens through `openSessionLink` with its message, after `requestReasoningReveal(null)`.

`OpenCodeStatus()` is React's `OpenCodeStatusDialog` (MainLayout mounts it there; here the palette container mounts it beside the palette): the UI store's `isOpenCodeStatusDialogOpen` and `openCodeStatusText`, copy through the native clipboard, and the heap snapshot written by `opencodeClient.writeHeapSnapshot` with its path copied (no reveal: the unit shows Copy path when not desktop-local). Download has no action: React saves through a browser Blob link and NSH has no file save to call.

Picks only select in the session UI store (`setCurrentSession`, or `openSessionLink` for archived sessions and message hits, which may redirect, e.g. a BTW session to its original). Store->native session opening lives in AppRoot (port/test-build-batch 6ff202b983 and later): it opens the native transcript whenever `currentSessionId` becomes a session the transcript isn't showing, so the store's redirect is what opens.

Rows: a session row carries its project label and branch as separate fields (the unit draws the branch with its icon), and open-file and project rows carry the folder or path the unit cuts from its start.

## Unadmitted modules used

- `lib/paletteCommands` (and through it `lib/sessionEvents`, `sync/session-pins` and the rest of React's command actions)
- `stores/useDirectoryStore` (the directory commands act on)
- `lib/settings/metadata`, `hooks/useSettingsRuntimeContext` (settings pages)
- `sync/session-lead` (new lead)
- `stores/useFileSearchStore` (file search)
- `lib/router/openSessionFromRoute` (archived sessions)
- `lib/contextFileOpenGuard` (opening files)
- `hooks/useGlobalSessionsPolling` (the refresh age)
- `lib/device`, `sync/global-session-status`, `sync/session-turn-duration` (phone switcher)
- `hooks/useMessageSearch`, `lib/messageSearch`, `components/chat/search/reasoningReveal` (message search)
- `lib/worktreeSessionCreator` (quick worktree), `lib/restartOpenCode` (restart OpenCode), `lib/openCodeStatus` (OpenCode status)
