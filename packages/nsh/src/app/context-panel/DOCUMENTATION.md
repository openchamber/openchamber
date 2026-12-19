# Context panel screen

`ContextPanelScreen({ zone, availableSize, git, terminal, files, testID })` mounts the `ContextPanel` unit for one zone (`right` by default) and fills its lifted props from the stores and hooks React's `components/layout/ContextPanel.tsx` reads. React hooks run through the NSH hooks layer (`useHook`). Every action calls the UI store action React calls. The shell renders this screen for both the docked and detached zones. The detached variant ignores the main chat's cover state and does not claim the main window's Work Status slot; the docked screen still hosts Work Status while its panel content is detached.

- `availableSize` is the width of the shell row holding chat and the side panel. The expanded panel uses this width minus the chat width, with a 320-point minimum. A regular side panel leaves 320 points for chat when there is room. A smaller window clamps the displayed width and preserves the saved width for when the window grows again.
- `onDetach` is the shell's open-in-window action for the docked panel header, passed through to `ContextPanel` and its window buttons. The shell leaves it out inside the detached window, whose panels are already there.
- `git`, `terminal` and `files` are the tab bodies other screens assemble. The unit shows them as `retainedContent` while the zone's active tab is the `git`, `terminal` or a `file` tab.
- `diff` and `walkthrough` render the Changes and Walkthrough tab bodies (`app/diff`). The screen calls them while the active tab is a `diff` tab (with that tab, read again from the store as its scope changes, and whether it is the shown one) or the `walkthrough` tab (with its target directory, else the panel directory). They are called while the unit reads its body, inside the panel's header slot, so their toolbars move into the panel header as React's `ContextSurfacePanes` puts them.
- The Context body (`surfaces.tsx`) reads the session and the newest 100 OpenCode message records on open and again when the session goes idle. These are the projected records React uses for the figures and raw messages. The native transcript shells omit token usage and part bodies, and the React child stores in NSH carry only session metadata. The Context body puts the page in transcript order, keeps one record per message ID as React's materializer does, and stops at a staged revert boundary. Counts cover the loaded page, while Session Totals use the session record. A failed read keeps the prior figures for the same scope; until the first page arrives, its figures show "—".
- A `chat` tab (`chat-surface.tsx`) shows its session beside the open one through `app/btw/side-session.ts`. The newest view that asks holds the data layer's one side session; when it goes, the view before it gets its session followed again. A view draws its transcript only while it holds the session and makes it again on its return: native text signals belong to one opening of the side store, and a kept transcript would stay on the old ones. Until then the /btw panel behind a chat tab is empty. The native follow command can land after the first render, so the transcript opens on the side session's revision. A subagent's row, its button in the transcript and a workflow agent all open this tab on desktop (`app/surfaces/open-child.ts`), the main chat on a phone, and the same chat in the mini chat (`ChildOpensHere`).
- The Notes body reads the project context owner (machine hub included), its label, whether it can create a worktree, and the viewed node plan. Workflows, subagents and received pages come from the surfaces screen (`app/surfaces`). These bodies go to the unit as `retainedContent`, which wins over the unit's bare mount. PR tabs stay with the unit.
- The screen gives `useContextFileTabDrafts` the same draft store and close guard the files view uses. Unsaved marks follow draft membership. A mounted editor registers its close guard with its own panel and routes close requests for a dirty canvas through the same confirmation as the editor shortcut before the panel removes any tab.
- Project knowledge scrolls its lists. An open entry and a split view fill the panel, and their editors and lists own their scroll areas. The outer scroller gives its content no height on the scroll axis, so an editor nested inside it collapses to zero height.
- An open plan applies refreshed text only if the document is still current and no edit or save made the read stale. The Markdown preview reads content reactively even when chat has already loaded the renderer; copying that prop at mount keeps the old preview after the plan itself refreshes.

The container reads what React reads:

- The directory is `useEffectiveDirectory()`, every branch included (followed window, chat drafts, the directory store's fallback).
- The panel state is the stored directory state filtered by `useGuestTabsInScope`, so a hidden guest's tabs drop out as in React, a machine's extension tab (`plugin:node:<machine>:<id>`) included while no session or project of that machine is in the guest scope.
- An extension tab is named as React's `guestPanelLabel` names it: this computer's extension by its name, a machine's by the label of its in-scope surface from `useGuestSurfaces` (the name and the machine), which keeps the label reactive to the machine's list and name. Every machine tab the panel shows is in scope, so the surface list covers it. The screen reads `useGuestSurfaces` once and hands each tab icon its surface: a hook per icon, made inside the tab strip's memo, was remade on every pass of that memo and never settled once the shared hook grew the machine's surfaces.
- An extension tab's body is `GuestModePane` (`ui/guest-mode-pane.tsx`): a machine's mode goes to the guest host's `MachineGuestPane`, this computer's to its `GuestPane` (`guestPaneTarget` in `guest-panes.ts`). As React's `ContextSurfacePanes` keeps `seenPluginTabs`, a pane mounts once its tab is shown in this zone (`guest-panes.ts`) and stays mounted, `active` false, invisible and out of the accessibility tree (as the browser panes keep theirs), while another tab shows or the zone closes, so its page is not reloaded. The unit draws these panes as `keptContent` over its body, one element made once per screen: an element made on each read of the prop was remade on every pass of the panel and remounted the page. `guestPane` replaces `GuestModePane` for a test that counts mounts without a page. A tab that leaves the filtered list (scope or catalog lost, tab closed or moved to another zone) drops its pane, and a pane comes back only when its tab is shown again. A runtime change with another runtime key drops every kept pane; the tab shown at that moment mounts a new one.
- Chat tabs are named by `useSessionTitleMap` (live child stores, then the global sessions store).
- Browser tabs are labelled by `browserUrlLabel` before the stored label, as React's `getTabLabel` does.
- A tracker branch tab shows the current branch from `useGitStatus` on the panel directory.
- A file tab's menu offers Reveal when the runtime's files API can reveal, the directory is not on a foreign disk (`traitsOf`), and the connected server is this machine. The files API asks the server to reveal, so React hides it for a browser client; NSH is a client of a server that may run elsewhere, and `sources/server-locality.ts` treats the server as this machine only when the connection's address (`Data.status().server`) is a loopback host (`localhost`, `127.x.x.x`, `[::1]`). A loopback address forwarded to another machine (an SSH tunnel) still counts as local; the connection carries nothing that tells the two apart.
- Tab icons are React's (`tab-icons.tsx`): the file type icon, the tracked item's state glyph on a PR or tracker tab (followed while the panel is open, coloured unless active), a chat session's turn activity, the guest surface's own icon, and the browser favicon from `useBrowserFaviconStore`.

`panel-state.ts` holds the derivations React computes inline: mode and tab labels, the active mode's tabs, and the tab texts (truncation, folder disambiguation, titles).

The container keeps the last shown tab while a zone closes, as `useClosingZoneTab` does, so the body does not switch during the close. On the right zone it registers a work status host (`rightSlot`, ported) and renders that host's content in the reserved column.

## Unadmitted modules used

- `hooks/useEffectiveDirectory`
- `hooks/useGuestSurfaces` (`useGuestTabsInScope`, `useGuestSurfaces`)
- `components/layout/contextPanelSessionTitles` (`useSessionTitleMap`, `getSessionIDFromDedupeKey`)
- `stores/useGitStore` (`useGitStatus`)
- `lib/browser/url` (`browserUrlLabel`)
- `lib/locations/traits` (`traitsOf`), `hooks/useRuntimeAPIs`
- `components/sourceBoard/openTrackerItem` (`trackerTargetOfUrl`)
- `lib/source-control/repositoryUrlMatcher` (`useRepositoryUrlMatcher`)
- `lib/trackers/matchTrackerUrl` (`useTrackerUrlMatcher`)
- `lib/trackedItems/interest` (`useTrackedItems`)
- `stores/useTrackedItemsStore` (`useTrackedRecords`)
- `sync/global-session-status` (`useSessionTurnActivity`)
- `stores/useBrowserFaviconStore`
- `components/session/useSessionPlace`, `lib/sessionOperatorChild` (chat tab)
- `components/layout/useMachineHubProject`, `hooks/useProjectContextOwner`, `lib/viewedNodePlan`, `lib/chatDirectories`, `lib/locations/location`, `stores/useDirectoryStore` (notes body)
- `components/layout/rawMessagePreview` (`formatMessagePreviewTime`), `sync/sync-context` (`useSessions`), `lib/timeFormat` (context body)
