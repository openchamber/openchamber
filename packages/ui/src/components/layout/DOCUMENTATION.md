# Layout

## Ownership

This module owns the shared layout's header, session sidebar, workspace zone
frames, file tree, project-action controls and extension hosts. The tab store,
its scopes and seeding belong to `stores/DOCUMENTATION.md`
(`useSessionTabsStore`); surface implementations own their content and editors.

## Project knowledge on a machine

Project knowledge in a machine session uses the same Git identity match as the session's project icon. The hub reads and writes the matched project's notes, todos and plans in its existing store. The machine keeps its own knowledge; opening its session in the hub does not copy or overwrite either store.

## Context panel file tab menu

The menu of a file tab in `ContextPanel.tsx` acts on the right-clicked tab,
including when it is inactive. Copy relative path uses the current project
directory (`contextPanelPaths.ts`, which also labels same-named tabs); reveal
shows where the file tree offers it (`hooks/useFileReveal.ts`: the server offers
it, its files are on this computer and it reports a file manager). The panel
asks the server while it is mounted, not when the menu opens: an item arriving
late would shift Close under the pointer. VS Code does not mount `ContextPanel`,
so it has no such menu.

## Context panel file tabs

`ContextPanel` owns the open-file strip in each workspace zone. Its editor mounts `FilesView`, which has no tab row of its own. The file strip enables `SortableTabsStrip`'s `scrollWithWheel` option, so a regular vertical mouse wheel reaches tabs past either edge without changing the open file or showing a scrollbar. Other context panel tab modes keep their existing wheel behavior.

## Context panel shared pages header

The `pages` surface keeps its tab strip while the header has at least 24rem for it. Narrower, as on a phone, `ContextPagesHeader` shows one title in its place: the surface's name on the list, or a back arrow to the list and the open page's title. The switch is a container query on the header, so a narrow desktop panel gets the same and nothing re-renders on resize. Open pages stay tabs underneath and reachable from the list, which shows every received page.

## Extension panels in the session sidebar

In the desktop web layout and Electron, the context rail menu can move an open local extension panel below the session list. Its More menu returns it to any workspace zone using the existing panel placement rules. The session list keeps its own virtualized scroller. The same keyed pane moves between portal hosts.

The UI store holds one temporary sidebar placement in memory. Opening the extension for the current chat reopens the same sidebar tab and clears its previous target. Closing that tab clears the placement and respects the same panel sharing rules as a native tab. Moving a second panel returns the previous tab to its native zone in the same update and keeps any active neighbor in front. Saving the layout and opening a panel window both project the sidebar tab back into the native layout with its target. A server change or removal of the extension clears the sidebar placement.

## Context panel window

`data-theme-part="context-panel"` belongs to the rounded zone card. The
outer slot includes the gutters and stays mounted even when closed. Giving
it the card fill paints stripes beside and below the chat.

`ContextWindowLayout.tsx` is the context panel in a window of its own: the
rail and three zones, with the bottom zone as the center column where a main
window has the chat. `ContextPanel` `variant="center"` fills that column with
no resize handle; `variant="side"` marks the side zones there. No zone in
that window expands, since the center already takes the room. The mode
itself, routing and following the main window live in `lib/contextWindow`
(`DOCUMENTATION.md` there). While a main window is detached, `MainLayout`
mounts no zones, panes, drop overlay or fit arbiter, and keeps only the
closed right zone, which coordinates Work status with the chat width pin. In the rail's place
it shows `DetachedPanelRail`: a pressed button that brings the panel window
to the front, and in the slot of the detach control a button that brings the
panel back to this window, so the panel is never out of reach from the chat
window. The rail and
the zone header (`ContextZoneWindowButtons`) carry the control that detaches
the panel; in the panel window the rail's control sends it back.

- The panel window mounts its own command palette and find in files. The
  palette lists files and the commands that open in the panel
  (`PANEL_WINDOW_COMMAND_IDS`). Sessions, projects, messages, Settings and
  extension commands stay in the main window, which has the chat, pages and
  dialogs they open. A palette command added to that list also registers its
  shortcut in `usePanelPaletteShortcuts`, or its hint names a dead key there.
- The three zone cards in the panel window start at one top edge and share
  one header height: the center card takes no top gutter (the side cards
  have none), and without the desktop header the row is padded by the
  cards' bottom gutter so no card touches the window's edge.
- With macOS vibrancy or Windows Acrylic the detached window tints its whole frame once, including the
  titlebar, rail and empty center. Only the cards paint the opaque canvas;
  painting the center slot would hide the native blur even with no tab open.
- The center is a destination everywhere a zone is chosen: the zone menu
  (`ZoneMoveMenuItems`) names the bottom zone "center" there with its own
  icon, and the drop overlay labels its target the same way.
- Drop targets follow the layout direction: in a right-to-left layout the
  measured physical sides map to the mirrored zones. Their labels are not
  swapped again, because right-to-left dictionaries already name the start
  zone by the side it shows on.
- Drop target frames are opaque, so the zone's content does not read through
  behind the label. An open zone's frame is its card cut to its target
  (`computeZoneDropFrames`): in the panel window a closed side's strip is
  carved out of the center column, and the center card would otherwise run
  under that strip's frame.
- A file surface with no editor beside its tree fills a bottom or center
  zone with the tree; side zones shrink to the tree's width instead.

## Header session tabs

`SessionTabsStrip.tsx` is the header's horizontal working set of sessions, in
the web and desktop header while `sessionTabsEnabled` is on. VS Code and the
setting turned off keep the plain session title (`Header.tsx`). The VS Code
chat header (`VSCodeHeader` in `VSCodeLayout.tsx`) keeps the title as the
session switcher and puts a "⋯" menu beside it with Rename only; the other
session actions stay in the session list. The `rename_current_session`
shortcut opens the same field there; only the chat header on screen takes it,
so the compact layout's chat header, mounted behind the sessions list, and a
new-session draft decline it.

- The open tab is a neutral raised step (`session-tab-raised` in `index.css`),
  not the theme's selection colour. The scroller clips anything outside a tab,
  so its highlight and edge are inset.
- A click in the session list opens a preview tab that the next click
  replaces. The session menu's "Open in → New tab" opens the session as a kept
  tab, the same as a double-click on the preview tab or a sent message; the
  item hides when the session already has a kept tab in the tab set on
  screen; for a session kept in another project's set it switches to that tab.
- The store keeps ids and order only. An id whose session is not in the
  loaded list stays stored and does not render, so a partial session list
  never destroys the working set.
- Every tab has the same fixed width (`w-44`); tabs that shrink as more open
  were considered and rejected by the maintainer. Overflow scrolls, with an
  edge fade while tabs hide behind it.
- A long title fades out at its end (`.session-tab-title` in `index.css`)
  rather than ending in an ellipsis, which read as clutter next to the state
  mark. Only the wrapper clips the title. Its mask has vertical room for the
  letter tails, offset by a negative margin so the title stays centered.
- The tabs sit in one content element inside the scroller that clips to their
  width. A dragged tab's translate would otherwise widen the scroll range, and
  the strip's edge auto-scroll would keep moving the bar into empty space.
- The running or unread mark sits at the tab's end and takes room only while
  shown. The project icon sits at the start; on hover or keyboard focus the
  close button takes its slot, so the tab reserves no room for a control.
- While the session or one of its subagents waits for an answer or a
  permission, only the yellow request icon moves, on the active tab too.
  The title and rename field stay still. Reduced motion or turning off
  animated indicators keeps the request icon static, as in the sidebar.
- A lead session's tab carries the lead's face, the sidebar's lead mark in
  the lead's color (`LeadAvatarIcon`, see the sidebar's *Leads*), between the
  project icon and the title, so the working set shows which of its sessions
  are leads and which lead each is. The tab's state mark at its end keeps its
  own color.
- The session menu opens on right-click only, without changing the active
  tab. It is the sidebar row's session menu (`SessionActionsMenuItems` in
  `components/session/sidebar/sessions/`, through
  `HeaderSessionActionsMenuItems.tsx`), with Close other tabs first, and acts
  on the clicked tab's session whether it is active or not. The title's "⋯"
  menu, with tabs off, is the same menu for the current session. A per-tab
  "⋯" button and controls visible at rest were removed and stay out. A new tab affordance follows the sidebar row patterns
  (`components/session/sidebar/DOCUMENTATION.md`): revealed on hover, menu on
  right-click.
- A "+" right after the last tab, outside the scroller so it stays in view,
  opens a new draft in the folder the tabs belong to. While tabs are shown the
  titlebar's New session button is hidden (`TitlebarLeftControls.tsx`), since
  it would be a second button starting the session in the project root; a
  full-page surface hides the tabs and brings it back.
- An open new-session draft is a tab at the end, titled with the first line of
  its saved text, else "New session". Leaving the draft removes the tab; the
  draft stays in the sidebar.
- In the desktop app Cmd/Ctrl+W closes the open session tab and activates its
  neighbour, and with nothing to close it closes the window. Web keeps the
  configurable `close_session_tab` shortcut (Alt+W by default), since the
  browser owns Cmd/Ctrl+W.

## SidebarFilesTree modules

`SidebarFilesTree.tsx` only composes; its parts live in `sidebarFilesTree/`:
`useFileTreeListing` (per-root listing cache, loading, re-listing on file changes),
`useVirtualFileTree` (rows, virtualizer, list width, reveal of the selected file),
`useFileTreeToggle` (expand/collapse motion), `useFileTreeDragDrop` (uploads dropped
in, row moves and their confirmation), `useFileTreeDialogs` (create, rename, delete),
`useFileTreeOpening` (opening files and find-in-files matches), `useFileNameSearch`,
`useFileTreeGitMarks`, and the row, search field, toolbar, fallback list, error row,
drop indicator and dialog components. The tree cache is module-scoped in `treeCache.ts`
so it survives the sidebar closing and reopening. A folder change remounts the tree
(the content component is keyed by runtime and directory), so no state is reset on a root change.

## Invariants

- Zone placement belongs to a whole surface. A rail icon, panel tab, header or
  nested terminal strip moves that surface once on drop. Targets are measured
  at drag start; only hover state changes before release. A gesture outside its
  source consumes the source action even when it misses a target. Escape,
  window blur, losing the primary button outside the window, document hiding or
  host unmount cancels the active drag and clears the drop overlay.
- A zone renders only its own tabs. During closing it keeps the last visible
  tab, because store reconciliation can already select another surface.
- Zone frames register body and toolbar hosts and start layout animations
  before keep-alive panes attach. Settle hooks run after the effect that starts
  the animation, so detachment and interactivity settle in the same commit.
- A toolbar receives a header slot only while its pane is visible. Other hosts
  render it inline, and an empty or loading toolbar leaves the zone label visible.
- Docked sizes stay fixed across folders and surfaces. Expanded zones preserve
  the chat's size as the window changes. Both leave a usable chat column or row;
  side tree-only zones shrink to the tree while the bottom zone keeps its width.
- Fit calculations use the workspace row, the other zone's stored size and the
  sidebar's pending width. Measuring a departing zone mid-animation otherwise
  clamps a surface moved to the other side and makes it grow a second time.
- The fit arbiter restores displaced zones only in their original project and
  restores a folded sidebar only while the user has not toggled it. Expanded
  folds survive restart; transfers between zones retain the fold until its
  current owner releases it. Bookkeeping updates precede reentrant store writes.
- Cross-window synchronization adopts placement without changing what each
  window has open. A save lacking placement carries no placement update, so
  older clients cannot reset another window's moves. A window follows the
  newest stored save, not the event's copy, and adopts it without saving it
  back, so two windows that saved conflicting moves settle on the later one
  instead of trading them forever.
- The right zone and Work status each animate their own width on the sidebar's
  clock. The chat pin counts both, so one can replace the other without a
  second reflow. The right and bottom zones animate from their outer gutter
  sizes, so opening never nudges the chat the wrong way on the first frame. Avoid
  `:has()` on the chat area to detect a panel toggle: Chromium invalidates
  styles across the transcript before the first frame.
- Full-page surfaces hide the chat, its floating controls, the work-status card
  and the bottom zone. Selecting a session or draft closes the page, including
  switching between drafts whose open boolean stays true. Desktop Close acts
  on that page before session tabs or the window.
- File and terminal Close handlers belong to their own editors or strips. File
  closure must retain the unsaved-edits prompt and reconcile the panel's tabs.
- A file surface always shows its tree or editor. A hidden tree forces the
  editor back, so hiding one column cannot leave a blank panel.
- Chat-tab titles read all live directories, select the most recently updated
  duplicate session and retain stored fallbacks for unloaded directories.
  Closed zones and zones showing other surfaces subscribe to no session titles.
- Browser tabs use the current page identity before the stored opening label.
  Their identity includes directory and tab id, so equal ids across projects
  cannot reuse a view or a space's session in another project.
- Restored browser tabs sleep until shown or explicitly opened or woken by an
  agent. Agent tabs expire after idle time; user tabs share one cross-project
  recent-use limit. Only Chromium hosts offer agent wake actions they can run.
- Agent browser opens and screenshots stay in the background under the calling
  session's project. Browser control reads the remembered user tab from the
  store even when the zone is closed, subject to that project's ownership.
- Loaded browser views retain stable directory/id order across project switches
  because moving a webview reloads its page. Background agent views retain
  layout for snapshots; changing a space session or browser profile remounts
  the view because its session and profile are fixed at creation.
- Drafts awaiting a space keep tab ownership under the project while files,
  browser sessions, branches and action execution use only the running space.
  Until it runs, host files and commands remain unavailable. Cross-project
  chats carry their own directory; tabs lacking one use the panel's directory.
- Knowledge tabs resolve their owner through the shared ownership hook. Unknown
  directories own nothing; a display-label lookup cannot borrow the active project.
- Rail visibility stores hidden surfaces, so newly added surfaces appear by
  default. Hidden entries leave digit shortcuts too. Settings retain temporarily
  unavailable extensions and runtime-filtered entries; groups remain contiguous.
- Rail modifier badges reset on release, blur or digit consumption. A digit
  stays consumed until the next hold, and the configuration control takes no
  digit or sortable position. Disconnected integrations close their surfaces.
- The Git rail badge uses the same root and the same repository list as
  GitView and counts the changed files of every listed repository together
  (`countChangedFiles`). It reads their statuses only while the badge
  can show and no surface showing the repositories reads them already; while
  the Work Status card hides the badge it refreshes only a remembered nested
  repository, because the chat keeps only its root warm. Git activity does not
  leak to other surfaces.
- During a width animation of the sidebar or a context zone, the chat takes
  its end width one frame after the click (`usePinWidthThroughLayoutAnimation`
  on the chat's wrapper in `MainLayout`): the transcript re-wraps once, at the
  start, both when a panel opens and when it closes, and the panel or sidebar
  finishes its own animation around the settled text. The click's own frame keeps
  the old width, because re-wrapping a long chat costs 30 ms or more there and
  held back the first paint. While a closing panel or sidebar
  slides away, the wider chat runs under the edge that is still moving and is
  clipped there. The end width is the chat area's live width minus the growth
  of every animating sibling (its declared width against its rendered width),
  the gap before the chat frame included: `--oc-chat-gap` is the width the
  gap is moving to, and the gap itself moves with the sidebar. Set at once
  it pushed the text 8 px against the sidebar's motion. The gap is an element
  of its own (`oc-chat-gap`) beside the frame. As the frame's margin it changed
  the frame's own style, and with an accessibility client attached Chromium then
  serialized the whole chat again at the start and at the end of every toggle:
  two tasks of 70 ms or more for a chat of 2,700 elements (2026-12-26). The
  width is
  recomputed whenever a sibling's declared width changes during the animation:
  a second toggle, an expanded size or the work-status reservation can arrive
  in a later commit. The pinned wrapper sits against the chat edge that does
  not move (the end edge when only something before the chat animates, such
  as the sidebar), so the text is already where it will stay; anchored at the
  moving edge, a centered column slid past its place and jumped back when the
  pin released. When the text column is at its maximum width at the start and
  the chat stays at least that wide, the text cannot re-wrap, so nothing is
  pinned and the centered column glides with the chat. The Full chat width has
  no maximum for the transcript, so every animation pins it; the composer keeps
  the Wider cap inside the same pinned wrapper and lands on its final center in
  the same frame the transcript re-wraps. Skipping the pin for Full left the
  transcript re-wrapping on every animation frame. A width drag clears the
  pin until the layout settles.
- Rail items are memoized and each `SortableContext` gets an id array that
  keeps its identity until the surfaces change. dnd-kit hands a new context to
  every sortable item when its `items` array is new, which re-rendered every
  rail item, with its tooltip and context menu, on each panel toggle.
- Guest badges clear when the visible panel opens, while microphone activity
  remains visible on that panel. Counts stay in accessible labels and tooltips;
  state indicators remain steady and selection remains neutral.
- Context fill uses the final round-trip's reported window, because accumulated
  multi-step token fields count cached prompts repeatedly. Cache hit rate includes
  non-cached input, cache reads and cache writes in its denominator.
- Context breakdown shares the readout's window denominator, growing to the
  character estimate when it exceeds that window so the unattributed remainder
  stays non-negative. Unknown fill, including completed compaction, uses the
  estimate even when the compaction record still carries old turn tokens.
- Session cost prefers the live session total because loaded messages may be
  only a history tail. Their sum is temporary until the live record arrives;
  persisted snapshots omit that total. Omitted tool results still contribute
  their server-reported length, and instruction text comes from system messages.
- Message measurements and raw rows use message-record identity, which sync
  replaces when parts change. Unchanged rows stay stable and removed records
  remain collectible. Context-fill subscribers update only on fill changes;
  the rail tooltip mounts its all-session cost reader only while open.
- Raw previews show message-id suffixes because the prefixes are shared. Text
  remains React-escaped, and zero token counts remain visible before streaming.
- The header leaves context usage to the inline Work Status card's Session
  section (the overlay form leaves the chip in place), and leaves project/branch metadata to visible Work Status. Hiding the
  card or its Session section restores the header's context readout. That
  readout adds the total cost, subagents included, only when it is above zero:
  a session without pricing keeps the compact chip (#5975). Its tooltip
  separates session cost from recursive subagent cost. The live cost
  subscription stays in a leaf so cost updates do not re-render the header's
  context controls.
- Session-tab seeding waits for a complete session list. Multi-run lanes share
  one preview tab. Active-tab reveal leaves room for edge fades so hover
  controls remain readable; physical scroll geometry accounts for negative RTL
  scroll offsets. Activation colors snap to avoid suggesting a slow switch.
- Rename retains the requested session id across activation and session changes.
  A stable field ref selects text once; menu focus restoration yields to that
  field. VS Code begins editing after menu closure returns focus.
- Native window-control clearances and height floors stay in physical pixels
  because interface font scaling must not place content under traffic lights.
  The headers themselves grow with the scale. Main, mini-chat and context panel
  windows send the measured height to macOS Electron
  (`useTrafficLightHeaderHeight`), which shifts the native traffic lights down
  to stay centered on the titlebar controls. The main window's control row
  reports only once the header has published `--oc-header-height`: before that
  the row has the stylesheet's fallback height. RTL mirrors layout while native
  controls remain on their physical edge.
- The titlebar control cluster mounts once above the sidebar and header. Both
  reserve its measured footprint, including overflow through scrollWidth; its
  width is capped to the sidebar so larger interface text cannot cover the chat.
- The sidebar resize target occupies the first four pixels of the chat or left
  panel so the sidebar scrollbar keeps its full hit area. The open sidebar
  needs no extra gutter. Closing it restores the outer window inset.
  It sits outside the clipped sidebar and cancels its width with a negative
  margin, so dragging and opening use the same sidebar width.
- The chat frame clips the theme backdrop to its own corners, including
  the docked work-status column. The layout wrappers
  allow the panel shadows to paint over the sidebar. The left and bottom
  slots still clip moving content, extending only the sidebar-facing edge
  for the shadow.
- Sidebar content stays mounted while closed and skips rendering after its close
  animation. Only its content landmark becomes inert; the surrounding column
  keeps its accessibility state, avoiding transcript accessibility reserialization.
- A sidebar drag resolves its overlay once and invalidates that reference on
  disconnection. Its local width override leaves React's maxWidth intact and
  clears only when the stored width and root variable commit together. Closing
  the sidebar mid-drag must release the drag even after its handle disappears.
- Sidebar transitions remain in classes so reduced-motion styles can override
  them. Hover peek leaves the column at zero width and accepts only a mouse;
  a file or selection drag at the edge is not a peek.
- Peek detection measures the edge below the titlebar without an intercepting
  element. Portalled menus and focused rename fields hold the sidebar open;
  matching roles inside the app root do not, because ordinary page controls use
  them too. Document exit handles a sidebar that slides under a stationary pointer.
- Project actions share one runner above header, dialog and palette, preserving
  output watches across views. Run observation is reference-counted, detects
  other clients' runs and pauses while hidden; a running action wins the header
  pick so its Stop control remains reachable.
- Action settings and trust belong to the project, while execution and discovery
  use the session checkout. Session lookup uses the store's own directory key
  normalization to avoid Windows path mismatches. Transient fetch failure retains
  known actions, and an unavailable saved pick falls back to the first action.
- A run an agent started through its tool comes from the server's listing with
  `agentSessionId` in its purpose; the run carries `startedByAgent` while it runs,
  and the header, menu and dialog mark it, so the user does not start a second
  copy. The user can still stop it from here.
- Repository actions require shared-setup trust before execution; declining runs
  nothing. The action chooser sets its highlight only on opening so updates
  cannot move the user's selection.
- Auto-discovery collects announced addresses without guessing one from a command.
  It waits for staggered servers, opens a sole candidate and offers multiple
  candidates. While offering multiple candidates it keeps listening so late
  servers remain selectable; opening a sole candidate ends collection.
- The host talks to a sandboxed shell that confines its child with `frame-src`
  to the entry URL or, for relay documents, no network frame at all. The shell
  accepts one hello and stops forwarding on a second child load. A sandboxed
  frame's origin and contentWindow alone cannot distinguish a remote successor.
  Payloads cannot choose another guest, overlay entry or directory;
  overlay children inherit their owner's actual directory. Paused or unapproved
  guests keep frames and effects down, including teardown toasts.
- Only the rail panel consumes parked items and clears badges. Strict Mode's
  second mount effect preserves the first consumption; off-screen execution
  neither consumes items nor clears badges, retains generation answers or
  acquires a microphone. Visible entries use panel/page entries; hidden execution
  prefers background.entry with panel.entry as the compatibility fallback.
- Closing the rail zone drops the item handed to its panel, so a reopen hands
  `null` instead of a stale item. Switching tabs, covering the panel, or the
  fit arbiter closing the zone to make room and giving it back keeps it;
  the mobile drawer does not pass `panelOpen` and keeps its item.
- A new guest document retires the previous document's generation waiters.
  Answers arriving after a document leaves are retained for the next listening
  frame. File delivery and command registration wait for hello; theme
  and session pushes cannot reload a file editor's contents.
- Catalog reparse alone does not request a new account. Package changes reload
  ordinary frames, but file editors defer them until reopening to preserve
  unsaved edits. Scoped authentication renews on navigation after expiry while
  healthy documents keep their in-memory state.
- Project switches retire header callbacks while mounted workspace observers and
  unrelated requests survive. Strict Mode reattachment precedes unmount cleanup;
  OAuth polling stops only when the frame truly leaves, so re-rendering during
  authorization cannot lose its result.
- A frame starts an agent turn only from focused user interaction inside that
  frame. Window activation alone is insufficient. A microphone ticket retires
  permission requests after closure, while active audio may continue behind
  another tab until the document, grant or extension ends.
- Shared extension surfaces acknowledge every received frame after attempting
  drawing, including decode failure, because withholding acknowledgment blocks
  later frames. Input batches and clipboard reads preserve socket order; copy
  reads after its chord and paste sends text. Focus suppresses host shortcuts,
  hover alone never takes agent control, and touch cancellation releases buttons.
- An unseen shared picture unmounts so it holds no socket and the service can
  idle; its docked extension page stays mounted. Page thickness respects its
  minimum and half-panel limit so the picture remains visible. Mobile popovers
  use modal sheets and close through user dismissal or an overlaid host dialog.
- `GuestBlockPopover`, mounted once by `GuestHosts`, draws the block that
  `useGuestBlockPopoverStore` asks for: the extension's block in
  `GuestPopover` (or `GuestPopoverSheet` on the phone) anchored to the host
  element that opened it, which is the popover's owner, so the shared
  controller, Escape, outside-click, owner-scroll and modal rules apply. The
  block call carries `placement: 'popover'`, so `PluginPane` and the machine
  bridge refuse `answerBlock` and accept `closePopover` for that block's name
  only. A machine's extension mounts `MachinePluginPane`. Both panes are
  pinned to the session and directory of the chat that opened the block. When the opener
  stands for a link, a host row under the frame shows the link and opens it
  through the route a click on it would have taken. The popover opens below
  the opener with its edge on the opener's starting edge (`align: 'start'` in
  `positionGuestPopover`), so it stays over the reply column.
- A focused `GuestPopover` gives the frame focus when it mounts and again when
  it loads, unless the user moved focus elsewhere in between. A block
  popover's frame mounts after the popover, once its chunk and document arrive, and
  focus given to an iframe before its document exists does not reach that
  document.
- The frame shell (`guestFrameShell.ts`) hands focus to the guest's own
  document through `contentWindow.focus()` when the shell receives focus or
  the guest loads. Focusing the guest's iframe element from the shell leaves
  the guest document without focus, so keys such as Escape would stop in the
  shell.
- VS Code owns its work-status column without mounting ContextPanel. Its
  bootstrap catches up with connection state posted before listener registration
  and completes only after live provider and agent loads; persisted catalogs
  cannot mark a cold start complete.
- With VS Code session tabs enabled, the sidebar uses the compact session list
  at every width and mounts no chat. The editor chat waits for its own session
  directory before selecting the restored session or a notification's reply.

## Decisions

### Why the header keeps the cost split in the tooltip

The total fits beside the context percentage. Keeping the session and
subagent breakdown in the tooltip keeps the header compact.

### Why lazy surfaces and not eager imports

Git, files, diffs, walkthroughs, settings and guest hosts load on demand because
their editor and view dependencies otherwise enter the startup graph. Successful
loads stay mounted where state must survive, and failed settings or surface
loads close so the next open can retry.

### Why movable keep-alive panes and not remounts

A closed side chat keeps its transcript mounted but inactive for 30 seconds,
because mounting a chat costs over 100 ms on the click. It goes sooner once a
reply it has not shown ends: kept, it would reopen on its old visit, at the end
of that reply instead of its start. Its composer still goes
once the panel has closed, so nothing hidden takes keys, focus, inserted text or
a newer draft. The whole chat goes at once when the main chat shows its session,
because the composer of a panel still sliding away holds the draft that chat is
about to read.

After a reload the side chat's first open was blank until its messages arrived,
and loading them early alone moved the whole build of the chat into the click.
`useMountedSideChat` loads the last side chat's messages 1.5 seconds after its
project opens and then, at a quiet moment, mounts it in the same closed state. It
reads its messages once and follows nothing until it opens. Every time a closed
chat goes, it is prepared again the same way: after the 30 seconds, after a visit
to another project, after the main chat showed its session, and after each reply
it has not shown, so that it stands at the start of that reply. Only one chat
waits this way, never one on another machine or in a stopped space.

Editors, terminals, walkthroughs and extension pages retain undo, sessions,
reading position and unsent form state in one detached host element. Moving
that element between zone bodies preserves their React state; moveBefore also
preserves DOM state where supported, while Electron webviews still reload on moves.
A pane's host element leaves the page before its content is cleaned up, when a
side chat has no size left to save its reading place from. `BeforeChatLeaves`
saves it before the commit changes the page. Removing the host last also kept
the place, but measuring mid-commit restyled the leaving chat on the click.

### Why a file editor keeps a slot per folder only for live frames

Each chat has its own folder, and the one `FilesView` followed it, so leaving a
chat dropped its draw.io or extension frame with the zoom, page and undo
history. `showFolderEditor` (`keptFileEditors.ts`) now leaves such an editor in
a hidden slot and gives the next folder a new one. Text files and previews still
share the slot, as they restore their place without a frame. At most
`KEPT_EDITOR_FOLDERS` folders wait hidden, because each can hold a whole
diagrams.net page; the one left longest ago goes first, with its unsaved canvas
edits.

- Slots render in the order they were created. Reordering keyed children moves
  their DOM nodes, and a frame that moves in the document reloads.
- A waiting view is `parked`: it stays on its own folder, ignores line jumps and
  close prompts, and saves nothing until its chat is back, when a waiting
  automatic save starts again.
- `FileEditorSlotPane` takes focus out of a hidden slot. `inert` alone does not:
  Chromium leaves the keyboard with a cross-origin frame that had it.

### Why an inactive extension pane is transparent and not hidden

An extension pane is a sandboxed cross-origin frame. Hidden with `display: none`
or `visibility: hidden`, Chromium treats it as not shown: on desktop the first
frame after switching back is the empty host surface (a blank flash, #6087),
and a frame mounted while the window was minimized stayed blank on every later
switch. `guestPaneVisibility`
(`guestPaneVisibility.ts`) keeps the inactive pane at `opacity: 0` with
`pointer-events: none` and `inert`, so it takes no clicks, focus or screen
reader attention, and Chromium still throttles its frame (no animation frames
while hidden). Measured in a dark-theme desktop window, switching between an
extension and Files or Context: 16 blank frames over 8 switch cycles with
`display: none`, none with `opacity: 0`; `visibility: hidden` passed the plain
switches but kept the frame mounted while minimized blank. This covers
extension panes docked in the desktop layout. A browser without native `inert`
(older WebKit, iPadOS 15) falls back to `display: none`, because
`pointer-events: none` alone would leave the frame in the focus order and the
accessibility tree. Built-in tabs are host React views and keep `display: none`;
the Browser tab keeps `invisible`; hosted mobile and Capacitor hide extension
panes in `MobileWorkspaceDrawer` with `hidden`.

### Why conditional measurements and not resize state on every frame

Zone area enters React state only while expansion or a binding ceiling needs it.
Sidebar-animation changes otherwise wait for settlement, avoiding repeated
renders of surfaces whose chosen size cannot change.

### Why direct drag styles and not inherited variables

Resizing writes the slot and card dimensions once per frame with transitions
disabled, measures once at drag start and holds dependent layout work until the
stored size commits. Inherited size variables would restyle the entire surface
on every pointer frame; interpolated updates would trail the pointer.

### Why a drag shield and not a document cursor

A window overlay supplies the cursor and intercepts embedded pages that would
swallow pointer events. Window-level release, cancel and blur handlers end the
gesture because capture alone can fail over iframes or disappear with a handle.
The file tree column's own width grip ends the same way: the tree ignores the
pointer while that grip is held, so a release lost to another window would
otherwise leave the tree dead until reload.

### Why the context message list shares the panel scroller

The summary and raw messages scroll together. Long lists measure the summary's
offset and each mounted row, retaining expanded JSON and keyboard focus outside
the visible range. Keeping all the previews mounted made every panel transition
restyle thousands of elements. A closed panel stops reading message updates
and catches up when opened.

### Why a critically damped spring for ContextPanel and not a 180 ms CSS ease-in-out transition

`ContextPanel` drives its outer slot size on `panelFrameLoop` with a critically damped spring (`bounce: 0`, duration scaled by `sqrt(width / 480)` clamped to `0.13s–0.23s`), keeping the inner card at its open width and fading opacity only across the last 15% near closed (`panelOpacity`). The fade is on the panel and the overlay stays mounted because, with an accessibility client attached, changing the card's own style or its children makes Chromium serialize everything in the card again: for a side chat of 2,300 elements 10 ms per opacity change and 12 ms for an inserted overlay, against under 1 ms for the panel's opacity and the overlay's `pointer-events` (2026-12-26). Mid-flight retargeting preserves velocity, a transparent overlay blocks pointer events while the card moves without flipping inherited `inert`/`pointer-events` mid-flight, and `content-visibility: hidden` skips the closed card at rest. In the desktop app a card holding a loaded browser page (`browserPagesZone` in `zoneHosts.ts`) is not skipped, because Chromium gives such a page no frame, and one created there no size, so agents could not use it. A 180 ms CSS `cubic-bezier(0.4, 0, 0.2, 1)` transition had a sluggish start, only ~10 frames across 640 px, an abrupt stop, and linearly faded the card across the whole travel.

### Why the sidebar's resize handle hides and does not unmount

The gaps beside the sidebar follow the handle (`.oc-sidebar-resize:not([hidden]) + div`).
Adding or removing the handle made the browser recheck everything after it,
2,600 elements when the sidebar opened. `hidden` reaches only the elements the
selectors name.

### Why settled interactivity and not immediate inert toggles

A side card that skips rendering while closed never becomes inert
(`useZoneCardRest`). Skipped content takes no clicks, focus or screen reader
attention already, while `inert` is inherited: toggling it restyled every
element in the card, 3,800 for the Git panel with one open diff, once after
opening and again after closing. A transparent layer over the card takes the
clicks while it moves, in both directions. `inert` stays on cards that keep
rendering while closed: one holding a loaded browser page, the `center`
variant, and every card in a browser without `content-visibility`. The left
sidebar's content follows the same rule (`Sidebar.tsx`).

Where it applies, most surfaces enter and leave inert after animation, keeping
inherited restyles and accessibility work out of its first frame. CodeMirror
enters interactively in the same commit as DOM reattachment and leaves with
detachment at settlement; separating these operations causes expensive
accessibility rebuilds. Rendered files follow the ordinary deferred path, and
self-focusing surfaces wait for interactivity. Inert alone supplies
accessibility hiding without a second pass.

### Why a separate focus target and not focus on the zone

An empty target outside the inert card receives opening focus. Focusing the
zone itself activates descendant focus-visible selectors across a large tree.

### Why clip overflow and not a hidden scroll container

The right slot clips both axes so tab reveal cannot scroll its wider hidden
content sideways. A size data attribute conveys
the target size without an inherited CSS variable that restyles descendants.
The zone and its card take their size as literal widths for the same reason:
the zone's size used to be an inherited custom property, and every expand or
collapse restyled the whole surface inside, 10,000 elements for the Git panel.

### Why local titlebar width publication and not a root variable

The changing control-cluster width is published only to its two spacer readers,
including readers that mount later. Sidebar open width and header height need
root publication, but only when their settled value changes, because inherited
root variables restyle the entire transcript. ResizeObserver supplies header
height directly so sidebar animation does not force layout reads.

### Why native header drag listeners and not React bubbling

Portalled toolbars sit in the header DOM while their React events follow a
different ancestry. Native listeners cover the header's empty drag regions
without taking buttons, fields or strips that already own their gestures.

### Why zone drags use pointer capture and WindowMouseSensor

Releasing a pointer outside the window without capture drops the release event
and leaves `useZoneDragStore.drag` populated until reload. Header drags and
drag-out gestures capture the pointer once the overlay opens, check the primary
button mask on every move, and cancel on Escape, window blur, pointer cancel,
hidden document or unmount. Both place the surface by the release coordinates,
because a release can land away from the last move; `pointerup` arrives before
the `mouseup` or `touchend` on which dnd-kit finishes the gesture. Tab strips
and the context rail pair `TouchSensor` with `WindowMouseSensor` because
`@dnd-kit/core`'s stock `MouseSensor` ignores window blur and moves arriving
with no button held. After a cancelled drag `WindowMouseSensor` swallows only
the click that follows its `mouseup`; an earlier click came from the keyboard.

### Why one native no-drag region for the session tabs

Electron can count a tab's no-drag rectangle even where the scroller clips it.
While the tabs overflow (`data-tabs-overflow`), the scroller supplies one
bounded native region so hidden tabs cannot block window dragging in the
sidebar. The region is inherited, so the tabs' content element, which is as wide
as all tabs and moves with the scroll, resets it along with the tabs; otherwise
its unclipped box takes the sidebar's top strip back. Every gap that lies inside
the viewport (`data-gap-in-view` on the slot after it, set on scroll and resize)
gets a full-height drag region of its own, the slot's `::after`, apart from the
separator's `::before`. Gaps move the window at the start and after scrolling,
next to a clipped tab too. A strip that fits keeps per-tab regions and its gaps
drag through the header. Tab controls keep their no-drag class for the header's
gesture handler; open dialogs and menus turn the gap regions off like the
header's.

### Why the tab strip clips its content and not only its viewport

A dragged tab is translated inside the scroller, and that translate counts
toward the scroller's scrollable overflow. Edge auto-scroll then chased it:
scrolling moved the tab further under the pointer, the tab's larger translate
extended the range again, and the bar slid away indefinitely before snapping
back on release. The tabs sit in one content element that clips to their own
width, so the scroll range stays at the last tab and auto-scroll stops there.

### Why the lead mark sits before the title and not at the tab's end

The one-line sidebar row puts the flag before the title, and the tab is a
one-line row, so the mark sits on the same side in both places. It goes after
the project icon rather than in its slot: the close button takes that slot on
hover, so a flag there would push the project identity aside or vanish under
the close button.

### Why grouped hidden settings and not a visible allowlist

A hidden set lets future surfaces appear for existing users. The editor retains
unavailable registry entries so runtime differences do not erase choices, and
its keyboard bridge forwards arrows that the popup stops before dnd-kit sees them.

### Why a virtual file tree and not every expanded row

Only nearby rows enter the DOM, keeping large repositories' restyle and
accessibility work outside zone-opening animations. Dragged, focused and
animating rows remain mounted to retain dragend delivery, focus and continuity;
the virtualizer owns anchoring, so browser scroll anchoring stays disabled.

### Why the tree hook returns rows and not the virtualizer

React Compiler skips `useVirtualFileTree`, which calls `useVirtualizer`, but
compiles `SidebarFilesTreeContent`. Reading `getVirtualItems()` from the stable
virtualizer object inside the component let the compiler cache the row list,
so a rerender the virtualizer asked for drew the old rows: the tree stayed
empty after its tab came back. The hook hands the component values that change
with the range (`virtualRows`, `totalSize`) and the stable `measureRow`.

### Why a zero row height keeps the last size and not the measurement

An inactive context tab hides its pane with `display: none`, and the rows'
ResizeObserver then reports a height of 0. Cached, those zeros stacked every row
at the top of the tree once the tab came back, and the shared measured height
fed 0 into the estimate of rows never mounted. A row is never 0 px tall while
shown, so a 0 measurement keeps the row's cached size (or its estimate).

### Why remembered tree widths and not mounted-row widths alone

Widths remain keyed by path while rows leave view so horizontal scroll cannot
snap back. Width writes wait a frame outside ResizeObserver; row changes prune
old paths and remeasure from the pane width, restoring clamped scroll before
paint. Virtualization waits for its scroller, new rows use measured heights,
and selected files reveal once after ancestors load and the tree is visible: a
row already on screen keeps its position (a partly clipped one is nudged into
view), while a row off screen lands centred.

### Why independent cached listings and not resetting the tree

Per-root cached children survive close and reopen, with independent state
references and synchronously retained loaded-path metadata. Cache reads reflect
user attention for LRU eviction; render writes do not. Unpopulated roots leave
on unmount, while populated roots retain their data. Refresh keeps visible
children, loads parents before children with bounded concurrency and invalidates
stale scopes; cancelling a queue still allows started same-scope reads to cache.
File changes reload visible eligible listings and invalidate hidden ones for
their next expansion, preserving unrelated folders.

### Why native drag recovery and not delayed draggable activation

File rows stay draggable because Chromium fixes eligibility on the first mouse
move. A targetless micro-drag ending near its origin becomes exactly one click,
and drops within that slop cannot move a neighboring row. One native drag at a
time permits shared drag state; drop-time data must match the recorded source
so an abandoned gesture cannot move an entry. Search results only attach to
chat, and touch retains scrolling and opens pinned tabs without double-click.

### Why row-local menus and precomputed Git marks

Each row owns menu state so opening one menu leaves sibling renders unchanged.
Git path and directory marks are indexed per status update so rendering each
node does constant work, even in deeply expanded repositories.
