# Mobile shell screen

`MobileShell` is the phone's app: React's `MobileApp` shell (`apps/MobileApp.tsx`, the phone branch of its `MobileShell`) on live data. `App.tsx` mounts it on iOS, Android and `layout=phone`. `MobileShellView` is the shell itself and takes the chat column from its importer (`center`), so tests mount it without native data.

## What it mounts

- The selected theme's backdrop behind the header and chat. Drawers and full-screen surfaces retain their own fills.
- `header.tsx` mounts the `mobile-header` unit (React's `MobileHeader`) with the reads the unit lifts: the directory store's directory (the session's or draft's directory when that store has none), the live session title from the native session list (trimmed, `""` for a blank one, none while the draft shows), the Git dot (`useIsGitRepo` and the directory's `status.isClean` in `useGitStore`), the run's title (`useMultiRunTitle`). Under the title it shows the place React's `Header` puts on a second line: the project label (`useSessionProjectLabel`) and the `HeaderPlaceMark` Git branch (`useGitBranchLabel`), with the sessions button carrying the same `panel-left` icon as React's sidebar toggle. The header's session switcher lists `sessionSwitcherSources` (`src/app/session-switcher`) while it shows, with the row reads React's switcher rows make (`useSessionTurnActivity`, `useHasSessionTurnDuration`) and `refreshGlobalSessionsWhenShown` when it opens.
- The chat (`center`) with `MultirunScreen` over it, fed the real multirun exports (`run-modules.ts`), as React mounts `RunOverview` in the chat's `main`. `run-modules.ts` leaves out `keepRunMember` and `addLaneToRun`, so the phone's run overview offers no Keep and no Add model: Keep archives and deletes the other lanes through `sync/session-actions` (`lib/worktrees/worktreeArchive.ts`), and Add model creates and registers the lane's session and worktree before it sends through `optimisticSend`; NSH initializes neither path, so both would throw part way and leave a half-applied run. They need native counterparts (the lane started through `Data.start` and registered after it succeeds; archive and delete through native calls).
- `sessions-sheet.ts` feeds the `mobile-sessions-sheet` unit as React's `MobileSessionsSheet` reads its stores: the projects (labelled as React labels them) and their manual order, the display settings from `useSessionDisplayStore` with each change persisted through `updateDesktopSettings`, the custom sections and their visibility, Chats (`selectHasChats`), the Waiting focus (`useSidebarSectionsUiStore`), Mark all read (`useHasUnreadSession`, `useHasNativeSessionBanners`, `markAllSessionsViewed`), the refresh when the list shows (`refreshGlobalSessionsWhenShown` then `seedGlobalSessionStatusFromHost`), and Add project requests (`sessionEvents.onDirectoryRequest`). The sheet's search query and scope come back through `onSearchQueryChange` (`useSearchScopes` offers no scopes while message search is off, and then everything is searched). A session list refresh also runs when a lost connection returns while the sheet is open. Closing the sheet resets the shared row state (`useMobileSidebarRowsStore`), and swiping it shut first closes a row that shows its actions. A non-empty query builds the sidebar collection in search mode, as React's `SessionSidebar` does for `phone.searchQuery`. React's phone sheet lists no Pages section, so the collection gets none.
- The Sessions sheet renders the sidebar props in their own child scope. The footer stays mounted while its descriptor is present, and its actions read the current descriptor on activation, so a model refresh between pointer down and up does not remove the pressed control.
- Settings as React's phone shows it: a headerless full-screen `SettingsView` (`SettingsApp` with its `mobile` option) limited to `MOBILE_SETTINGS_PAGES`, starting on the page list or, for a request to a listed page, on that page; any `setSettingsDialogOpen(true)` request opens it (`connectMobileSettingsNavigation`), and Back steps inside Settings before it closes.
- `workspace-status.tsx` draws the drawer's Status tab. It feeds `mobile-status-pane` from `createWorkStatusSections`, as the desktop card does, once the tab is first opened. While the tab is hidden its session is null, so it reads no messages; it shows the kept figures and reads again when it returns. A phone has no Usage section, so the tab passes `usageVisible: () => false` and asks no provider for its limits. The pane provides `WorkStatusTouch` (`ui/work-status-touch.ts`), React's `WorkStatusTouchContext`, which gives every section the touch layout. It also provides `WorkStatusPresence` (`ui/work-status-presence.ts`), React's `WorkStatusPresenceProvider`: each section reports whether it draws anything, and at zero the tab says so. The desktop card counts the same way and gives up its column. As in React, the count starts at one, so a tab that opens with nothing to draw stays blank until a section comes and goes.
- The workspace drawer (`mobile-workspace-drawer`), full-screen surfaces (usage, scheduled tasks, Source board, archive, Overview through `OverviewHost` in its phone layout), plans and received pages, as React's shell opens them. Workspace Git, Files and Terminal follow the same effective draft or session directory as the shell header. Git discovers repositories and reads status only while its body is visible; Files and Terminal use the active runtime's API.
- Extension pages that opted into the phone (`phoneGuestPages`, React's `useGuestPages`), after the app's own pages in the sheet's More menu. One opens full screen through `useUIStore.openGuestPageId`, the same `PluginPane surface="page"` as on the desktop, and Escape does not close it. Back closes it after a surface and before the drawers. Close, Back, `showChat` and a request for a workspace tab all go through the unsaved changes guard, and the shell mounts `GuestPageLeaveDialog`.
- `SpaceAccessDialogHost` (`src/app/spaces`), as React's `MobileApp` mounts `SpaceAccessDialog`; the shell also runs `useRoutingSync` and `connectSpacesJourney`, so the model picker's space access row and the Auto row exist on a cold start, as in React. Each time the app connects, it reads the source control providers, their signed-in accounts and the trackers (`refreshIntegrationRegistries`, then `followIntegrationProviders`), as `MobileApp` does: the pull request list waits until the providers are known.
- `workspace-git.tsx` is the phone's Changes. `workspace-changes.ts` runs what React's `MobileChangesSurface` runs: the mode, the opened file, the last turn, the branch, commit and pull request comparisons, their diffs and reviewed files, and the requests that open them (a turn's file, a commit, a comment, a pull request from the board). A pull request from the board also names its repository; picking another repository drops it. The last turn keeps its previous files shown while a newer one is read (`loaded`), and only a finished read (`settled`) restores the list position. The unit draws that state and keeps its own only in fixtures. `workspace-walkthrough.tsx` is the walkthrough opened from it.
- `index.tsx` keeps the new-session draft and the open session where React keeps them (`useSessionUIStore`'s `newSessionDraft` and `currentSessionId`): `session-sync.ts` mirrors the natively open session to the store only when that native session itself changes, never while a draft is open and never in a way that closes a draft (opening a draft while another session stays open natively must keep the draft's Lead, pins, folder and metadata), and a session picked through the store (the switcher, a link) opens natively; and with no session open the app starts on the draft. A session the draft starts carries the draft's metadata (`draftSessionMetadata`), as React's `createSession` does, and is selected with the `submitted-draft` transition, which closes the draft.

The workspace drawer's extension tabs are React's `usePhoneGuestPanelModes`, this computer's and the in-scope machine's, each with the catalog's name, icon and badge from `useGuestSurfaces` and the badge store (`guest-tabs.ts`); a selected extension tab that leaves the list falls back to the first shown tab, as MobileApp.tsx does. Its body is the guest host owner's pane, chosen by mode (`ui/guest-mode-pane.tsx`). The drawer keeps a visited extension tab mounted with `active` false while another tab shows or the drawer is closed, drops it when the tab leaves the list, and drops every visited extension tab on a runtime change with another runtime key. The shell runs the desktop shell's guest scope sync (`../shell/guest-scope.ts`).

The sheet's list (`ui/mobile-session-list.tsx`) gives each row what React's mobile rows read themselves. A session row's pin comes from the pin set the row model was built with (`groupProps.pinnedSessionIds`, stored and metadata pins). `pinnedInWork` comes from `useSessionDisplayStore`, and whether zone rows name their project comes from `useZoneProjectNames`. A group header is a worktree row when `isGroupWork(row.group)` holds, as in React's list, with its work from `useWorktreeWork`. Rename and pin stay off on that row until the list wires the row store and the pin request.

The phone check of packages/ui (`isMobileSurfaceRuntime`, which `usePhoneGuestPanelModes` and the settings hosts read) follows the shell `App.tsx` mounts: `App.tsx` sets `window.__OPENCHAMBER_SURFACE__` from the same `phone` value that picks the mobile shell, so a `layout=phone` run on a desktop (no Capacitor, no coarse pointer) also counts as a phone. Without it that check read the viewport and pointer and gave a desktop there.

The shell also does what React's shell does around them: another current session closes the run overview, a plan request (`subscribeMobilePlanRequests`) opens the plan, and a machine checkout revealed from elsewhere (`useOnMachineCheckoutReveal`) closes the open surface and shows the sessions sheet.

The chat opens a drawer on an inward swipe starting within 32 logical points of either edge, or 80 on Android, matching React's native phone shell. The gesture requires 64 points of horizontal travel, allows vertical travel up to 70% of that distance, and has no velocity threshold. Android still owns its system Back strip; the wider app start zone lets a finger start just inside that strip. The header buttons remain available on both sides.

More in the sessions drawer and in the sidebar variant is the same anchored menu, as in React. Issues and PRs opens the live board and closing it returns to the drawer.

### Top insets of the drawers

The sessions drawer is a plain view in the shell's window, kept mounted after its first opening, so it takes the safe-area top on every platform. It keeps Tab inside itself (`ui/motion/drawer-focus.tsx`).

The workspace drawer is a full-window `Dialog` from nsh/base. On Android the modal host already lays a dialog out below the status bar (the dialog starts at the bar's height while the chat's header sits under it), so padding the content by the safe-area top again dropped the drawer's header by a second status bar. `fullWindowDialogTopInset` (`ui/mobile-header/mobile-header.ts`) gives it no top padding on Android and the safe-area top elsewhere, where the dialog draws under the bar. The left, right and bottom insets and the keyboard padding are unchanged: on Android the dialog still reaches the bottom of the screen.

## Not drawn from data yet

- The header's metadata popover gets no context reading or usage (`contextLimit`, `contextFill`, `usageGroups`): React reads them from the session's messages and the quota store.
- Files has listing and search. Pages and Workflows still need their workspace models.
- Instances is not offered (no Capacitor connection list).

## Unadmitted modules used

- `apps/mobilePlanRequests.ts`
- `apps/mobileSessionFields.ts`
- `components/session/sidebar/list/projectSort.ts`
- `components/session/sidebar/sections/sectionActions.ts`
- `hooks/useGlobalSessionsPolling.ts`
- `hooks/useHasNativeSessionBanners.ts`
- `apps/mobileSettingsNavigation.ts`
- `hooks/useMachineCheckoutNavigation.ts`
- `hooks/useRoutingSync.ts`
- `lib/spaces/spaces-store.ts` (the journey the picker's access row reads, and the dialog's target) through `SpaceAccessDialogHost` and `connectSpacesJourney`; `src/app/spaces/DOCUMENTATION.md` lists the rest of the dialog host's modules.
- `lib/multirun/useMultiRuns.ts`
- `lib/sessionEvents.ts`
- `stores/useDirectoryStore.ts`
- `stores/useGitStore.ts`
- `stores/useSessionDisplayStore.ts`
- `sync/global-session-status.ts`
- `sync/host-session-status-seed.ts`
- `sync/notification-store.ts`
- `sync/session-turn-duration.ts`
- `sync/session-unread.ts`
- `run-modules.ts`: every module `src/app/multirun/DOCUMENTATION.md` lists except `lib/multirun/keep.ts` (`lib/multirun/*`, `lib/locations/traits.ts`, `lib/locations/useRemoteCatalogDirectory.ts`, `lib/spaces/space-model-offer.ts`, `components/chat/composer/input/refuseSpaceModel.ts`, `sync/global-blocking-requests.ts`, `sync/global-session-status.ts`, `sync/session-unread.ts`).
- Through `OverviewHost` (`src/app/shell/overview.tsx`), the modules it already imports for the desktop Overview.
