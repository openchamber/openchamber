# Session Sidebar

Sidebar code is organized by the business object it owns. Shared contracts are
kept at this root in `types.ts` and `utils.tsx`.

- `shell/` owns sidebar chrome, navigation, search, confirmations, and switcher effects.
- `list/` owns global-first session collection, directory bootstrap demand,
  layout-owned synchronization, authoritative cleanup, and nearby-session prefetch.
- `projects/` owns project zones, grouping, ordering, scroller behavior, project
  view state, repository state, and worktree presentation.
- `sessions/` owns session rows, row actions, expansion, ownership, and activity indicators. Collapsed headers and Show more controls share one indicator for their hidden sessions: a pending permission (shield) outranks a pending question, which outranks a running turn, which outranks unread. Pending requests are read from the cross-directory `global-blocking-requests` index, so a project never opened in this launch still shows them; running and unread come from the global status index and the global session store.
- `recent/` owns the In work and timeline row projections and session
  locations (the name predates the removal of Recent).
- `folders/` owns folder DnD, bulk actions, archived folders, and folder UI.
- `sessionSidebarRowModel.ts` owns the ordered, mode-neutral projection for
  Chats, In work, projects, groups, folders, sessions, status notices, empty
  states, and reveal controls. `SessionSidebarRows.tsx` is the shared desktop
  Web, Electron and VS Code sidebar row renderer. Normal and committed-search modes use the same
  model and the same `@tanstack/react-virtual` instance.

A sidebar search answers with one flat list instead of the tree. The row model
in search mode lists the active matches best first (titles that hold the words
as typed, newest first; then conversations on a branch that holds them; then
conversations found only by a message), the first fifty with a Show more row for the rest, then an
Archived caption with every archived match found. The caption opens with the
widest gap, as a zone's does, and on the desktop holds at the top of the list
while its matches scroll under it. Each block ends with its own
pager for more message matches; the active block draws it once its loaded
matches all show, so a block never ends with two buttons. The active block
shown whole folds again when the search is cleared or changed. What a session started (a subagent, a
workflow's agent: any session with a `parentID`) is left out, by title and by
message: it is part of its parent, and such sessions outnumber the user's own.
Project and folder names are not searched: every row already shows its
project, and a project's name would list every conversation in it. No zone, project, worktree or folder row is drawn while a
search is active, and the browsing tree is not recomputed per query: clearing
the field shows the tree exactly as it was. Each row leads with the mark of
where the conversation lives (its project's icon, a folder for a directory
outside every project, a chat bubble for a chat), ends with how long ago it
changed, and shows the matching excerpt under the title.

In VS Code session-tabs mode, the sidebar opens rows and new drafts through the
extension host. It skips automatic project chat selection, so switching or
expanding a project does not open a tab by itself.

The search covers the global active and archived cache, which does not
bootstrap directories or load transcripts. `resolveSidebarSearchScope` admits a
conversation by its directory: any known directory, any folder under a
project or one of its worktrees, and any folder under another machine's checkout
or worktree the sidebar files under a project. Known directory keys and candidate paths use
the same path normalization, including raw Windows managed-chat directories.
VS Code keeps to its exact workspace directories for metadata search, and
`useConversationSearch` marks message search unsupported there before any
request; with no directory known the hook stays disabled, so an empty directory
list cannot become a request for every directory.
The search text and its scope are plain state of the sidebar (and of the
phone's sheet for its own field); nothing is stored. Excerpts and other message
matches open through `openSessionLink`, so opening an archived match does not
restore it. An unknown total from the shared hook stays null; a loaded page
length is never an exact total.

Expanded message matches belong to the query, scope, reasoning policy,
indexing preference and runtime identity. Changing any of these collapses the
expansion synchronously and unmounts its request owner. Disabled content leaves
no excerpt or other-message action. A failed extra page keeps its prior hits,
reports the error in the field's status mark and leaves the pager available
for retry.

The selection registry preserves lifecycle for rows without a cached session
using their explicit archived boolean. It does not invent a full session or an
archive timestamp. A complete session record takes precedence when one is
present.

### Why search is a flat list and not the tree filtered

The first version projected matches over the project, worktree and folder
tree: ancestors kept, headers forced open, message-only matches appended under
their project, archived ones in each project's archive bucket. The best match
then sat wherever its project happened to be, several levels deep, and a
search across many projects was mostly headers. A flat list puts the best
match first and names the project on the row with its icon. It also keeps the
tree out of the per-keystroke work.

### Why archived matches are a block at the end and not a filter

Searching for an old conversation is the main reason to search at all, and the
user rarely knows whether they archived it. A lifecycle filter made them
guess, and remembered its last value. Archived matches are always found and
listed after the active ones, so they never push the active ones down. The
block is not folded to a first few: nothing follows it, and a Show more for
loaded rows next to the pager for further ones read as two of the same button.

### Why each block asks for its own message matches

`useSidebarConversationSearch` runs the shared hook twice, once per lifecycle.
One request for both answers newest first, twenty at a time, and archived
conversations are usually the oldest: they arrived only after paging past
every active match, so the Archived block looked empty for a conversation
found by a message. With a request each, the block fills at once and pages on
its own.

### Why a rebuilt session list starts no new content request

Any session changing (a running one does several times a second) rebuilds the
metadata list passed to `useConversationSearch`. The hook keys its request on
what the list holds, the matched ids, and reads the list itself through a ref.
Depending on the array restarted the request on every rebuild: the message
matches left the list and came back, and the shorter list pulled the scroll
position to the top.

### Why search ownership has its own index

The normal ownership index receives archived records separately and keeps only
their top-level sessions in sidebar archive buckets. Search indexes every active
and archived candidate in its primary input, including archived children of a
deleted managed worktree, so each row can name its project. The normal index
and `createSessionOwnershipIndex` keep their archive bucket contract.

### Why search admission waits for the chats root

Search admits a chat by its folder, and a folder is known as a chat only after
the server names the chats root, which can arrive after the session list. The
admitted directories depend on that root, so chats join a search when it lands
instead of staying out until the session list next changes.

### Why known directory keys are normalized inside the scope

Callers hand the scope directories as they got them; a managed chat's folder
comes as OpenCode reports it, with backslashes on Windows. The scope normalizes
those keys itself, once per scope, rather than each caller. The normalization
is a local admission check: it decides which conversations the sidebar search
shows, and no request carries the normalized keys. A Windows chat missing from
search results is filtered here.

- `list/useSidebarGroupStatus.ts` subscribes to project and standalone Chats
  directories together. Chats uses the same `activity:chats` identity for status
  and row projection, including a Chats-only sidebar. An unresolved global list
  keeps unopened groups loading; a global failure exposes Retry against the global
  loader, without bootstrapping a directory. A complete global snapshot or complete
  active-directory coverage stops loading independently of initialization. Archived
  groups require global coverage. Directory failures keep their retry/access actions.
- Root session right-click and overflow menus expose `Move to`: a submenu
  that opens with `Another project…` (the Move session dialog), then lists the
  canonical primary and linked worktree destinations, with the current
  target disabled, and a separate `New worktree...` action. Opening the submenu
  refreshes the worktree topology. Moving transfers the full idle subtree. Clean
  and non-Git sources move session-only; a dirty Git source prompts to move only
  the session, move all source changes, or cancel. Descendants move first without
  changes and roll back session-only if a later descendant fails. The root moves
  last and carries source changes once, which prevents rollback from replaying the
  transferred patch into the source.
- Failure cleanup: a worktree created for the move is removed only after a
  definite failure. When the change-carrying request fails without confirming
  its outcome, that worktree is KEPT (it may hold the only copy of the user's
  changes), both directories are refreshed authoritatively because the session
  may have moved server-side, and the toast points the user at the destination.
  Existing destinations are never removed; they get the same guidance.

`MainLayout` and `VSCodeLayout` call `useSessionListSync({ isVSCode })`
unconditionally. The hook is the only bootstrap demand owner and publishes
only the current directory and the selected session's directory; it also
refreshes newly added topology, coalesces control events, and performs
authoritative cleanup. Root-level `useGlobalSessionsPolling` remains the only
global poller (initial load, ten-minute snapshot, head check after a stream
gap), with bounded startup recovery.
`useSessionListSync` must not create a second global polling lifecycle.

The global sessions cache is the complete source for active and archived
coverage. Raw active and archived IDs suppress directory fallback copies, even
when archive display filtering leaves the archived record out. Initialized
directory stores only supply sessions missing from that cache. Live busy and
retry state comes from `global-session-status`, never from the global cache or
persisted history. A failed global or directory fetch keeps existing data; it
is never treated as an authoritative empty list.

Activity indicators use `SessionActivityIndicator` in project and timeline rows,
header tabs, switchers and collapsed aggregates. Each state is a static icon:
the session's own run is `circle`, a pause held open by a background subagent
is `robot`, one held open by a background command is `terminal`, an agent that
ended its turn to wait on its pull request (`sync/pr-watch.ts`) is `circle`
again, because a linked pull request already puts `git-pull-request` on the
row, and only the tooltip tells it from a run (all info color;
`useSessionTurnActivity` in `sync/global-session-status.ts` decides, the
session's own run first, then the subagent, the command, the pull request), and
a finished unseen turn is `checkbox-circle` (success color). Collapsed
aggregates show only running or
unread. The local Appearance preference `animatedActivityIndicators`
is off by default. Each active state has its own
animated glyph, including a pulsing dot inside the running circle and a
heartbeat for directory actions. The icons animate even when the OS requests
reduced motion. Failed and unread marks stay static. The
same preference makes the live status text in the transcript shimmer
(`components/ui/DOCUMENTATION.md`). A permission
or a question waiting on the user is one warning-colored glyph (`shield`,
`question`) with no tinted pad, on rows, aggregates and the phone. The shield
fills and fades, and the question mark rocks inside its circle. These two
marks respect reduced motion and the animated indicators switch. While one
waits, the row hides its running mark and elapsed counter: the session is
stopped on the user, and blue beside blue hid the request (maintainer,
2026-10-29). The counter reads the turn's start from the store, so it comes
back at the right time. Colors carry state only: info while it runs, success
once it waits to be read, warning while it waits on the user; the pin and
other non-state marks are muted. A session
row's title carries its state too: semibold at full strength while a finished
turn is unseen or a permission or question waits on the user, full strength
while it runs, a step below otherwise (`oc-title-rest`); the active row keeps the selection colors. The display
store is at version 10 (v10 dropped the Recent toggle): missing preferences inherit the default during hydration,
while an explicitly saved choice survives reload.

Full-app active records remain in the collection when their directory is no
longer in known topology, such as a deleted worktree. Grouping first uses
configured project/worktree ownership, matching a directory inside a worktree to that worktree. It may then use authoritative OpenCode
project metadata only when that project's canonical worktree maps to a
configured project root. OpenCode's catch-all `global` project id is excluded
from that bridge: it is shared by every session whose directory resolves to no
configured root (non-git directories, `C:/`, subagent workspaces), so mapping it
would file unrelated sessions under whichever project owns the id. This fallback
changes display ownership, not the session's real directory used for routing.
Records with no resolved owner have no guaranteed project group; a subsession
among them still nests under a parent the sidebar shows
(`keepKnownSessionsWithDescendants` in `list/sessionCollection.ts`), so an
agent's worker whose worktree was removed stays under the agent. VS Code keeps
exact workspace-directory scope and does not use the fallback. In work and
the list by time use this same ownership resolver, on the phone too; rows keep
the session's own directory while taking display ownership (project id,
labels) from the index.

### Why a nested repository's session has an ordinary project row

A registered folder can contain several Git repositories. When a root session
is in an external linked checkout of one of them, the folder lists the session
under its own root. The nested repository's Git worktree list establishes that
relationship. OpenCode's project ID alone would also match an unrelated clone.
In work and title search use the same association; opening the row keeps the
session's recorded directory. The checkout does not become a configured project
or a manageable worktree of the containing folder. VS Code keeps its workspace
scope.

This is the one exception to "top-level sessions outside registered projects
stay hidden" (maintainer decision 2026-11-24). A separate clone that shares the
repository's OpenCode project ID stays hidden, because Git does not list it. A
checkout whose folder trust the user declined stays hidden too: declining drops
the association, as it keeps any other declined folder out of the lists. Other
root sessions outside every registered project stay hidden as before.

Web and desktop show the sections in the order the user arranged them: by
default managed Chats, then Pinned and In work, then the projects or the list by
time (see One view). The user's own sections, groups of projects and Pin to
lists are in `sections/DOCUMENTATION.md`. There is no Recent zone any more (removed
2026-10): In work holds the works in progress, and the list by time answers
"what was I doing" across projects. Chats use
their shared managed root for folders and never expose worktree actions. Project
display can be all projects or one selected project; Chats, Pinned and In work
keep their global scope. Rows that span projects are labelled "project · branch"
through `resolveSidebarSessionLocations` (live root branch included). A
session of an isolated space has the space's name where the branch goes and
`place: 'space'` on its location, so the zone rows of the desktop and the phone
mark it with the container icon the space's group carries, never with the
branch icon. A session on another machine is built exactly like the same
local row plus one mark: `place: 'machine'` (from the session's own folder)
puts the server icon in front, the machine's name goes in `machineName` and
shows only in tooltips, and the branch is the branch the machine's checkout is
on. The machine reports no branch in its project list, so the row reads it from
the machine's own Git status through the hub (`hooks/useMachineBranch.ts`, which asks
once per folder and shows nothing for a detached head or a folder that never
answered). A one-line row leads with its marks in one order on every row
kind: a lead's face, then the place (server or space icon, named in its
tooltip, "Machine: <name>"), then a work row's kind (worktree or space icon),
then the title. The face goes first so every lead's face, local or on another
machine, sits in the slot and the faces line up down the list. Every mark is a 12px glyph in a 14px box with the row's 6px
gap. The first mark sits in the tree slot and a subsession or work chevron
covers it on hover or focus; the others follow it, so each extra mark starts
the title one icon further in than its siblings. The row's end marks are no
place for the place icon: they fade under the hover actions, so its tooltip
could not be reached there. A two-line row reads "server, project, branch",
never the machine's name as text. The phone keeps the same order, with its
chevron always in the slot and every mark after it. The phone lists the same rows
(see The phone). VS Code excludes
worktrees and, when a workspace folder is open, managed Chats. Empty VS Code
windows show Chats. Folder windows retain their workspace-scoped grouped list
and inline archived buckets. In empty windows the archived toggle shows a Chats
archive bucket containing top-level sessions only. Restoring a root restores
its archived descendants through the shared action. Web, Electron, hosted mobile
and Capacitor keep their existing Chats and Archive views.

A project lists its worktree works among the works of its root, not in a
block after them: the row model (`mergeWorktreeEntries` in
`sessionSidebarRowModel.ts`) puts each at the place of its most recent
session in the shared lifecycle order (`sessionOrderIndex`), so a worktree
someone just worked in leads the list as a session there would. Its archived
sessions count too (`buildWorktreeArchiveAnchors` in `works/sidebarWorks.ts`,
`worktreeArchiveAnchors` on the row model, and the list by time through
`orderSidebarWorks`): archiving the newest session in a worktree is not work,
so the worktree keeps the place that session gave it instead of falling to
the next one's, and a worktree whose sessions are all archived stays where it
was. A worktree spends one slot of the root's Show more limit, like a run; one
that never had a session closes the list, the newest first (`useSessionGrouping`). An isolated
space is listed the same way: it is a work of its own (see Works). Worktrees and spaces filed
in a folder stay in the folder; the archive bucket follows the list. There is no worktree sort and no worktree dragging, on the phone either:
its project editor lists the worktrees in the topology's order, with Delete.

Every other list of projects shows them in the sidebar's order through
`list/useProjectsInSidebarOrder.ts`: Settings > Projects, the project
selector of the Settings pages, the composer's project picker until a search
is typed, the move-chat, scheduled tasks and install-skill pickers, the
tracker project mapping, usage stats and the issues board. It applies the same
`sortProjectsByOrder` with the stored sort, as every sidebar does, and for `recent` ranks by `rankByLatestActivity` with the sidebar's
ownership rules over the global session list, archived sessions included; a
live session the global list has not picked up yet counts once it does. It
reads sessions and spaces only in `recent` and only while its list is shown
(`enabled`), keeps the last order while a closing popup fades, and does not
hold the order under the pointer the way the sidebar does. Search ranking keeps its own order; the
command palette lists projects only for a query, so it does not use it.

## The phone

Hosted mobile and Capacitor list the same works as the desktop. The phone's
drawer (`apps/MobileSessionsSheet.tsx`, also the iPad's sidebar) mounts
`SessionSidebar` with `phone` set: the collection, its topology and the row
model are the desktop's, and `view.renderList` hands the rows to
`apps/mobileSidebar/MobileSessionList.tsx`, which draws them with the phone's
own row components in the shared virtualizer (`SessionSidebarRows`, the
disclosure animation included). Only how a row is drawn and used differs, as
the maintainer decided on 2026-10-24: a phone has no hover, no right click and
no Shift.

- The drawer keeps its header (close, Add project, the display menu, More,
  New chat), the search field over the list, Reorder projects, the footer and
  the dialogs a row opens (project edit, new worktree, worktree delete). Pin
  on a session or worktree row, once the user has a pin list of their own,
  opens the Pin to sheet (`MobilePinToSheet`) with its New pin list dialog;
  `SessionSidebar` mounts both in its `phone` branch, since nothing else on
  the phone renders the request `requestPinTo` stores. The
  display menu holds Grouping (by project or by time, `sidebarGrouping`), the
  project sort while grouped by project, Show pinned section, Show In work,
  "Also show in work under projects", Detailed rows, "Group sessions in
  worktrees", "Name worktrees by
  branch" and Reorder projects. Chats
  shows while the per-surface show-chats setting is on, which Settings owns
  (#5354); the header's New chat starts a chat, so Chats has no "+" of its own.
  More holds the pages the list opens, as the desktop's Pages section lists
  them: Overview, Issues and PRs, Scheduled tasks, Archive, Stats. The footer has the
  connected instance on the left (the app), a pending web update and
  Settings, the one filled button, on the right (maintainer, 2026-10-29:
  the phone follows the desktop's sidebar). The iPad's sidebar keeps the search field behind
  a toggle at the header's leading edge, as the desktop does; closing it
  clears the query. The phone's drawer shows the field at once.
- What a pointer does on hover or with a right click, a thumb does with a
  swipe (`MobileSwipeActionsRow`, one row out at a time,
  `mobileSidebar/mobileSidebarState.ts`): a session reveals archive, pin and
  Track or Done (top-level rows), delete (two taps), rename and Copy ID (Copy
  session link sits in the long-press menu, since the swipe has four slots); a
  worktree work Done or Track, Rename, Archive worktree and Delete (its
  dialog); a run Done or Track, Open overview, Rename and Archive run; a draft
  Discard, without asking; a project Remove (two taps) and Edit; a space work
  Done or Track and its actions sheet, which also says what its state mark
  stands for. A long press on a session or worktree work row opens its menu
  (`mobileSidebar/MobileRowMenu.tsx`, Base UI's context menu): Mark as read
  or unread, which has no room in the swipe, then the row's own actions
  without delete, which keeps its two-tap confirmation in the swipe. A
  session row's menu ends with the extensions' session actions, which the
  desktop lists under Export (the phone has no submenus). The
  click the finger's release sends is dropped, so the press never opens the
  row. The rows share their behaviour with the desktop's through
  `useWorktreeWork`, `useRunWork` and `useSessionDraftRow`.
- Alt+click on a session row, a work row or a header tab toggles its unread
  mark without opening it; Shift+click on a session row or a header tab opens
  the session in the side panel (`components/session/sessionSidePanel.ts`).
  The menu's Mark as unread item shows the Alt+click hint.
- A tap opens what the row stands for and closes the drawer. The chevron is
  always shown, since there is no hover to reveal it: in the slot of a
  one-line row, over the second line's first icon of a two-line row, in a
  thumb-sized target. The live state sits on the right before the time on
  every row, and the marks before it come in the desktop's order (the done
  hint, the goal, the PR, the requests waiting on the user, the pin). No row
  shows a date, as on the
  desktop: the list is ordered by recency, and the list by time heads its
  days the desktop's way (see "Day headings in the list by time"); a turn's
  duration shows while it runs and until it is read.
- Detailed rows are on by default on the phone (store v12; a phone that was on
  the old List keeps two lines). Rows start near the edge, as the desktop's
  do: a two-line row's text 12px in, a one-line row's slot there and its text
  20px further (`mobileSidebar/mobileSidebarGeometry.ts`); the tree guides
  follow. The old 32px inset under the project tile went with the tree it
  served (maintainer, 2026-10-24). A two-line row takes the desktop's 6px
  above and below; a one-line row keeps the phone's 36px floor for a thumb.
- The drawer has one gutter, 12px on both sides, the New chat button's: the
  header's buttons, the search field, the section headers, the rows and the
  footer all end there. Captions (the zones and Projects) are the desktop's
  bare muted word with its chevron after it, always shown; a project header
  puts its icon in the column of the rows' chevrons and states and its label
  at the rows' size and medium weight (maintainer, 2026-10-29). Headers are
  40px tall for a thumb. Rows are rounded tiles, as on the desktop, not
  bands across the screen. The selected row takes the
  desktop's selection fill and title colour, painted over the row's opaque
  background (`MOBILE_ACTIVE_ROW_CLASS`): the selection token is translucent,
  and as a background it let the swipe actions behind the row show through.
  The actions are also hidden (`visibility`) whenever the row covers them:
  while a header opens or closes, WebKit stops painting the sliding and fading
  rows over their actions, and every row below the header showed its buttons
  through its text.
- The phone shows folders and folds them, but does not create, rename, delete
  or file them: folders are edited on the desktop or the web.
- Search filters the list in place, as on the desktop.
- Each time the drawer opens, the row of what is on screen (the run, the
  session or its folded work, else the active project) scrolls into view.
  The iPad's sidebar counts as open while it is shown; it stays mounted while
  hidden, as the phone's drawer does.
- Because the drawer's list is always mounted, it owns worktree discovery on
  the phone and the iPad (its `SessionSidebar` lists every project's
  worktrees and refreshes them on `worktree-changed` and `session-created`);
  `MobileApp` no longer runs a discovery of its own. It also re-lists every
  project after the event stream reconnects or the app returns to the
  foreground, because a worktree created while the stream was down sends its
  only event into the gap.
- Opening a new worktree from a project header leaves the active project as it
  is: the dialog takes the project as a prop, and a changed active project
  would make the list open that project's last session behind the dialog.
- The phone reads no session ahead (`useSessionPrefetch`): every speculative
  history read costs mobile data, and its list never did.


### Why reconnect re-listing belongs to the sidebar

A worktree created while the phone was away sends its only `worktree-changed` event into the gap, and the event stream does not replay it. The list therefore forces the same full discovery it runs on mount after `event-stream-ready` and after a foreground return, rather than starting a second topology owner in the sync layer. The forced read bypasses the 30 second list cache; keeping one owner also keeps the loading and error status, the raw topology scope, and the unresolved-project retry in one place.

A ready event that arrives while the page is hidden waits for the first visible return and is coalesced with it, so a quick return after a hidden reconnect still gets one fresh read (`hooks/worktreeTopologyRevalidation.ts`). A window focus that follows neither a hide nor a reconnect reads nothing; each new hide and return reads again, however soon after the last read. The full re-list keeps a checkout's client-tracked `pending` or `invalid` status, as the targeted refresh does, because Git's listing calls every registered checkout ready. Each project's read takes its own slot in the background network lane (`readProjectWorktrees`), so many projects never read at once. A project whose read fails keeps its previous worktrees, and its next read, whatever triggered it, bypasses the cache again (`createWorktreeDiscoveryForce`).

### Why a new model can skip scroll anchoring

Loading child records can replace the model without moving a single mounted
row. When every candidate has the same key, start and size, reading viewport
geometry after the commit forces layout for no scroll correction. An explicit
held row still takes precedence.

### Why project trees resolve lineage globally

List changes that a server event batch brings show a frame after the open chat (`hooks/useAfterChatPaint.ts`). A turn that starts or ends changes the chat and reorders the whole list, and drawing both in one frame drops frames of the chat's own animation. The list takes a held change in steps, a frame each: the new sessions, archive, hierarchy and ranks; what is worked out from them; the projects; the indexes of their rows; which rows each section lists; the entries of those rows; the rows. Every step draws from one held set, so a render never mixes new ranks with old sessions. One step runs per frame, in order, and a newer change starts only after the last one (`lib/timing/afterPaint.ts`). What a step changes elsewhere while it draws is held too. A value that feeds a later step has to pass through that step's hold: read straight from an earlier one, it builds the rows again in every step. A change made outside a server batch, such as a pin, rename or archive, shows at once and takes along whatever was waiting. A hidden window does not wait for a paint, and a wait already begun when the window stops painting ends after 100 ms (`lib/timing/onNextPaint.ts`).

A new order alone does not rebuild what it leaves as it was: ownership is worked out from the unordered sessions and only regrouped (`orderSessionOwnership`), a project whose sessions kept their order and records keeps its section, and a work's facts are read when a section filter asks for them (`sections/workFacts.ts`).

The shared project tree checks parent presence against the global active and archived cache plus the merged active session list. Child expansion uses the lifecycle-ordered global graph. A child whose parent is known renders only beneath that parent, even when its own directory belongs to another project or worktree. An archived parent or intermediate never allows an active descendant to become an independent root. Project buckets contain roots only, so children do not consume root pagination or make a child-only worktree expandable. Temporary `/btw` forks and archived children remain hidden. A hidden `/btw` fork has no `parentID`, so its origin row reads the fork through the parent's `btwSessionID` metadata: the fork's running turn marks the origin row, collapsed header and worktree work row, and the fork's session supplies the running timer. Workflow agents (`metadata.openchamber.kind === 'workflow-agent'`) stay in the tree but get no rows, and neither does what they started (`listedChildren`): one run can start a hundred, and the run's card and Workflows panel list them. Their pending requests and activity still count for the row above, so an expanded parent's badge scope includes them (`selectBlockingBadgeSessionScopes`). The two session switchers build their trees the same way (`collectSwitcherChildren` in `shell/useSwitcherItems.ts` keeps every child), and take their child rows and chevron from `listedChildren`, so a run blocked only by workflow agents shows the mark and keeps no expand control. The desktop switcher's expansion to the open session (`findSwitcherItemAncestorIds`) follows the same listed children, so opening it on a session without a row expands nothing. The display option `showSubagentSessions` (sidebar display menu, Settings → Sessions) withholds the same way: every session an agent spawned (`parentID`, `isSubagentSession`) loses its row, and a parent left with no listed children loses the expander, while reviews and promoted btw sessions keep their rows; under a hidden subagent its whole branch goes with it, folders and Pinned included. A row's badge covers its own session and every descendant without a row of its own (`collectRowBadgeNodes`), so a hidden subagent's permission or question shows on the nearest visible parent, expanded or not, on desktop and phone alike, and a listed child still reports its own. Clicking the badge opens the session that holds a request of that kind, in tree order: the row's own session first, then its descendants without a row (`findBlockingRequestTarget` reads the same stores the badge reads). It opens that session in its own directory, which for a worker in another worktree differs from the parent's, and brings the request (`revealRequest`) or the waiting page (`revealWaitingPage`) into view, as a request toast does. While multi-select is on, the badges stay plain marks and a click on them toggles the row. When the open session has no row of its own (a hidden subagent, or a child under a collapsed row), the nearest visible row above it takes the selected look, as a folded work does (`useShowsOpenHiddenSession`); the row's own unread mark and hover prefetch still go by its own session, and the phone's drawer scrolls to that row when it opens, ahead of the worktree header above it; the header stands in only while its group is folded (`apps/mobileSidebar/mobileCurrentRow.ts`). Selection still uses each session's own directory. VS Code applies the same rule after its exact workspace filter.

Bucket-local lineage promoted cross-project subagents to independent rows and left their parent without an expansion control. The missing-parent fallback applies only while both active and archived sources lack the parent, and clears when either parent arrives. When children are windowed (`sync/DOCUMENTATION.md`, *Child sessions on demand*) the server's child index counts as a source too: a parent the window does not hold, such as an archived run whose workflow agents stay active, is still a parent while the index lists it, and until the list load has decided windowing and the index has loaded, a held child of an unknown parent is no root either (`nestedSessionIds` in `list/sessionCollection.ts`, `isChildPlacementPending`). That wait ends when the index read has used up its retries, so an index that stays unavailable gives such a child the missing-parent fallback instead of hiding it until the next list load. Before that, the agents of a run archived while another project was open showed as top-level rows, through every reload, because no list carries an archived child. The project-section cache tracks each project's visible ancestors and descendants, including their order and record identity, so a lineage or same-ID semantic change rebuilds the affected trees without replacing unrelated project sections. The tracked list repeats a child it already holds, such as a review that comes before its origin in the project's session list, at its place under its parent, so a reorder of a parent's children rebuilds the tree too.

### Why hiding spawned sessions keeps them in the tree

Hiding a session an agent spawned is a display option, not a change to the tree. `listedChildren` withholds the row, and the parent keeps the `children` it always had, so its pending badge and cost roll-up still cover the hidden runs. The badge leads to the hidden run: a click opens the subagent that waits. The parent's chat shows its subagents' permissions and questions only from its own directory and never shows their waiting pages, so a worker in another worktree, or a page a subagent waits on, could not be answered from there. The parent row's activity and timer are the parent's own turn, which runs while its subagents do. Dropping them from `childrenMap` instead would quietly change archive and delete cascades, export, Move to worktree, and the cost the parent reports. A spawned session whose parent is missing from the cache never becomes a root row while the option is off, in project groups and in Chats alike (`listedAsRoot`); with the option on it keeps the missing-parent fallback above.

Both project display modes use `projects/CrossfadeZoneHeaders.tsx` for sticky
zone headers. The live header keeps one portal host as it moves between its
virtual row placeholder and a stationary layer inside the native scroller,
preserving its controls and menu state. The global virtualizer keeps the current
and adjacent project/activity headers mounted and publishes each row's logical
start for boundary measurement. Row and header resizing or virtual-start changes
refresh cached boundaries; scrolling only compares those offsets
and changes the DOM at a zone handoff. On the translucent macOS sidebar the
virtual list clips rows at the bottom of the active heading using its measured
height and the scroll offset. An opaque fill would cover the desktop blur.
An inert, accessibility-hidden snapshot of
the outgoing header fades over the incoming header for 150 ms. Reduced motion
skips the fade. Dragging a project or a section temporarily returns headers to
their sections without remounting controls. Only headers of the dragged kind
take part in the sort (`sessionFolderCollision` by sort group), so nothing else
shifts under the pointer and a drop always lands on a header of that kind: a
project among the projects of its own caption, a section among sections.
Reordering refreshes boundaries using layout offsets
that include virtual positioning but exclude sortable transforms, so settling
animations cannot leave stale header positions. The sidebar has no separate
desktop-only top gradient or identity overlay.

Directory demand covers only the directory being worked in. Showing,
expanding, or restoring a project never bootstraps it. Row mounts must not start
bootstrap work. Selection and activity subscriptions stay session-scoped so a
structural list update does not make every row observe unrelated streaming
updates.

Session-row permission and form badges read the relevant directory-store buckets and show only whether something waits, without a count: one form can hold many questions, and a number that does not drop as the user answers them reads as wrong. A collapsed row covers its own pending requests and those of the descendants it hides; an expanded row covers its own and those of descendants without a row (hidden subagents, workflow agents). The lookup never bootstraps a directory, so an unbootstrapped directory's store holds only live requests; until that store completes a bootstrap, the row lookup also reads permissions and forms from the cross-directory index, which the host seed fills at load, so a request already waiting in a project this client never opened still shows after a reload. Once the store completes a bootstrap it answers alone for the sessions it listed then, so a request whose settlement fell into a stream gap clears when the reconnect recovery re-reads the store. Mobile rows show the same icon-only badges through the same lookup and scopes (`apps/usePendingRequests.ts` calls `selectBlockingBadgeSessionScopes` and `useSessionBlockingRequests`), so a phone row and a desktop row agree about one session. On the phone the row is itself a button, so the badge buttons sit beside it (after the row's button on a one-line row, over the end of the second line on a detailed one, which keeps an invisible copy to hold their room): a button inside a button is invalid and VoiceOver reads it as one control. Each badge button keeps its 12px glyph in the line, opting out of the 36px touch-layout button minimum, and takes a 36px-tall touch area from a pseudo-element, 8px past the glyph on each side; between two badges each area stops 3px past its glyph, so neither reaches the other's icon in the 6px gap of a detailed row. A tap opens the waiting session and closes the drawer; while the row's swipe actions are open, it closes them first, as a tap on the row does. A page an agent shows that waits for the user's answer has no directory-store bucket, so the row lookup also reads it from the cross-directory index and shows it as a form.

A session row's menu and the header's session menus (a tab's, the title's)
are one component, `sessions/SessionActionsMenuItems.tsx`; each surface
supplies rename, its dialogs and where the session sits. A header menu has no
row, so `sessions/sessionMenuPlacement.ts` resolves the row's placement with
the ownership index and folder rule the row model uses
(`resolveSessionFolderOwnerKey`), and `Move to` reads the worktree targets
through the loader the sidebar publishes (`sessionWorktreeMenuLoader.ts`);
until the sidebar mounts, the plain `Move session…` item stands in for it. AI renaming uses the same leading spinner as a worktree
move; the pending operation survives closing the menu or selecting another
session. Eligibility loads only while a menu is open. See the AI session titles
section in `sync/DOCUMENTATION.md` for context selection and mutation guards.

Manual rename inputs share `components/session/sessionRenameKeyboard.ts` with
the header and mobile list. Enter explicitly submits the owning form on
keydown; Escape cancels. IME composition keys keep their text-input behavior,
and held Enter does not submit repeatedly.

An archive or delete confirmation belongs to the row that opened it. A session can appear in multiple sections, so the session ID alone would open a dialog for each of its visible rows. The state lives in that row so the confirmation also goes away when the row disappears.

## Sessions an agent runs for its own work

An agent that calls `session.create` with `ownWork` starts a worker it runs
itself (`packages/web/server/lib/openchamber-control/DOCUMENTATION.md`). The
server marks it `metadata.openchamber.kind === 'operator-child'` with the
caller's id as `parentID`, and `sessionParentID` projects that into
`session.parentID`, as it does for workflow agents. Everything the tree reads
from `parentID` follows: the worker renders under its agent wherever it lives
(another worktree, another project), has no root row and no In work entry of
its own, rolls its pending permissions and questions into the agent's row and,
when it lives in the agent's folder, its chat (the chat's docks read that
folder's store only), archives and restores with it, and leaves In work when the agent's work
is done. It gets a row under the agent, unlike a workflow agent, because it is
one session the user may want to open.

- **No count on the agent's row.** A running worker keeps the agent's row
  working through `parentID`, as a subagent does; the workers themselves sit
  in the row's subtree. A separate running/finished counter was removed: its
  spinner icon read as a reload button and repeated what the row already shows.
  What says a row has workers under it is its chevron, drawn at rest on a
  one-line row and on a detailed one (see "Why a detailed row's chevron shows
  at rest").
- **Take over.** Only the session's menu (Take over) or its worktree's menu
  (Take over the agent's sessions, for every worker living in that worktree)
  hands a worker to the user. Opening it or writing in it changes nothing.
   Its chat stays read-only until that handoff, including when prompting
   subagents is enabled, and the banner says another agent runs it and points to Take over
  (`ComposerSlot`).
  Taking over drops the link (`withSessionMetadata` re-derives `parentID` on
  every metadata change, so the row moves at once), removes the session's
  rules that deny the `question` and `openchamber_secret` tools, and opens it
  in In work.
- **Done while workers run.** Every Done the user starts (the row, its menu,
  the header, the composer's Mark done, a worktree's or space's Done, bulk
  Mark done, a run lane, the palette, the overview, the phone) first asks
  `settleRunningOperatorChildren` about the sessions it closes. With a worker
  under them still running, one question opens (`OperatorChildrenDoneDialog`,
  mounted by `GlobalQuestionDialogs` in every app root): stop them, or let
  them finish. Stop interrupts each running worker and whatever runs under
  it; closing the dialog cancels the Done. Archive on Done keeps its own guard
  after that: a worker still running in the worktree keeps it.

### Leads

A lead (`metadata.openchamber.lead`, `lib/sessionLead.ts`, server side in
`packages/web/server/lib/session-lead/`) is a session the user marked to run
a direction through its own workers. Its one mark is its face, drawn by
`LeadAvatarIcon` from the OpenChamber pack or an approved extension pack, at
the size of its slot (`SessionLeadFace`): 14px in a one-line row and 12px in
a detailed row to match the project mark below. It is the first of a one-line
row's leading marks (see the place mark above), so it sits in the chevron
slot, and with workers under it the face gives way to the
chevron on hover or focus (`SessionRowSlot`); on touch the mark stays and a
tap on it still toggles. Two-line rows show the mark on the first line right
before the title (`titleMark` of `SessionTimelineRowBody`), as the session tab
does, and moves the title's hover mask in by its width (`--oc-actions-inset`).
The phone's detailed row puts it there too. A worktree's or space's work row
with a lead in it shows that lead's face in its slot, before the server and worktree icons,
because a folded work row hides the lead's own row; a click on the work row
opens the lead, and the row's menu has the lead's Appearance.
The row's states are any session's: no count of workers. The face's color
is the lead's identity, never a state: the row's state marks (running,
unread, waiting on you, failed) keep their own slots and colors and never
tint the face, and a face color never stands in for one. The generic `lead`
icon stays where no particular lead is meant: New lead, the Make lead toggle,
Hand to a lead's own trigger, the digest track waiting on its lead.

- Without a pick the face is derived from `lead.at`, the time of the mark
  (`derivedLeadAvatar`): the same lead shows the same face on every client,
  with no write.
- `lead.avatar = { icon, color }` is stored only when the user picks in
  Appearance, always whole. `color` is `none` for the muted default; a
  missing color also reads as none. The 24 built-in bots keep their unqualified
  keys. An extension icon is stored as `extensionId:packId:iconId`. While the
  pack or icon is unavailable the derived bot shows with the stored color and
  nothing is written, so the face returns with the pack. VS Code always draws
  the built-in bots.
- A color is a theme token stored by key, or a hex the user chose by hand;
  random colors are theme tokens only. The keys are `keyword`, `string`,
  `number`, `function`, `type` (`LEAD_COLOR_KEYS`), painted as
  `var(--syntax-<key>)`; a hex paints as itself and does not follow the theme.
  Any other stored value falls back to the derived key. `variable` stays out:
  most themes draw it close to the foreground.
- Turning a lead back into an ordinary session drops `lead` whole, so making
  it a lead again starts from a new mark time and a new face.

New lead and New session in a session's menu (desktop, header tab, phone;
`sessions/newFromSession.ts`) start an empty one beside the session, which stays
and may be running. A lead started beside another gets a name and face of its
own. "in same tab" (without tabs, as on the phone, "Replace with") starts it in
the session's place and then archives the session through
`runSessionSubtreeAction`, so its toasts and Undo are the archive's own. The new
lead takes the folder, agent, model and variant, and from a lead also the name
and the face it shows; brief, digest and work stay behind. The shown face is
stored even when it was only derived, since the new mark's time would derive
another. A session on another machine that was never prompted holds no model, so
the new lead gets none either: this computer's default may not exist there. The
old rows are hidden as soon as the new lead exists, so the tabs beside it do not
move while both are there. The same-tab items are disabled with their reason
while the session or anything under it works, waits on a pull request or an
extension wait included, as for Move to. The live state is read from the server
before the lead is created and again right before the archive; a state that
cannot be read counts as running. Only when a worker sits on another machine
that does not answer does the last state the app holds decide. An unsent draft
stays with the archived session. The items are not offered for subagents,
workers and archived sessions, nor in VS Code.

Appearance in a lead's session menu (desktop, header tab, phone) opens the
picker (`components/session/LeadAppearance.tsx`): the project Appearance color
field with the theme colors as its presets (none, the five swatches, a custom
color), a grid of the 24 bots and Shuffle. Its hex field is always shown
there, so picking a custom color does not change the popover's height. On
desktop it is a popover beside the session it edits (`leadAppearanceRequest.ts`):
at the inline end of the session's sidebar row, or under its header tab,
whichever is nearer the click (the menu item, for a keyboard pick). The anchor
is the element, so the popover follows it. With neither on screen it opens at
the click's coordinates, or below the menu item for a keyboard pick. The
positioner's collision handling keeps it on screen. The
focus-out of the menu handing focus back to its row is the one focus-out that
keeps it open; after that, focus leaving it closes it, and closing returns
focus to that row or tab. On touch it is a bottom sheet. One host serves both,
mounted in `MainLayout` and in the phone sidebar, and it closes when the
runtime changes.

A pick saves through the server's `lead.avatar` action
(`packages/web/server/lib/session-lead/`), with the `lead.at` the user saw.
While writes for a lead are in flight, its newest pick shows over the stored
face (`sync/lead-avatar-picks.ts`, scoped to the runtime instance). Writes for
one lead run one at a time, and a pick made meanwhile replaces any pick still
waiting, so only the newest is sent. When the last write succeeds the stored
face takes over; when it fails the overlay goes and an error toast shows. Hand
to a lead lists each lead with its face. VS Code shows faces but has no
Appearance item, as it has no lead start points.

A lead starts from
New lead (a draft with its own welcome heading): in the project menu, and in
the menu of the project's "+" (right click on desktop, long press on the
phone; a plain click or tap still opens an ordinary draft), and the `new_lead`
shortcut (⇧⌥⌘L) and palette command, which on an open draft switch it between
session and lead and keep what was typed. The session menu
makes an existing session a lead and turns it back. Hand to a lead in the session menu (a submenu of the project's leads on desktop, one item per lead on the phone) gives an ordinary top-level session to a lead as its own `ownWork` child; the server does the hand-over (`lead.handover`). VS Code
has neither start, because its agent has no `openchamber` tool, but shows
existing leads.

### Why the face is derived from the mark's time and not stored at creation

Leads already exist, and agents create leads through the server without the
UI, so a face written at creation would need a migration and a write on every
create path. Hashing `lead.at`, which every lead already has, gives existing
and agent-created leads a face with no write, and every client computes the
same one; a write happens only when the user picks.

### Why the colors are theme tokens and not fixed hex values

A face has to fit every theme and follow a theme switch, and a fixed hex
reads well in some themes and poorly in others. Storing a token key and
painting its syntax variable lets each theme decide the hue, the way Git
identity colors work. A hue also cannot be excluded by value when each theme
defines its own, so the palette is chosen by role rather than by excluding
status colors. A hex stays available as the user's own choice, the way the
project color offers one; it is never picked at random.

### Why the server writes the face and not the UI

A metadata merge patch from the UI deletes a key set to null, diffs against
what the UI shows, and lands on whatever `lead` is there when it arrives. The
server's `lead.avatar` writes the whole avatar under the lock the digest
writes use, only for the mark the user saw, so no color survives, an avatar
is never stored without its bot, and a pick never lands on a lead that was
removed or made again.

### Why all faces are one bot family

The face replaces the lead mark, so it still has to say "this is a lead" at
12px. Every face is the same bot body with a different headpiece; a free
choice of symbols would make a lead row look like any project or folder row.

### Why a running worker asks before Done and not after

Archive on Done reads whether the worktree is busy only after the work left
In work, and a worker in another worktree never makes it busy, so Done would
leave workers running unseen. The question comes before anything changes,
names the workers, and is the only place the user learns they still run.

### Why child rows resolve their own worktree and live branch instead of inheriting the group's

A lead's `ownWork` child can live in a different worktree or another project
altogether, so stamping the group's branch across every row in a project group
or multi-run lane reports the parent's branch on the child. A path prefix alone
is not enough either: a checkout registered as its own project can sit inside
the lead's folder (`/repo/tools` under `/repo`) or inside a worktree. The
session's owner scope decides first, both for the group's branch
(`sessionRowSecondaryMeta`) and for a containing worktree
(`isInsideWorktreeCheckout`); the prefix only covers sessions with no owner.

A child at the group's root or with a worktree gets no group branch. For every
child `useSessionRowContext` reads the live branch of its own folder, then of
its checkout root (`checkoutRootOfChild`), and only then a stored label: a
subfolder rarely has a Git status entry, and the group's branch comes from
`projectRootBranches`, which can lag behind Git by minutes. A detached `HEAD`
therefore hides the stored branch instead of contradicting live Git state. The
zones follow the same order in `sessionLocation`.

## Multi-run rows

A multi-run (`lib/multirun/runs.ts`, two or more active members) renders as one
`run` row instead of one row per lane. `SessionProjectCollection` builds the
run index from the active root sessions and hands it to the row model; grouping
only receives `runKeyBySessionId`, kept referentially stable while membership is
unchanged so ordinary session updates do not invalidate project sections.

- Grouping lists every member under the project root, so a lane's worktree
  does not form its own group while it belongs to a run. After "Keep" the
  survivor is no longer a run member and falls back into its worktree group.
- The row model collapses members into one entry at the first member's
  position (`collapseRunEntries`) in every container: project groups, folders,
  Pinned, In work and the list by time. A run spends one slot of a reveal
  limit. In a zone, consecutive session works collapse in one batch and a
  worktree work ends the batch, so the zone first gathers a run's members at
  the first one's place (`gatherRunMembers`): a fusion that moved up past a
  worktree row otherwise showed the same run twice.
- The run row is a work like a session or a worktree (`RunSidebarRow`), not a
  session: it never enters selection or the selection pool. It reads like
  their rows: the run's mark in the slot; the title; the lanes' model logos,
  then the lanes' state (aggregated by `useCollapsedSessionActivityState`). It opens to its lanes everywhere, zones included
  (`runExpansionKey`, same `expandedParents` store), as one-line session rows
  one level deeper; search forces it open. With Detailed rows it follows the
  two-line rows (`detailed`): no slot, the state on the right, the run's mark
  and lane count on the second line, the chevron over its first icon on hover.
  Its hover actions are Done (every lane and what the lanes started, past
  subagents, marked done) and a menu, also on right-click, with Open
  overview, Rename run (in the row) and Archive run (`runActions.ts`); keeping
  one lane stays in the overview, where the lanes are compared. A click opens
  the run's newest fusion when it has one, as a worktree's row opens its
  session, and otherwise the overview (`useUIStore.runOverviewKey`); Open
  overview in the menu always reaches it. A fusion that starts while the
  overview is shown opens at once (`RunOverview`). The run's row is selected
  while its overview is open or, with no overview, while one of its members is
  the current session. While an overview or any other page covers the chat
  (Archive, Stats, an extension page, everything `isChatCoveredByPage` lists),
  session, worktree, run, draft and search result rows do not show the session
  or draft under it as selected, so only the page's row is; closing the page
  gives the selection back. On the phone and tablet only the run overview
  counts: an extension page opens there as a sheet over the chat, whose
  header still names the session, so the row stays selected. Clicking a worktree or draft row closes it
  (`closeMainSurfaces`), as a session row does.
- A row in rename keeps its height: the virtual list's 1px margins target
  `data-session-row-box`, which the session row and both rename containers
  carry (`data-session-row` stays on the normal row only, for Shift range
  selection). The run row's rename takes the whole line: no actions reserve
  and no fade while renaming. The maintainer chose this on 2026-10-24: a row
  that only opened the overview, with no actions and no lanes, read as foreign
  in the list of works and could not be finished from In work.

The phone draws the same run rows (`MobileRunRow` in
`apps/mobileSidebar/MobileWorkRows.tsx`). Row memoization compares membership
semantics (`sameMultiRunIdentity`, including the run title) so metadata-only
changes update rows. See `lib/multirun/DOCUMENTATION.md`.

## Works

By default the sidebar lists each linked worktree or isolated space as one
work, and each root session of the project root as a work with what nests
under it. With "Group sessions in worktrees" off, that root session rule
applies inside local worktrees too (`works/DOCUMENTATION.md`). Nesting is display lineage (`lib/sessionWorkLineage.ts`,
`resolveSessionNestingParentId`): a subagent under its run (`parentID`), and
under the session it grew out of an auto-review (`originalSessionID`), and a
`/btw` side conversation, promoted or not (`originalSessionID`, after
promotion `fork.sessionID`). A plain fork stays a root: it usually takes the
task another way, so it is a work of its own (maintainer decision 2026-10-26).
A session another session's agent
started through the openchamber tool stays a root: it is the user's own
conversation, and its prompt links back to the sender in the transcript
(`metadata.openchamber.promptedBy`). The `originSessionID` older builds wrote
on such sessions is ignored. The folder decides first: a session in
another folder stays a root there, and so does a multi-run lane. See the
archive/delete/restore invariant below for action lineage.
`list/sessionCollection.ts` and `projects/useSessionGrouping.ts` both build
their trees with it, so the collection's `nestedSessionIds` never lists a
nested session as a root of its own.

A worktree's group header is its work row (`works/WorktreeWorkRow.tsx`), and
so is a space's (see "Spaces" below); the project root and archived buckets
keep `SessionGroupSection`. The row
reads like a session row, its title where session titles start: the
worktree mark tinted by the branch's PR in the slot, always, and the live
state of its sessions (running, news, a waiting request) at the end before
the time; the chevron replaces the mark while the row is hovered or focused,
when there is something to open (touch layouts keep the chevron). The
title carries the state as a session's does (semibold for news or a waiting
request, full strength while running, a step below otherwise), and the end shows the
running turn's duration, or the last turn's until it is read. The title is
the task title (the branch description,
`WorktreeMetadata.title`; a worktree made for a pull request or an issue
starts with that item's title, the agent's until replaced), until it has one
the branch (see Task titles below for the branch-first option); the tooltip
always names the branch. A worktree's PR shows only as its branch mark's
tint, with the PR in the row's tooltip, whose link opens it: a PR mark at the
end repeated the same colour (maintainer decision 2026-10-31). A space's mark
takes no tint, so a space keeps the PR mark at the end. Without a PR the end
holds the issue its sessions follow, as a mark in its state's colour without
its number (one line has no room for it; the mark's tooltip names it and a
click opens it). It shows no date and no session
count, like the rows around it: the room goes to the title. Every icon before a one-line title
moves the hover mask in by its width (`--oc-actions-inset`), or the title's
tail shows through the hover actions. A click opens the work's lead when it
has one, nested or not, else the latest session that is not a review or a
fork, else the latest of any kind, else a draft in the worktree
(`works/workActions.ts`). Track keeps the latest session as its target, so a
pinned lead does not swallow it. Its hover actions are Track /
Done, New chat and a menu with Rename task, Move to folder and Delete
worktree. The row is highlighted while folded if the open session or draft is
inside it, and also unfolded while the open draft there has no row yet (a
worktree just made), so the selection always shows. A worktree work starts folded, unlike a group: its open state is
`workExpansion` in `useSessionProjectViewState` (stored as
`oc.sessions.workExpand`: what Expand all / Collapse all last set, plus the
works toggled since), which the collection folds into the row model's
collapsed groups. A root session row is in work when it or any nested non-subagent
session is, and Done marks all of those done (`collectSessionWorkInWork`).

Root sessions in a linked worktree offer Track / Done alongside the worktree
header on desktop, web and phone. Done on a root leaves sibling tasks and
the worktree itself alone. In work hides completed roots unless a nested
task is still open or the group has left its project for In work, where its
header still opens an unfinished session. Other sections and search retain the history. Nested
sessions, parallel run lanes and sessions inside an isolated space still
leave Track / Done to their parent. The composer's Mark done closes the
open session alone.

Work that is done or removed leaves the working set on every path (Done on a
session row or a worktree row, Mark done in the composer, removing a
worktree): `leaveFinishedSessions` in `lib/sessionTabs.ts` closes those
sessions' header tabs and, when the open session is one of them, moves to the
neighbouring tab still at work, or with none to a new draft in the project;
without tabs only that move applies.

Done on a worktree work marks every session in it done and leaves it (its
tabs close and the app moves off it, a draft in its folder included). That is
all by default: the worktree stays where it is, out of In work. With "Archive
a worktree when you mark it done" on (`worktreeArchiveOnDoneEnabled`,
Settings → Sessions → Finished worktrees, off by default; maintainer decision
2026-10-24, as archiving on every Done removed folders people expected to keep)
Done then archives it too. Archive worktree in the menu, and the row's
new-chat button, which turns into Archive while Shift is held (as a session
row's archive turns into delete), always archive. Archiving goes through
`archiveWorktreeWork` in `lib/worktrees/worktreeArchive.ts` (the server side
is in `web/server/lib/git`). An archive keeps every change and the branch, so
nothing has to be confirmed; a session still running there, or one whose
state cannot be read, keeps the worktree and says so. Delete in the menu stays the way to remove a worktree
for good. The work has left In work in every case. Archives exist where the
runtime's git offers them (web, desktop); VS Code keeps its own list without
them.

Task titles are named by the agent through the openchamber tool's `work.name`
(`web/server/lib/openchamber-sessions/work-naming.js`). A worktree's title is
its branch description, with the agent's copy beside it
(`branch.<name>.openchamberAgentTitle`, see `setWorktreeTaskTitle` in
`web/server/lib/git`). A task in the main checkout uses its session title;
`work.name` answers `named: false` and changes no session, including origins
of forks and reviews. A user-given worktree task name wins over an agent name.

A worktree's row is named by its task, and by its branch until the task has a
name; never by one of its sessions (maintainer decision 2026-10-27: a row
named after its latest session read as a session and changed name with each
one). "Name worktrees by branch" in the display menu
(`worktreeNameByBranch`, `sidebarWorktreeNameByBranch`, off by default, one
value for every surface) swaps them: the branch is the row's name, the task's
under it. The name the row does not show goes on a detailed row's second line;
the tooltip leads with the task's name. A space follows the same rule with its
own name in the branch's place. A session moved into a new worktree takes its
current session title along (the sidebar's Quick worktree move,
`lib/worktrees/sessionWorktreeMove.ts`, and the agent's
`session.moveToWorktree`, `carryToWorktree` in `work-naming.js`): the agent
may replace that agent-owned seed. Until someone does, the task follows that
session: renaming it by hand or by the agent renames the task too
(`web/server/lib/git/task-title-session.ts`), so the row never keeps a name the session dropped. A session with explicit `workTitle.by: 'user'`
keeps user ownership in the worktree. No marker is required to seed the title.
A move onto a branch that already exists keeps that branch's name.

"Group sessions in worktrees" in the display menu (`groupWorktreeSessions`,
`sidebarGroupWorktreeSessions`, on by default, per surface, on the phone too)
decides whether those rows exist. Off, every root conversation of a local
worktree is a row of its own in projects, the timeline and sections. Under a
project they join the root's sessions in one order, under one "Show more";
the branch moves to a detailed row's second line and the tooltip. Spaces,
machine worktrees and empty worktrees keep their rows. How a worktree row is
named is a separate choice. VS Code lists no worktrees, so it has no switch.

### Spaces

An isolated space is a work like a worktree (`isGroupWork`, maintainer
decision 2026-10-26): one row for the space and every session in it, with the
same lineage under it, In work, Track / Done, folding (it starts folded) and
the draft rows of its folder. The row is the worktree's (`WorktreeWorkRow`,
`MobileWorktreeRow`), drawn for a space by `useWorktreeWork`:

- The space's instance icon where the worktree mark goes. Its title is its
  task's name from the host's space record, with user ownership taking precedence
  over agent proposals. Until then the row shows the space's own name,
  which otherwise stands where a worktree's branch does (the tooltip, a
  detailed row's second line). Rename task writes the space record as user-owned,
  including when the space has no sessions. It never changes a session title.
  Old session `workTitle` metadata is left in place and does not name the space.
  It has no branch, pin or archive.
- Its state is one mark at the row's end (`spaces/SpaceStatus.tsx`): a
  spinner while it is made, a setup command runs or an action is under way;
  the word "Stopped" where a row's time goes while it is stopped (a square
  there read as a Stop button); a warning or an error. The row is one line, so
  the text is never on it. On the desktop the row's tooltip writes the state
  out, each line with the action that moves it on (Start, Grant access,
  Details, Remove); on the phone the actions sheet does, above the actions.
- Its menu (and right-click menu) and the phone's actions sheet hold the
  space's actions: Apply changes, Access and network, the repairs, Delete.
  New chat is gone while a new session there would fail: the making failed,
  the container is gone or the machine is out of reach.
- Done marks its sessions done and leaves the work, as on a worktree, and
  stops the space unless an agent still works in it: its files stay, its
  memory and processor come back, and the next message starts it. The
  space itself stays. Applying or discarding its changes is the apply
  dialog's and Delete's, never a side effect of Done.
- A space nobody has chatted in yet leads its project's list (and the list by
  time) while it is being made or runs (`liveSpaceIds`), where a worktree
  without sessions closes it: it was made to be used now, and at the end it
  fell under Show more and looked missing. One whose making failed or whose
  container is gone closes the list like that worktree. While it is
  made, the draft that waits for it sits on the project root and names the
  space by its creation request (`spaceOfCreationRequest`); the row counts
  that draft as begun there, so it is listed in In work and selected.
- A space's session belongs to the project the space was made from:
  `resolveProjectForSessionDirectory` maps a `/spaces/<id>/...` directory
  through the space's mark, so the header tab's project icon, the session
  switcher, the tray and the other places that name a session's project see
  it. The places that would carry host data into the space or apply the host
  project's config keep no project for it, visibly in their code: project
  knowledge and agent memory (`useProjectContextOwner`), workflows, the
  config store's project defaults, and a fork into a new worktree, which
  would hold none of the space's changes. A render that names the project
  subscribes to the space (`useSpaceProjectDirectory`), and the open session
  makes its project active once the space list names it
  (`sync/space-session-project.ts`), since the list can arrive after a
  reload has opened the session. A new session opened from inside a space
  stays in it, as from a worktree, unless the space can take none.

## One view

The desktop and web sidebar has one view. `sidebarGrouping`
(`useSessionDisplayStore`, per surface) groups works under their projects or
in one list by time; until the user picks one it follows the Tree / List pair
it replaced (`resolveSidebarGrouping`: List sorted by time keeps the list by
time, everything else groups by project); the phone follows the same
setting, and VS Code always groups by project. The display menu (the header's
"…", titled Display mode) opens with Select sessions, then Grouping, then
(grouped by project) the project sort and project display, Detailed rows,
"Group sessions in worktrees", "Name worktrees by branch", then Collapse all / Expand all, and last Mark all
as read, which marks every unread session the
client knows of seen (`markAllSessionsViewed`), hidden sections included, and
is disabled while none is unread. Customize sections is its own header button
(`list-settings`), shown where the manager is (`showSectionControls`); a click
opens the sections manager beside the sidebar and a second click closes it
(the manager ignores the press on its trigger, so it does not close and reopen;
the order, each section's
visibility, the "Also in projects" chip on Pinned (`keepPinnedInPlace`,
`sidebarKeepPinnedInPlace`, on by default) and on In work (`keepWorkInPlace`,
`sidebarKeepWorkInPlace`, off by default) and the user's own sections). On the
desktop sidebar the button and the "…" sit at the end of the titlebar strip
above the list (`listControlsSlot`, a `no-drag` slot in `SidebarTopBar` the
header portals into), so the search field has its row to itself. They belong
to the list, so they live in the sidebar and slide with it; the titlebar
overlay with the sidebar toggle stays put when the sidebar collapses, and a
list menu there would hang over the chat. The phone's display menu keeps its toggles
and lists the user's sections as toggles too; it has no manager. It ends with
the same Mark all as read.

- Chats rows are one line with the tree's slot (`'tree-chat'`). Chats open
  with a reveal of 3 and 7 more per Show more; pinned chats are always shown
  and never spend that limit. Pinned sessions under a project do spend its
  limit, so a project or worktree list never opens with more than its batch.
  Collapsing a zone header resets its Show more state.
- An expanded session lists its children the way a project lists its works:
  the same batch (`sessionBatchSize`, else 7) and the same Show more / Show
  less row under the last shown child, before the rows that follow the
  parent (`pageChildList` in `listedChildren.ts`, placed by `appendTrees` in
  `sessionSidebarRowModel.ts`). The count is kept
  per parent and placement (`children:<expansion key>`) beside the group
  counts, in memory, and folding the parent keeps it. The children are in
  the lifecycle order the lists use, newest activity first, a pinned child
  first; a list that mixes subagents with reviews or `/btw` sessions nested
  under their origin is sorted again in `orderSidebarSessionStructure`
  (`list/sessionCollection.ts`), since those come from the roots' order. That
  sort compares them as siblings, lifecycle ranks included: a review or `/btw`
  session has no `parentID`, so the shared rule would compare it with a
  subagent by baseline times only and drop the activity rank of either. A
  child past the limit that is the open session, or holds it further down,
  stays listed after the batch and before Show more, so the user always sees
  where they are under the parent (`openNestedSessionId`); the project and
  zone lists do not do this (maintainer decision). Only a nested open session
  reaches the row model, so switching between top-level sessions does not
  rebuild it. The Show more row's mark carries the other hidden children's
  state. A Lead with forty workers flooded the sidebar when opened.
- Zone collapse state lives in `useSessionProjectViewState` next to project
  collapse and is saved in local storage (`oc.sessions.activityCollapse`). The
  display menu's Collapse all / Expand all set every project and the zones
  (`SIDEBAR_ACTIVITY_KEYS`: Pages, Chats, Pinned, In work and the list by time)
  together. Session folders keep their own collapse state. Project collapse is
  the instance's (`projects[].sidebarCollapsed`), mirrored into one local key
  (`oc.sessions.projectCollapse`) per browser origin. After an instance switch
  that key still names the previous instance's projects, so the first project
  list the new instance sends replaces it. A fold, Collapse all or Expand all
  made before that list arrives is replayed over it and only then saved, so a
  stale list never reaches the instance's settings. Those pending choices are
  kept per runtime (`oc.sessions.projectCollapse.pending:<runtime key>`), so a
  reload before the list arrives still replays them. A fold goes into the
  project store and to the settings writer at once (`updateDesktopSettings`),
  which debounces it and flushes it with keepalive before the page unloads; a
  project edit right after it (a reorder) writes the new flags. Zone and project
  headers are sticky. The projects sit under a "Projects"
  caption (a `caption` row, `projectsCaption`) styled as a zone's label, so
  every section has a caption and a project is an item of its list: its label
  is the row's size, medium weight, beside its icon, and the indent of its
  sessions sets it apart from them. A project a size up and bold, with
  captioned zones above it, read as a heading of another level (maintainer,
  2026-10-28). The caption shows only with something listed above the
  projects, never in single-project mode. The exception is a Projects section
  left empty because the user's groups claim every project: its caption stays,
  even when it comes first, because its "+" is the desktop sidebar's entry point
  for adding a project. With no project at all there is no caption (see "Add
  project"). The list by time keeps its caption and "+" as long as there is a
  project, even before its first session (maintainer, 2026-12-28). The caption folds like a zone: closed, it
  hides every project (`PROJECTS_CAPTION_COLLAPSE_KEY` in the zones' saved
  collapse set); Expand all opens it, Collapse all leaves it as it is and
  folds the projects one by one. One-line rows (sessions, works, drafts,
  runs) take 5px of vertical padding (a 30px row) and two-line rows 6px, so the one-line
  list reads denser (maintainer, 2026-10-28).
  A zone's label uses small semibold muted text. Its chevron follows the word,
  always while the zone is closed and on hover while it is open. Leave 16px
  above the next zone after content and 8px after a collapsed zone.
  Pages use a 28px step at the default scale. Projects are set apart by
  space alone (`sectionSpacingAfter`): 12px before a project that has rows
  above it, 2px after a collapsed project, so a run of collapsed projects
  reads as a list. A hairline between every two projects was dropped: with
  projects collapsed it striped every row (maintainer, 2026-10-28). It came
  back only where an open project ends before the next one, in the middle of
  that 12px gap, from the headers' content edge (maintainer, 2026-11-01): long
  open projects ran together without it, and a run of collapsed ones keeps no
  line. Web, desktop and the grouped mobile list keep that line; VS Code's
  narrow list omits it and separates open projects by the 12px gap and the
  header alone (maintainer, #6534).
- Rows of zones that mix projects (Pinned, In work, the list by time) are
  `'mixed-compact'`: one line with no project icon (the room goes to the
  title; the whole-row tooltip names the project, branch and model), the PR
  or issue as a coloured mark;
  they open to what nests under them like the project tree. Detailed rows
  (`detailedZoneRows`, `sidebarDetailedZoneRows`, off by default; under a
  project it gives the works two lines as well, see "Locations and detailed
  rows") gives them
  the two-line `'timeline-mixed'` row. It opens to what nests under it like
  the one-line row does, which stays one-line zone rows (`'mixed-compact'`)
  under it. It reserves no slot for that: its state sits at the end of the
  first line, and a row with something under it draws its chevron in the
  place of the second line's first icon (the project's, else the space's),
  with or without the pointer on it (`leadToggle` in
  `SessionTimelineRowBody`). A row with nothing under it keeps the icon and
  has no chevron. A row used to stay flat, carrying the requests
  under it as badges; next to a worktree row that opens, that read as a
  missing chevron, and the maintainer chose the chevron in the icon's place
  over a column reserved for it (2026-10-24).
  A worktree work in a zone is its work row
  naming its project (`mixed`), with its sessions under it; with Detailed
  rows it takes their two lines too (`detailed`): the second names the
  project, the branch (left out where it is the title) and the reference with
  its number, as a detailed session row's does. Its sessions stay one-line tree rows under it: they
  share the work's project, branch and reference, so a second line would only
  repeat them. Row keys carry the placement, so a worktree kept in
  its project too never collides; collapse and Show more state stay keyed by
  the group and are shared.
- Grouped by time, all-projects mode replaces the project headers with one
  `timeline` zone: the projects' root folders first (see "Where a work
  files"), then project-root drafts, then every work Pinned, In work and the
  folders do not list, by the lifecycle order of its latest session, then the
  worktrees nobody has started a session in. It is virtualized, so it has no
  reveal limit, and ends with the statuses a project header would show for
  projects it lists nothing for (one loading line, one line per failed
  directory). The list by time is every project's works, so it overrides
  the project display: one-project mode applies only while grouped by project,
  and the display menu hides Show projects meanwhile (maintainer, 2026-10-31;
  before, one-project mode kept its project and the list by time did nothing).
- An isolated space without chats still has its work row: it leads its
  project's list while it is made or runs, and closes it otherwise (see
  Spaces). Search leaves it out.

### Day headings in the list by time

The `timeline` zone heads each day it lists with a `date-header` row: Today,
Yesterday, then the date (`Mar 3`, with the year once it is not this year's:
`Dec 31, 2025`). A day without work gets no heading. Rows still show no date.
Pinned, In work, custom sections, the projects and search get no headings.

- **What the day is.** `list/timelineEntries.ts` gives every timeline entry
  its `activity`: `active` with the lifecycle time that ordered the work
  (`resolveWorkActivity` in `works/sidebarWorks.ts`), so the first listed
  session of the work in `orderedSessions`, or its newest archived root
  session when that placed it higher (`buildWorktreeArchiveAnchors` keeps that
  time in `archivedAt`). A worktree with only archived sessions files under
  the day of its newest one.
- **Lead block.** The projects' root folders, project-root drafts, pinned works
  the zone keeps in place (pinned worktrees, and works a pinned session
  orders first) and spaces being made or running with no session yet
  (`activity.kind === 'lead'`) sit above the first heading with no heading of their
  own, so an old pin never puts an old date above Today.
- **Tail.** Worktrees nobody has started a session in, and stopped or failed
  spaces without one (`activity.kind === 'unstarted'`), follow a last "No sessions yet"
  heading, so a new empty worktree never sits under a date from months ago.
  A pinned worktree with no session yet still leads.
  The per-project status lines stay after it, outside every day.
- **Each work under its own day.** The lifecycle order compares a subagent
  shown at the top level with a root by their baseline times, so one active
  today can sort below yesterday's root. `buildTimelineEntries` regroups the
  active entries newest day first in their own slots, keeping the lifecycle
  order within a day, so the orphan heads Today instead of hiding under
  Yesterday.
- **Days only descend.** The lanes of a run stay under the day of the newest
  lane, and any entry still newer than the heading above it stays under that
  heading, so no day is headed twice.
- **What nests stays with its parent.** Subsessions, reviews, `/btw` and a
  worktree's sessions are rows of their parent's entry and share its day,
  whether Show subagent sessions is on or off.
- **Interaction.** A heading is a plain `<div>`: not focusable, not draggable,
  not a drop target, no selection entry (Shift ranges and select-all run
  across days), no sticky header (the `timeline` header stays sticky) and no
  section boundary for scroll anchoring. It ends the tree guides above it.
  The first heading sits close under the zone header; every other one takes
  `pb-2` on the row before it (`sectionSpacingAfter`).
- **Text.** The row stores the local day (`timelineDates.ts`), and
  `SessionSidebarDateHeading` names it in render through `useI18n()`: Today and
  Yesterday from `common.date.*`, other days through `Intl.DateTimeFormat` for
  the interface's locale. The date comes from the stored calendar day,
  formatted in UTC, so a formatter cached before the device changed time zone
  cannot shift it by a day. It lines up with the row titles in one-line and
  detailed rows, on the desktop and the phone.
- **Midnight.** The collection runs the sidebar clock while grouped by time
  and passes its local day start (`timelineTodayStart`) to the row model, so
  the list rebuilds when the day turns, not every hour. The clock checks the
  day apart from the hour (`readSidebarClock`), so a time zone change that
  crosses midnight inside the same absolute hour still moves Today. Days are
  local calendar days (`setHours(0, 0, 0, 0)`), so a 23- or 25-hour day around
  a clock change keeps its own Yesterday.

## In work

Works in work render in their own `work` activity zone under Chats (and
Pinned) and above the projects while `sessionWorkEnabled` is on and the
display menu's In work toggle (`showWorkSection`, `sidebarShowWorkSection`,
per surface, on by default) shows it. A session work is in work when its root
or a nested non-subagent session is (`metadata.openchamber.work.state ===
'open'`, see `packages/web/server/lib/session-work/DOCUMENTATION.md`); a
worktree work when any root session in it is, or, while it has no session
yet, when a draft is begun in it (open in the composer or kept as a row): the
user just made it for a task, so it opens the block. A worktree this client
is removing keeps its place in the block until git is done
(`useRemovingWorktreePaths`), though its sessions are archived first. A subagent's own state
never counts. `list/SessionProjectCollection.tsx` orders the works by the first of
their sessions in the shared lifecycle order (`orderInWorkWorks` in
`works/sidebarWorks.ts`) and passes `workEntries` to the row model. In work
spans registered projects. A session whose destination has no registered project
stays out of In work, Pinned and search until its folder is registered: by the
user opening the session, or by `sync/session-admission.ts` after a move out of
a registered project. Pins and work state cannot
admit a destination, including in the tray. The raw global cache retains these
sessions for cleanup and lineage. A work In work lists leaves its project
or folder (`movedSessionIds`, `movedGroupKeys`) unless "Also show in work
under projects" is on; search lists every zone session once, in its zone,
either way. VS Code always keeps them in place. Chats are never in work and
offer no Track action. An empty zone is not rendered.

The bulk bar's Mark done (shown while work tracking is on and the selection
is not archived, enabled once a selected session is in work) applies the
composer's per-session rule to the selection: every selected root session in
work is marked done, four at a time (`markSessionsDone` in
`works/workActions.ts`), and leaves the working set. A work's row selects its
subtree, so its btw and review sessions in work close with it; subagents never
count. A worktree or space work whose every such session the batch marked
done gets the ordinary Done of its row afterwards (`finishBulkDoneWork`):
archive on Done for a worktree, the stop for a space, and the same toasts. A
work only partly selected keeps its other sessions in work and is not
archived or stopped. Afterwards only the sessions that failed stay selected,
and the failure toast quotes the server's answer, as bulk Archive does. Once
the runtime changes, queued sessions are not sent and the batch reports
nothing.

Search in a zone keeps a root whose subsession matches, since the one-line
rows open to it; with Detailed rows the root stays listed though its row
cannot open (`matchZoneSessionsForSidebarQuery`). The zone counts only
sessions that match themselves (`countSessionTreeQueryMatches`), carried on
the item as `searchMatchCount`; a group subtracts the trees that moved out of
it with the counter its search data used, so one exact id is one match, and a
group or project whose only matches moved renders nothing. Track / Done
captures the runtime key at the click (`setSessionWorkState`), so a server
switch mid-request writes nothing to the new server.

Everything a row or header reveals on hover (actions, chevrons, the label
mask) also shows for keyboard focus, through `group-has-[:focus-visible]`,
never `group-focus-within`: a mouse click focuses the row or button, and
`:focus-within` kept the revealed chrome on screen after the pointer left until
focus moved elsewhere. A session row's hover actions are Track / Done (eye in
the muted action color / check in `status.success`, one icon size up because
the glyph draws small), quick archive/delete, the menu. Pin/unpin lives in the
menu only. Touch layouts (`alwaysShowActions`) keep Track / Done in the menu.
At rest a row in work shows a grey check only while Jev's done hint is
current (`isDoneSuggested`) and the done hint setting is on; the composer shows
the same hint as a top row (`components/chat/SessionDoneHintRow.tsx`). The phone's session swipe actions
run left to right by how often they are used on a phone: archive, pin
(top-level rows), Track / Done (rows that are works, feature on), delete, rename;
AI rename sits inside the rename editor. Phone rows also show the goal glyph and the permission/question badges
(`apps/MobileSessionStateBadges.tsx`) from the cross-directory request index
(`sync/global-blocking-requests.ts`). Row memoization compares `metadata` by
reference and `time.idle`, so metadata-only changes (work, goal, recap)
re-render the row.

## Drafts

A new session's draft not sent yet is a row where its session would go,
from its first save (a draft with nothing typed is not stored and has no
row): at the top of the project root's list (and of the list by time), or
at the end of its worktree's list. The server keeps the drafts for every
client (`web/server/lib/session-drafts/DOCUMENTATION.md`); `useSessionDraftsStore`
reads them and reads again on `session-drafts-changed`. Every opened project
draft has its own `workDraftId`, and the composer keys its text by
`draft:<id>` (`workDraftComposerKey`), so two drafts in one folder never share
text; `useSessionDraftPublishing` mirrors the open draft, attachments
included, a moment after typing stops and at once when the composer leaves
it. The draft in the composer keeps its row, selected, until it is sent (the
session's row takes its place) or thrown away. A draft the user empties is discarded
(a reopened draft showing empty before its text is restored is not), sending
discards it for good (`sendMessage`, `discard` with `final`, which also drops
a save still on its way), and the row's cross discards it without asking; on the open draft it also
clears the composer, which starts a fresh draft in the same place. A
project draft switched to a new Chat takes its text along, and its row goes.
Opening a row (`works/openSessionDraft.ts`) opens the draft at once with its
text and server files through `pendingComposerRestore`; attachments stored on
the server follow once downloaded, if the user is still on the draft. A
restored file keeps its stored attachment id (`draftAttachmentId`). Every save
also names, by id only, each stored attachment no save from this window's
composer has listed since the draft was opened (still downloading, failed to
download, added on another device, or lost to a reload), so the server keeps
it and recreates nothing; only an attachment a save listed and a later one
leaves out counts as removed by the user. The list is taken when the save is
called, not when its queued request runs. A composer emptied while such
attachments exist saves instead of discarding the draft. Telling them apart by the file names cited in the text was rejected:
two attachments can share a name, and the text can cite a file the user
deleted. A draft
started from a sidebar folder shows that folder in the composer and retains its
folder target when saved and reopened. The label and the send take the folder
from one scope (`sync/draft-folder-target.ts`): the directory the sidebar opened the
draft on, never the project's start folder inside a worktree, or the Chats
root. When the folder is gone or the draft moves to another project or
worktree, the label hides and the session lands unfiled. Its saved row stays
in the project or worktree list until the session is sent. A draft
this device failed to store (offline, or a 413 for attachments over the
server's limit, which the user is told once) still gets its row, built from
what the device tried to send, and keeps this device's newer copy when
reopened here: without the row, a first save lost on a bad connection left
the text in the composer's storage with nothing in the sidebar that leads
back to it. The store keeps the failed save in localStorage
(`openchamber.sessionDrafts.unsynced.v1`, each window rewriting only its own
entry; attachments not uploaded yet keep their id there and their bytes in
memory, so a send whose answer was lost does not drop a file the server got),
shows those rows before the server's list arrives, and sends them again after
each successful list read, which follows a reconnect; a 413 waits for the
user's next change. Throwing away a draft the server never had removes its row
for good, offline too. A move that fails (a gone space's draft) leaves the
draft where it was, since its text on this device is kept under that folder. The first draft opened in a folder takes over the text
that folder kept under the old per-folder key
(`readChatDraftClaimingFolderDraft`). Search leaves drafts out. The phone lists
and opens the same drafts. VS Code has no shared drafts: it keeps the
per-folder key, where a new draft finds the text left in that folder. A draft
left in an isolated space that is gone (deleted, applied with "Delete the space
afterwards", or a failed creation dismissed) moves to its project's root with
its text and attachments once the host's space list no longer names the space,
and so does the draft open in the composer (`lib/spaces/space-drafts.ts`):
kept on the space, it opened on a folder nothing answers for and could never
be sent.

Every way into a new session opens a fresh, empty draft, so several drafts can
wait in one folder. The draft's project and branch row ends with a "N drafts"
control while other drafts wait in its exact folder
(`components/chat/composer/ui/DraftsHerePicker.tsx`): a menu on desktop, a
bottom sheet on the phone, each entry opening the draft as its row does. It
sits in a row that is already there, so it takes no height and the centred
composer never moves for it; a list on the draft screen was tried and matched
none of the widths around it. A new Chat has one draft kept in its composer
and none stored, so it shows none.

## Folders with worktrees

A folder of the project root can hold whole worktrees: the member id is
`worktree:<directory>` (`worktreeFolderMemberId`) beside the session ids, so
the folder store and the server file it with the same assign and unassign
changes as a session. A filed worktree renders inside its folder, one level
deeper, and nowhere else under the project; filed into a folder that is gone,
it stays under the project. The work row's menu (a right-click on the row, and the "⋯" button on
touch layouts, show the same items) files it (Move to folder), a new folder included;
dragging a worktree onto a folder is not offered.

### Where a work files

Filing follows where a row lives. A session of the project root, a lane of a
run and a chat file in the root's or the Chats folders. A session inside a
worktree or a space is part of that work, which files whole, so the root's
folders are not offered to it, in the menu, a drag or a selection: filed there
it stayed in the worktree and left an empty folder. `folderOwnerKeyOf` in the
row model gives such a session the worktree's own owner key
(`getWorkFolderOwnerKey`), which only the folders inside that worktree carry;
older data can hold these, and they stay usable. The selection scope stays the
project, so a selection can still span a project and its worktrees; its folder
action takes what files in the project and leaves the rest.

Move to folder shows on every session row but the archive's: under a project,
in Chats and with Detailed rows, and in the sections and the list by time. There the folder
row may be off screen or not drawn at all, so a new folder is named in
`folders/NewFolderDialog.tsx` instead of in place. A section reaches folders through the
Folder condition (`sections/DOCUMENTATION.md`). The list by time draws every
project's root folders first, as a file manager lists folders before files,
with the project's name on the row while several projects are registered: what
they hold leaves the flat list, which stays ordered by recency. A search lists
it flat again. The project header's menu makes an empty folder. The phone neither
files nor makes folders: its swipes have no room for it (maintainer,
2026-11-05).

A session or worktree a section took out of its project stays a member of its
folder (`memberCount` on the folder row) and comes back there when it leaves
the section: the rule is the section's own ("Also show in work under
projects" keeps it in the folder as well). The folder then reads as empty, with no
chevron, while its saved collapse stays and its delete dialog counts the members.

## Sessions of the account's other machines

A folder or a pin can name a session that lives on another machine of the
account: folders are shared through account sync, and each machine reports the
title and pin of its own filed and pinned sessions
(`web/server/lib/session-folders/DOCUMENTATION.md`, `machineSessions`). The
folder store keeps that report per scope (`remoteSessions`,
`lib/sessionFolders/remoteSessions.ts`), and the row model draws a
`remote-session` row for it. The folder draws unclaimed members without a
local row and counts their membership even when another section claims them.
Pinned draws plain pins the server does not list. For a cached pin whose
machine is offline, a report from that same machine replaces its usual row
in place, so the cached session does not open. The row shows the title,
computer icon and machine name. A cached title from the matched machine wins
over the reported one. The `nodes` mark matched by `serverId` decides whether
the row is enabled. A click on an online row looks up the session directly on
that machine; an offline row keeps its title and cannot be opened. The phone
closes the sidebar once selection succeeds.

Pin lists, moving and unpinning such a row are not offered on the row: a pin is
written on the machine that holds the session, so it changes from the session's
own row once the machine is reachable here, or on that machine.

## Locations and detailed rows

- `worktreeIndex.ts` is the shared worktree index (normalized keys,
  project-root exclusion, first-wins dedupe) for the zones, project grouping,
  and the session switcher. A session in `<worktree>/sub` resolves to its
  worktree through `findPrefixWorktreeEntry` (longest path wins); the group key
  stays the worktree root. `recent/sessionLocation.ts` is the single owner of a
  session's project, directory, worktree and branch label: it resolves the
  project through the session ownership index first (managed worktrees live
  outside the project path), falls back to a path-prefix match, and finds the
  containing worktree by longest prefix. Branch labels are live-first.
- A detailed zone row has two lines of fixed height (20px and 16px). An empty
  second line is omitted; a project icon, branch, goal, linked reference,
  waiting request or expansion chevron keeps it visible, and an extension's
  mark never does. The first holds the title and the done hint, action indicator, pin,
  status icon and time; hover actions cover that cluster. The done hint comes and
  goes, so it opens the cluster: the marks that stay keep their place at the row's end. The second opens
  with the project's icon (and its name, with several projects) and holds the
  branch (or the space's name) and the state cluster: goal glyph, PR (or the zombie warning), extension marks,
  permission/question badges. It shows no provider logo: the model's provider says nothing about
  the work, and the maintainer dropped it on 2026-10-25. The linked PRs and
  issues come from `useSessionRefLines`, which the phone's rows read too.
- Extension marks (`contributes.marks`, contract in
  `packages/sdk/DOCUMENTATION.md`, *Sidebar marks*) are icons a running
  extension service puts on rows: `sessions/GuestRowMarks.tsx` draws them,
  `sessions/useRowGuestMarks.ts` reads them for one row (`useSessionRowGuestMarks`
  and `useWorkRowGuestMarks` compute a row's keys, shared with the phone's rows), and
  `lib/guests/marks-store.ts` holds them, read from the server by
  `hooks/useGuestMarksSync.ts`. The rules:
  - Place. Right after the PR badge (or the zombie warning) and before the
    permission/question badges, through the `marks` slot of
    `SessionTimelineRowBody`: in the first line's cluster on a one-line row,
    in the second line's state cluster on a two-line row. A worktree work row
    draws them after its reference mark, in the same two places.
  - Height. A mark never opens a second line, so a mark that comes or goes
    leaves the row's height as it was. On a two-line row whose second line has
    nothing else, the marks ride in the first line's cluster.
  - Count. One per extension, in catalog order, the first two drawn. There is
    no "+N": the whole-row tooltip lists every mark of the row as icon,
    extension name and text (`GuestRowMarkLines`), the drawn ones included,
    because on a one-line row the hover actions cover the cluster.
  - Which marks. Those set on the row's session, on its branch in its project,
    and on its folder or the folder that holds it (its worktree, else the
    project root). For one extension the session's mark wins over the
    branch's and the branch's over the folder's (`mergeRowGuestMarks`).
  - The row's branch is the one the sidebar already has, live first: Git state
    at the session's folder, then at the folder that holds it, then the
    worktree's recorded branch, then the row's `secondaryMeta.branchLabel`. A
    row that knows no branch shows no branch mark, so a project root switched
    to another branch does not keep the old branch's mark. After a switch the
    mark follows once the Git store has refreshed.
  - A zone row without a worktree knows the project root only when its own
    folder is the root, so a session started in a subfolder of the root
    matches a folder mark by its own folder alone there. In the project tree
    such a row lies in the root.
  - Tooltip. `{extension name}: {text}` above the mark (`RowMarkTooltip`),
    plain text, never a link. While the pointer is on a mark, its tooltip
    replaces the whole-row one.
  - Click. A mark of an extension with a panel is a button: it selects the
    row's session and opens that extension's panel there
    (`openGuestSurface`); on a worktree work row it opens the work as a click
    on the row does, then the panel for that folder. Without a panel, a mark
    that carries a link opens it (`openGuestUrl`) and selects nothing. With
    neither it is an image with an accessible name. The button keeps the
    row's press handlers off, as the PR badge does.
  - Reach. The click works where the cluster stays visible: the second line
    of a two-line row and touch layouts (`alwaysShowActions`). On a one-line
    row the hover actions cover the cluster on hover and on keyboard focus;
    a mark there takes Tab and Enter but is covered while focused, as the PR
    badge is.
  - Cost. A row subscribes by its own keys and gets arrays that keep their
    identity while their content does, so a mark set on one row renders that
    row only (`SessionNodeItem.marks.test.tsx`). Nothing polls: the sync hook
    reads `GET /api/guests/marks` on `guest-marks-changed`, on
    `event-stream-ready`, and when the set of extensions that may show marks
    changes, and asks nothing while that set is empty.
  - Not shown: rows of an isolated space (no service hears of a space's
    sessions) and VS Code (no extensions are loaded there). An icon name the
    sprite lacks draws the fallback glyph.
  - The phone. `apps/mobileSidebar/MobileGuestMarks.tsx` draws the same marks
    in the same place on the phone's session and worktree rows, keyed by the
    same hooks. A phone has no hover. A tap on a mark of an extension whose
    panel opted into the phone (`panel.mobile`) opens the row and that
    extension's workspace tab, as a desktop click opens its panel; any other
    mark shows `{extension name}: {text}` as a toast and opens the mark's link
    when it has one, and that tap stays off the row. The mark is a span with
    a 28px hit area around its 12px icon, because the row it sits in is a
    button.
- Detailed rows reach past the zones (`detailedZoneRows` keeps its name):
  under a project, every work takes the two lines too. That is the project
  root's sessions and drafts, in its folders as well (a session row's
  `detailed`, `detailedRoots` in the row model), and its worktree works (the
  group row's `detailed`). What nests inside a work stays one line: subagents,
  reviews and btw sessions under a session, and a worktree's own sessions and drafts,
  since they share the work's branch and reference. Every detailed row,
  under a project or in a zone, is laid out the same way: no slot, its text
  10px in at the first level (`sessionDetailedRowPaddingLeft`), the state at
  the end of the first line, and the chevron in the place of the second
  line's first icon: always on a session row that has something under it, on
  hover or focus on a worktree work and a run, whose marks already say they
  hold sessions. Under a project that line names the branch (the project
  root's, passed as `secondaryMeta`) but not the project, which its header
  already does; in a zone it opens with the project's icon. A worktree's
  first icon there is the worktree mark tinted by its PR. In a zone, after the
  project's icon, a plain session's branch has no icon of its own, since the
  name reads as a branch there; a worktree's branch carries the worktree mark,
  which is what tells the work from a session, and a space's name its
  instance mark. Under a project a session's line opens with the branch name
  itself, with no icon; the chevron then takes its own place before the
  name. A draft's line
  opens with a pen and names the branch its session will go to once that
  directory's git status is known. A draft without a project icon, branch or
  attachment mark uses one line.
- In a zone, once the user has more than one project
  (`useZoneProjectNames`: the registered ones plus those only a shown machine
  has; a machine's copy of a registered project is the same project), the
  project's name follows its icon on that line
  (`TimelineProjectName`): `icon name · branch`. The dot stands only before
  a session's branch, which has no icon of its own; a
  worktree mark, a space's mark, a run's mark, a draft's pen and the phone's
  branch icon already set the name apart. The icon then drops its tooltip and
  accessible name, which would repeat the printed one. Sessions, runs,
  worktree works and drafts all print it, on the desktop and on the phone. A
  project only a machine has gets the folder icon and the name that machine
  reports for it (`useTimelineRowProject`, `useWorktreeWork`), never the
  machine's name.
  One-line zone rows stay as they are: the whole-row tooltip names the project.
  A worktree work named by its branch ("Name worktrees by branch") leaves its
  task's name off that line once the project's name is there: the user chose
  the branch as the name, the two names would squeeze each other, and the
  tooltip still opens with the task's name (maintainer, 2026-11-12). Under its
  project, and with one project, the task's name stays on the line.

### Why a detailed row's chevron shows at rest

A detailed session row with sessions under it draws its chevron whether or
not the pointer is on it, as the one-line row and the phone's rows do. It
used to appear on hover or focus only, in the place of the second line's
first icon. An agent's `ownWork` session sits folded under the agent's row,
so at rest that row looked like a row with nothing under it: a user could not
find the session and had the agent make it again without `ownWork` (#7758).
The row still shows no count of what is under it (maintainer, 2026-12-06).
Where the second line opens with an icon (in a zone), the chevron takes the
icon's place, so those lines stay aligned. Under a project the line opens
with the branch name, so the chevron stands before it and a row with
sessions under it starts its branch name 16px further in than a row without.
No row reserves a column for the chevron, so a row with nothing under it
gives up no room; with several projects the project's name stays printed beside it. On a touch layout the
chevron keeps its 12px place and takes a larger hit area from a
pseudo-element (`oc-row-lead-toggle` in `styles/mobile.css`): the 36px
minimum touch layouts give buttons grew it down out of the row's box, which
clipped the glyph away and left nothing to tap.

### Why the project's name truncates before the branch

On a tight line the name shrinks first (`shrink-[999]`), down to 4rem, and
only then the branch or the work's name. A user has a few projects and knows
one by its icon and first letters; the branch is the row's own and loses its
telling part when cut. Names of 8 characters or fewer never shrink. The
maintainer chose this over keeping the name whole (2026-11-12).

### Why zone rows name the project only with several projects

With one project the name would repeat on every row and tell nothing. It is
tied to the number of projects in the app and not to what a zone holds, so a
row's second line does not change as works of another project come and go.
There is no setting for it. A project prefix in the title was rejected: it
takes width from a title that already truncates.

### Why empty detailed lines collapse at the row

Git availability alone cannot determine whether a session has a goal, linked
task or pending request. The row already reads those values and omits its second
line only when it has no content or expansion control. Detailed sessions and
drafts keep per-row measured heights in the virtualizer because their contents
can now give rows of the same kind different heights.

## Pinned

The display menu's Show pinned section toggle (`showPinnedSection`,
`sidebarShowPinnedSection`, per surface, on by default for new installs) adds a `pinned`
activity zone between Chats and In work. It lists pinned top-level, unarchived sessions, including Chats, in the shared lifecycle order.
A pinned work stays in its project or folder, and a pinned Chat stays in Chats,
in the list by time too, unless the user turns "Also in projects" off on
Pinned (`keepPinnedInPlace`, on by default); then it is listed in Pinned only
and leaves its project or Chats (`movedSessionIds`, `movedGroupKeys`). Turned off,
the zone leaves pinned sessions in their projects.

Unless "Also in work" on Pinned is on (`pinnedInWork`,
`sessionWorkIncludesPinned`, one value for all surfaces, off by default), a pinned
work is never in work, a session or a worktree alike, in any pin
list: pinning a session closes its work in the same write
(`setSessionPinned`), Track on a pinned session writes nothing
(`setSessionWorkState`), the server opens no work in a pinned one
(`web/server/lib/session-work`), a session's menu shows Track disabled with the
reason (`TrackBlockedByPinItem`), and In work leaves it out. What is still open (an older build, a worktree pin, which lives
in git apart from session state, another client) the sidebar closes once it
sees it (`works/useClosePinnedWork.ts`), each open once, so a refused write is
not retried and a later open is closed again; that also
moved the pins from before this rule out of In work. Unpinned, a session stays
done until the next message the user sends in it. So the order of Pinned and
In work decides nothing. Search lists each of them once,
in the zone (`zoneSessionIds` carries both zones' ids), and the rows follow the
same render context. Rows in the Pinned zone show no pin mark, because the
header already says they are pinned (`isPinnedZoneRowKey`); a pinned work
anywhere else carries the mark.

### Why a pinned work stays in its project by default

Pinned used to take its works out of their projects, with no choice
(maintainer, 2026-10-25). Users then had to look in Pinned, In work and the
projects to find a session, and a folder whose sessions were all pinned
looked empty. Pinned is a shortlist on top of the projects, as a bookmark is,
so its works stay where the user filed them; the chip brings the old
behavior back for anyone who wants each work listed once (maintainer,
2026-11-10).

With "Also in work" on, a pin does not touch work state, and a pinned work in
work shows in both sections. Whether it leaves its project is Pinned's choice
alone (`isPinned` in `resolveSidebarSectionMembership`), so the order of the
sections still decides nothing. In work orders by activity without the pin lift.
Done on a pinned worktree never archives it. Turned off, what is open is closed
and does not come back by itself.

### Why the sidebar asks the server before closing pinned work

A saved setting is not pushed to other open clients. One that still holds "off"
would close what another just opened, so `keepsPinnedOutOfWork`
(`lib/pinnedInWork.ts`) reads the setting first and closes nothing when the
read fails. Turning the chip off waits for the save for the same reason.

### Why a pinned work is out of work by default

The two sections used to share works, and the higher one listed a work that
was both pinned and in work. That made the order of sections a rule about
where a session lives, and a pinned session left its project whenever In work
took it. A pin is the user's own long-lived shortlist and In work is what they
are on now, so a pinned work stays out of In work (maintainer, 2026-11-10). A lead
is both long-lived and current, which is what "Also in work" is for; it is a
choice because others pin to take a session out of In work (maintainer,
2026-11-25). The rule lives in the state, not only in the list, so the
Overview, extensions and the agent tool read the same thing.

A worktree work is pinned too, from its row's menu (desktop, web) or its swipe
actions (phone): Pinned lists it after the pinned sessions, the latest pin
first (`pinnedWorktrees` on the row model), and it follows the same choice.
In its project or the list by time it leads the list, as pinned sessions do,
with the pin mark on its row.
Manual worktree order is gone (see "Why a worktree is listed among the
project's sessions"); pinning is how a worktree stays on top. The pin lives in
the branch's config beside the task title (`branch.<name>.openchamberPinned`,
`setWorktreePinned` in `web/server/lib/git`), so every client of the server
sees it and a detached worktree, which has no branch, offers no pin. During a
rebase or bisect the server reads the branch the worktree returns to, so the
pin and title hold and the pin can still be removed. The row
moves once the server's topology event lists the change, as a task rename
does; there is no optimistic flip. VS Code has no worktree works, so no
worktree pins.

A worktree work is filed in every pin list that the worktree, or one of its
top-level sessions, is pinned to (`pins` in `buildSidebarWorkFacts`): every
session inside a worktree lists under the worktree's row, so a session pinned
from its own menu would otherwise reach its list only while the worktree was
missing from the topology and the session fell back into its project's root.
The built-in Pinned zone still lists such a session as its own row. The
worktree row's pin menu shows the list it is in; Unpin clears the worktree's
pin and its sessions' pins, and Pin to moves the pin onto the worktree and
clears the sessions' pins, so no hidden pin keeps the row in a list.

A pin lives in the session's metadata (`openchamber.pinned: { at }`,
`lib/sessionPins.ts`), written through the metadata route like the work state,
so every client of the server sees it; VS Code keeps it in its own metadata
store. `useSessionPinnedStore` derives the pinned keys (runtime, directory,
session) from the global session list and overlays a click until the server
answers (`sync/session-pins.ts`, which reverts it and the caller toasts on
failure). Older versions kept pins in this device's storage
(`oc.sessions.pinned.v2`); those count as pinned until the first complete
session list of their server, when they move into metadata, a pin whose
session is gone is dropped, and one that fails to write stays for the next
load. The phone's display menu has both toggles. VS Code
shows no section toggles, so it has no Pinned zone and its In work rows stay on
one line.

## Search

The search fields of the sidebar, the phone's session list and Archive are
live: `SessionSearchInput` owns the draft text and commits it on a short
debounce, so typing renders only the field and list owners receive settled
queries. Enter commits at once, clearing applies immediately, IME composition
never commits, and Escape clears the text first and then calls `onClose`.

The desktop field is always in the header row, first, before Customize
sections and the display menu, and takes the rest of the row. At rest it has no field
chrome (`quiet`): a search icon and the word Search. Focused or filled it
takes the field look and shows its controls: the failure mark, the Search in
menu (which also holds Save as section) and the clear button. A press anywhere
on the field, its icon included, puts the caret in the input. Because the
field never hides, its text cannot filter the list unseen, so a search stays
applied while the user opens results one after another; Escape or the clear
button ends it, and that resets the scope as well. The `open_session_list`
shortcut puts the caret in the field.

VS Code's field has the row to itself, so it also shows the match count inside
the field. The desktop field shares its row with the header buttons and leaves
the count out.

The desktop header row is the search field, Customize sections and the display
menu ("…"), in that order. The pages the sidebar opens are not in the header:
they are the built-in Pages section (below). Shortcuts and About are not pages
of the list: they stay on their keyboard shortcut, the command palette and the
app menu, and About is a Settings page. A row of icons for every page said
nothing without hovering and was the first thing on screen (maintainer,
2026-10-28). The footer keeps Settings, an available update and the instance
switcher.

### Pages

`pages` is a built-in section (`lib/sidebarSections.ts`), first by default and
expanded; an order saved before it existed gets it first on read. Its caption
"Pages" collapses, drags and sits in the order like any other. Its rows
(`page` rows, `pages/SidebarPageRow.tsx`, from `pages/useSidebarPages.ts`) are
Overview (while the feature is on), Issues and PRs, Scheduled tasks, Archive,
Stats, Integrations catalog (not in enterprise mode), then each active
extension page; that is the default order, and the sections manager hides and
reorders single pages (`sections/DOCUMENTATION.md`). A row is a one-line session row: the icon in the tree's slot,
so the label starts where session titles do, the label in the row-title
colour. An open page fills its row (`oc-selected`) and the next press closes
it. A page with a shortcut (Overview, Issues and PRs, Archive) shows it in a
tooltip above the row once it has a key. Rows are buttons, reached with Tab
and pressed with Enter or Space, as session rows are; the sidebar has no
arrow-key row navigation. The section is for the desktop layout (tablets in
it included): the phone's sheet keeps its own More menu, and VS Code has none
of these pages, so `resolveVisibleSidebarSections` leaves it out there
(`pages: false`). With no page available it draws nothing. Page rows are not
works: they take no part in search, selection, session drag, pins or section
membership, and a sidebar with only pages still shows its empty state.

### Add project

Adding a project has four ways in, all `sessionEvents.requestDirectoryDialog()`:
the "+" at the end of the Projects caption (and of the list by time's caption),
always shown with its tooltip and shortcut; the last item of the composer's
project picker (Add project…, desktop popup and phone sheet); the `add_project`
shortcut (`mod+k o` by default, the leader's "open" key); and the new-install
empty state's Add project button under one line of text. With no projects that
empty state takes the place of the Projects section, whatever rows are above it
and in every grouping, once the server confirms the project list is empty. It
has no caption or title: the button already names the project. The phone's
list has none, its header has Add project; its empty drawer shows the same line
and button, on the same condition. A group of projects the user made
has no "+".

Queries beginning with `ses_` match only the full session ID,
case-insensitively and ignoring surrounding whitespace. Partial IDs and typos
return no matches, without falling back to titles or folders. `ArchiveView`
applies the same exact-ID rule to its own archived list. Search does not fetch
sessions or broaden list membership.

### Why the field is always in the header and not behind a button

A search button that opened a field under the toolbar added a row, moved the
list, and needed rules for what closes the field so that hidden text never
kept filtering. A field that is always there costs no row and no rules, and at
rest it is as quiet as the button was.

## Loading rules

- Authoritative deletion cleanup requires a complete answer from the owning
  space. A partial or failed space read cannot prove its sessions deleted; a
  space absent from the authoritative space list takes its sessions with it.
- Project selection on mount preserves launch navigation, including restored
  sessions, links and drafts. Only a later user project switch selects that
  project's remembered session. Unknown ownership keeps the switch pending until
  authoritative maps can resolve it.
- A containing worktree may label a session only when it belongs to that session's
  resolved project. Live branch lookup also checks the containing worktree root
  for subdirectory sessions, whose own directory rarely has a Git status entry.
- Worktree prefix lookup runs for each session on sidebar rebuilds and avoids
  allocating entry pairs or concatenated path prefixes in that loop.
- Any change to any session record rebuilds the whole structure, so a turn's
  start and end rebuild it several times, each on every session. What a rebuild
  asks of each session and depends on nothing else keeps its answer between
  rebuilds: a session's linked changes and issues per record and URL matcher
  (`lib/linkedIssues.ts`), a folder's chats root per set of roots
  (`lib/chatDirectories.ts`). At 4x CPU throttle with 4,000 sessions this took
  the longest task of a turn from 178 to 160 ms.
- Root-branch resolution keys its cache by project path and input branch and
  coalesces initial status bursts. The same input stays cached for 5 minutes;
  another project's settled branch cannot trigger a quadratic resolution cascade.
- Row comparators consume precomputed descendant structure and editing lookups.
  Repeated recursive subtree walks per row make a group rebuild quadratic.
  Descendant action callbacks key by IDs so a reference-only tree rebuild does
  not invalidate every row's handler.
- Folder assignment clears memberships in other scopes first, because the folder
  store deduplicates within one scope only. Persisted cyclic or disconnected
  folder and session graphs project from deterministic roots without rewriting
  their stored parent links.
- Neighbor and hover prefetch share deduplication and concurrency. Ending a hover
  cancels only its delayed timer, never an existing neighbor request. Active-session
  loading finishes before neighbor speculation, and stopped spaces are skipped.
- Explicit secondary metadata owns branch filtering: a null branch there cannot
  fall back to a raw worktree branch that the owning projection hid deliberately.
- Session reference identity includes provider, repository and item. Full branch
  status wins duplicate summaries; unknown linked change requests remain visible
  and suppress issue badges. Conflicts take precedence over failing checks, while
  pending checks and required reviews keep a change request unready to merge.
- Selecting a session or opening a draft explicitly leaves full-page surfaces,
  even when it selects the already-current session and no store transition fires.
- Archive Undo restores exactly the successful IDs on their original runtime.
  It reopens an archived current session only if the user has not since selected
  another, and does not undo unrelated side effects such as deleted btw forks.
- A session delete the user asks for, from any surface, waits 5 seconds behind
  an Undo toast (`deleteSessionsAfterUndo`). The rows and tabs hide and an open
  deleted session closes at once; Undo shows them again, reopens that session
  under the same rule as Archive Undo, and sends nothing. A second request for a
  waiting session starts no second window. When the window ends the delete is
  sent. Switching runtime inside the window cancels it for good, even if the user
  comes back before it would have ended (`captureRuntimeInstance`): the toast
  goes and the rows are released. A session the server refuses to delete shows
  its row again with the error toast and reopens under the same rule. While the
  Undo toast is up, the toaster spreads every toast out
  (`KEEP_TOAST_REACHABLE_CLASS`), so a newer one cannot cover the button. A worktree delete and the app's own deletes (`/btw` forks, retention) do
  not wait.
- Inline rename waits for menu close and focus cleanup before taking focus. Title
  selection waits until the seeded title reaches the input, and outside-click
  handling belongs to that occurrence so duplicate rows cannot save its edit.
- Scrolling closes row tooltips and suppresses new ones until the gesture stops.
  Otherwise a stationary pointer opens successive interactive tooltips that stay
  stacked while their rows move away.
- Guest-mark tone classes remain literal source strings because the stylesheet
  generator discovers complete class names statically.
- Publish bootstrap demand only for the current directory and the selected session's directory. Known project roots and worktrees are topology, not demand: rows and sessions come from the global session list, activity from the global status index and the host status seed. Every directory-scoped read makes OpenCode create and initialize a location, so demanding the whole topology created one per project at startup.
- Directory demand and refresh requests preserve path case after separator and drive-letter normalization. Case-insensitive sidebar membership keys stay inside the collection projection; sending those keys as paths creates duplicate directory stores and can address a different directory on case-sensitive filesystems.
- A never-bootstrapped directory is ready only after a complete global snapshot. Before that, the group shows global loading or failure, and Retry reloads the global list. An empty Chats zone shows its loading as a spinner on its own caption and adds no row: the list very often turns out empty, and a loading row pushed every zone below down and back up. Failures still take a row, with Retry. Previously loaded groups stay ready during background polling. Directory failures and denied folder access still use forced bootstrap or native access recovery for the affected directory.
- The sync scheduler deduplicates, promotes, retries, and limits work. Sidebar components must not reproduce that lifecycle with mount effects.
- Hide speculative work when the sidebar/chat surface is hidden: message prefetch, Git/PR enrichment and subscriptions, search listeners, sticky-header observation, and archived-folder derivation stop. Paused work keeps its last result (branches, repository status) instead of clearing it, so reopening neither re-reads every project's Git status nor redraws the list without it. Once shown, the session row tree stays mounted while the desktop sidebar is closed: rebuilding and re-measuring it was the bulk of the reopen frame (`SessionProjectCollection`). The closed sidebar skips its rendering (`content-visibility: hidden` after the close animation, `inert`), so row-owned status, permission and unseen subscriptions still re-render rows on events but cause no style or layout work. The outer sidebar remains mounted, preserving UI state and authoritative directory refresh for an immediate reopen; deferred derived work reruns from current state when visibility returns.
- A mouse resting within 18 px of the window's start edge below the titlebar while the desktop sidebar is closed shows it over the chat (`useSidebarPeek` in `components/layout`). The edge is measured from document pointer moves; no element sits there, so nothing under it loses clicks. The column stays at zero width, so the chat does not move; the same mounted tree slides out with its rendering resumed and `inert` lifted, and counts as visible for the work above. It slides back once the pointer has been away for 300 ms, on a click outside it, or on Escape. A menu or dialog opened from it (anything with a popup role portalled outside `#root`) or an inline rename holding focus keeps it out until done.
- Change-request enrichment uses worktree topology only to discover at most 50 unique demanded directories in stable project order. Repository binding selects the primary provider, instance, account, revision, and primary remote; connected accounts outside that binding add no requests, and missing or `needs-attention` bindings create no provider request. The discovery effect keys its restart on the candidate set rather than on row order (`sourceControlDiscoverySignature`): ordinary session activity reorders rows constantly, and a reorder re-reads no binding and spawns no Git process for one (#6084).
- Over the relay the discovery reads its bindings together, eight at a time inside one background slot (`readWithConcurrency`). Every request there rides one tunnel, so the background gate has no connection pool to protect, and two reads at a time left twenty worktrees waiting seconds of round trips for their branch markers. Direct connections keep one gated read per directory.
- Binding discovery shares the [repository binding owner](../../../lib/source-control/DOCUMENTATION.md) with editors and pickers. Mounted directory subscriptions refresh affected status demand after binding mutations; the existing status timer does not poll repository bindings. Auth-entry changes update only directories using that entry and do not release or reload bindings.
- Linked change requests and issues take one path whatever their provider. `getLinkedSidebarChanges` and `getLinkedSidebarIssues` (`lib/linkedIssues.ts`) read each link's address through `useRepositoryUrlMatcher()` into a `RepositoryThreadRef`; rows, worktree headers and the list's followed items (`repositoryRefs` in `list/SessionProjectCollection.tsx`) turn it into a tracked item with `repositoryThread(kind, ref)` and read one `repositoryStates` array (`buildSessionIssueItems`). A change whose state has not arrived is listed uncoloured by its provider's reference (`#12`, `!12`), as is any change no provider reads. The row's reference and status wording come from the provider's descriptor (`formatChangeRequestReference`, `getPrStatusLabel(summary, term, t)`); no surface here names a provider. Tracker items (`source: 'tracker'`, a Linear issue) are followed as `workItem(provider, identifier)` and read through `useTrackedWorkItemStates`: the tracker's own state name, in the issue colour of its category (`getTrackerItemStateLook`), with the tracker's mark from `lib/trackers/presentation.ts`.
- A worktree's PR badge reads the read contexts the sidebar registered for its directory. When the shown directories change (a sibling worktree deleted or created, a branch renamed), a directory still shown keeps its registration until the fresh read replaces it; only directories that left the shown set, or were registered under another runtime, are released (`list/registeredContextDirectories.ts`), and unmount releases all. Releasing every directory on each change blanked every other badge and branch tint until the binding reads came back (issue 5160).
- The sidebar does not subscribe its whole tree to the cross-directory live-session aggregate. Global create/structural/lifecycle snapshots drive rendered session metadata; the cached sync index only fills sessions not yet present globally and provides refresh fallback data. Row activity continues to come from the session-keyed live status index.
- Session selection does not invalidate the sidebar orchestration component. Each mounted row selects only whether its own session ID is active, while parent expansion, project selection memory, and neighbor prefetch run in small effect-only subscribers.
- Parent expansion is exclusively manual. Selecting or navigating to a subsession never expands its parent automatically. Project/worktree and `recent` trees use independent persisted context keys and receive separate stable projections, so expansion changes in one context neither invalidate nor change the other. The persisted storage key remains `v3`; older state mixed contexts and is not migrated into this contract.
- `SessionTreeItem` is memoized with a comparator over the props it actually
  reads: the row list re-renders on every virtualizer frame while scrolling and
  on every model rebuild, spreading a shared props bag and a fresh
  `renderExtras` object onto each row, so identity comparison would never
  match. Sessions and secondary metadata compare by value; a scroll therefore
  renders only rows entering the viewport, and a model rebuild only rows whose
  session changed.
- The sidebar model flattens parent/child sessions into occurrence-keyed rows.
  `SessionTreeItem` renders one row with `renderChildren={false}`; it must never
  recursively mount descendants in the shared scroller. One preorder ID pool
  plus index ranges supplies hidden descendants to subtree selection without
  copying a descendant array for every ancestor.
- The grouped view is drawn as a file tree, with the shared parts of the Files
  and changes trees (`components/views/files/FileTreeRowParts.tsx`,
  `fileTreeRow.ts`) through `sessions/sessionTreeGeometry.ts`: 6px from the
  edge (the Files trees use 8px; 6px puts root session titles where the
  project label starts) plus 12px per level, then a 14px slot and a 6px gap
  before the text. An open worktree, space, archive, folder, session or run
  frames its children with a guide line under the centre of its slot, which
  turns toward the last child in a rounded corner (`sessions/SessionTreeGuides.tsx`).
  The row model works out each row's lines (`treeGuides`, from
  `computeSessionTreeGuides` over the rows' tree levels); a line runs through
  a child's own subtree only while a later sibling follows. Project, zone and
  date headers and section captions have no depth and are outside the tree, so
  they break every line. Show more, status and empty rows inside a group carry
  its depth: they stay in the frame, receive its guides, and keep the lines of
  rows around them running. The lines draw over the row, so they show on
  its hover and selection fills, inside a box that contains the row's margins
  so neighbouring rows' lines meet.
  Worktree and folder labels are medium weight a step below full strength
  (`oc-group-label`), between the project header and the session titles at rest. Tree session rows are a little
  tighter than zone rows.
  An empty worktree group or folder (no sessions, no folders, nothing loading)
  shows no chevron, does not toggle, lists nothing under its header, and is
  always open: a collapse saved while it had sessions is dropped, so its first
  new session shows at once. A group counts as empty only once its sessions
  have loaded; before that it only looks empty, and the saved collapse stays. Collapsing a project or a worktree group, from its
  header or Collapse all, forgets its Show more state. The project
  header stays the sticky zone band above its tree. Root sessions and the
  root's folders sit at level 0; worktree, space and archive headers sit at
  level 0 with their folders and sessions at level 1; a folder's sessions sit
  one level under the folder, and subsessions one level under their parent.
  The slot holds the rotating chevron of a folder or a run. An archive
  header holds its icon there and shows its chevron in its place while the
  header is hovered or focused; touch layouts keep the icon and toggle on a
  tap. A worktree's work row holds its branch mark there, a space's its instance
  icon (see Works). Its label therefore starts where root session titles start,
  and its sessions sit one level in. On a session row the slot holds the
  chevron of a session with subsessions and stays empty otherwise, so titles
  line up. The slot says what a row is and never its state: every row's live
  state (running kind, unread, the move/rename spinner) sits on the right
  before the time. With the state in the slot a running worktree read as a
  chat, its branch mark gone (maintainer, 2026-10-26). Session rows use the
  one-line form of `SessionTimelineRowBody`: done hint, pin, the live state
  and, while a turn runs or until it is read, the turn's duration on the
  right. No row shows a date:
  every list is ordered by recency, the list by time heads its days, and the
  whole-row tooltip has the time.
  One-line rows (sessions, runs, worktree works, drafts) are 34px: the 20px
  line, 6px above and below, a 1px margin each side (`SESSION_ESTIMATE`). The
  one-line Chats, Pinned, In work and list-by-time rows (`'tree-chat'`,
  `'mixed-compact'`, session and run rows) take the same geometry at level 0,
  so titles read down one edge from the zones into the projects. Detailed
  rows have no slot: their state is on the right too and
  their chevron takes the second line's first icon's place: at rest on a
  session row, on hover or focus on worktree and run rows. Session, run and draft titles rest a step below full strength
  (`oc-title-rest`). Everything
  else on a row (time, branch, counts, icons, a PR's number) is metadata in the
  muted text colour at full strength, never a fraction of it. Only the mark of
  a PR or an issue carries its state's colour; its number stays neutral. Session, run, worktree and space work
  and draft rows take the same faint hover fill; archive and folder
  headers take none, so a pointer moving down the
  sidebar tells sessions from their containers. Show more, empty and
  status rows carry the level whose text they line up with. Reveal controls
  and group status rows also carry the group's detailed flag, so both desktop
  and phone align them with two-line titles in a detailed project root.
  Chats, worktree contents and archive rows keep the tree column; flat rows
  keep their gutterless inset.
- A row's `depth` is its tree level as above, not its parentage. Do not read
  `depth > 0` as "this is a subagent".
- The existing `ScrollableOverlay` is the sole scroll owner. The shared row
  renderer measures variable-height rows, uses stable occurrence keys, keeps a
  bounded pre-initialization window, and pins editing, focused, and open-menu
  occurrences in its range extractor. The scroller publishes its DOM element
  through callback-backed state so virtualization activates after every mount
  without waiting for an unrelated render. Archived groups must not add a
  nested virtualizer.
- An unmeasured row is estimated at the measured height of a row with the same
  kind and render context (`sessionSidebarRowSizeKey`, kept without the
  trailing section gap) plus its own gap as measured, falling back to the
  model estimate. The virtualizer keys each row with its gap
  (`sessionSidebarRowVirtualKey`): a header gains or loses its gap as it
  closes or opens, and under its plain key the old measured height would hold
  until the resize observer reported, so the rows below hopped a frame later.
  The key carries the size key too: a row that turns between one and two
  lines (Detailed rows, a row gaining or losing its second line) starts
  unmeasured, because the virtualizer keeps the measured height of a row
  that is not mounted under its key, in the other mode's height. The virtualizer corrects the
  scroll position whenever a row above the viewport measures differently from
  its estimate, and those writes land in the middle of a scroll gesture as small
  jumps; rows of one key share a height at any interface font size, so after
  the first rows mount the estimates are exact.
- Sticky project/activity identity comes from model header descriptors and the
  first visible virtual index, which keeps the live current and adjacent header
  rows mounted. `CrossfadeZoneHeaders` uses their cached virtual layout offsets
  for the visual handoff. DOM sentinels and intersection observers are not used.
  The handoff moves the live header, focus included. Chromium scrolls a moved
  focused element into view, so after a click on a header every handoff threw
  the list back to that header and the sidebar would not scroll until focus
  left it; `moveHost` keeps the scroll position across a move that carries
  focus.
- Opening and closing a zone, project, worktree, folder, multi-run or a
  session's subsessions animates like a reasoning block in the chat (200ms
  ease-out, `sessionSidebarDisclosure.ts` finds the block and
  `lib/motion/rowDisclosure.ts` holds the timing and keyframes the file trees
  share; a session row with subsessions
  carries `expanded` for it). The rows are flat virtual rows, so no
  container changes height: `SessionSidebarRows` compares each new row list
  with the one last drawn, and when exactly one header changed state with one
  block of rows right under it, those rows are clipped above a moving boundary
  and every row after them slides with it. A closed block is drawn as inert
  ghost rows at its old place until the motion ends; rows sliding in from past
  the virtual range stay mounted meanwhile. Both cover only the rows on screen
  when the header is clicked. They used to reach a viewport above and two below,
  which mounted more rows than a still list ever shows, each with its own menus
  and tooltips. Nothing is prepared past the viewport, so a scroll during the
  motion ends it at once and the list shows its final rows: kept running, it
  left a blank strip where closing rows were never drawn, and rows mounted by
  the scroll overlapped the ones still sliding. A scroll event that leaves the
  position unchanged does not end it. The block also
  fades: closing rows are gone by 60% of the motion, and an opening row comes
  up as the boundary uncovers it, solid once half of it shows. Clipped at full strength, a
  closing row stayed legible until the rows sliding up cut through it, which
  read as old content lingering over the new. An opening fade on a clock of
  its own (clear for the first 20%) left the first rows under the header
  empty while the rows below already slid away. Collapse all, search, Show more and
  live list changes do not animate, nor does anything under reduced motion.
  The phone's list is drawn by the same renderer and animates the same way.
- Shift selection and Ctrl/Cmd+A consume the model's logical row order. API
  session IDs are deduplicated only at the action boundary, after hidden
  descendants have been included. Selection is cleared on runtime switch and
  confirmed session deletion. Bulk destructive actions classify archive state
  from the model's current session records at action time, never mounted DOM or
  selection-time metadata. A confirmation owns an immutable ID and action
  snapshot; changed targets or archive authority require confirmation again.
  The current session map comes from unfiltered project sections, so collapsing
  a project or entering search cannot hide authority for an existing selection.
- A selection has one scope: a project (its worktrees included) or a zone.
  Every row Pinned, In work, a section or the list by time lists selects
  within that zone (`activity:<key>`, the zone's container key), nested rows,
  run lanes and the sessions of a worktree work listed there included, so
  Shift ranges and Ctrl/Cmd+A stay inside it and an unselected row of another
  scope starts a new selection. A folded worktree or space work or run in a
  zone still belongs to its selection, and so do the sessions an open work
  holds back behind Show more or a folded folder: they enter the selection
  entries without rows (`rowKey` null), so Ctrl/Cmd+A takes them and leaves
  the work folded, while a Shift range spans rows only. A selected session shown again in another
  scope (its In work row and its project row) unchecks there and leaves the
  rest selected. Zone rows carried no scope before, and Ctrl/Cmd+A from one
  swept in every row of the sidebar. A zone scope owns no folders: Move to
  folder is not offered for it, and folder ownership stays the session's own.
- Rename drafts stay parent-owned, while editing and menu lifecycles are keyed
  by row occurrence. Duplicate In work, project, and folder rows never open a
  second rename input, and the owning occurrence remains mounted through menu
  close completion. `useSessionRowMenuState` keeps the shared open-menu key
  pinned until close completion while a local close request drives the
  controlled `open` prop; a controlled menu whose `open` follows the pinned key
  never closes, so its deferred rename never starts.
- Folder drops carry occurrence drag keys and owner-scoped targets. A drop is
  accepted only when the current model marks every owner scope complete and
  the source and target owner match. Archived rows and archived targets never
  accept drops. A session lands in the folder whose header is under the
  pointer at release, and nowhere otherwise (`sessionFolderCollision`); the
  nearest-target rule stays for the project header sort, where it picked a
  folder the pointer never reached. A row drags only when its owner has a
  folder that accepts drops (`SessionFolderOwnersProvider`): a drag with
  nowhere to land swallowed the click that started it when the mouse moved
  4 px during the press.
  A cross-project child keeps its display parent, while its folder menu, drag
  payload, bulk-selection scope (outside a zone, which keeps its own) and
  Tracker links use the authoritative owner of the child's own directory. The drop action resolves the current row
  occurrence and checks that owner again before any folder write; a rejected
  cross-owner or stale-row drop changes no memberships. Bulk folder actions
  require a resolved owner for every selected session, including managed Chats
  resolved from their chat root. Once resolved, folder actions include only
  sessions owned by the selection scope: a foreign descendant automatically
  included by subtree selection or Select all keeps its own folder memberships.
- Session rows allow vertical touch panning before the long-press drag activates.
  The TouchSensor owns movement only after activation; disabling touch panning on
  the whole row prevents quick swipes from scrolling even when no drag starts.
- `folders/SessionSidebarFolderItem.tsx` owns activity subscriptions for mounted
  collapsed folder headers. It includes descendant activity without mounting
  those sessions; a subtask is never unread on its own. Expanded and archived
  folders do not derive hidden activity.
- One number sets the reveal of projects, worktrees, Pinned and the user's
  sections: they show that many works, that many more per Show more, and
  Show less folds back to it (`sessionBatchSize`, the profile setting
  `sidebarSessionBatchSize`, 3 to 50, set in the sections manager; the phone
  has no control and follows it). Unset, a project shows 7, 10 in VS Code,
  and VS Code's single-project flat mode 20. A run or a worktree spends one
  slot. Chats keeps its reveal of 3, and In work and the list by time list
  everything: In work is what is being worked on now, and the list by time is
  the whole sidebar (maintainer, 2026-11-14). A search shows every match in
  a zone. Show more and Show less share one row under the list, in the
  micro size so it reads as a control rather than a row: Show more while
  something is hidden, Show less once more than the first batch shows
  (maintainer, 2026-10-27). Reveal
  controls change the logical list, not the viewport's bounded mounted window.
  Show more carries the collapsed-header activity indicator after its label,
  covering only the sessions it hides, including runs and worktree contents.
  Desktop and phone mount its activity subscriptions only while Show more exists.
- Archiving or deleting a session includes its OpenCode subsessions and linked review sessions on every surface. Forks and promoted `/btw` sessions stay active. Rows pass only their `parentID` descendants (`collectParentIdDescendantIds`); `collectSessionSubtreeIds` adds global action lineage from `stores/sessionLineage.ts`, including reviews linked by `originalSessionID`, even when a row renders no children or a review lives in another directory. Archive reaches active descendants below archived intermediates without restamping those intermediates; delete includes archived descendants too. Restore brings back archived subsessions and reviews, stopping at active intermediates. `sessions/sessionSubtreeActions.ts` owns the store calls, partial-failure toasts and exact-ID Undo. The project menu's "Archive all" includes descendants of each selected session in the same batch; its dialog and success toast count top-level sessions.
- Subsessions belong to the agent run that spawned them, not to the user. They appear only nested under an active parent: the archive (sidebar bucket, auto folders and the Archive page) lists top-level sessions only, an archived subsession or one under an archived parent is hidden rather than promoted to a row of its own, and there is no restore for a subsession; it comes back when its parent is restored. A subsession whose parent is not loaded yet stays visible as a root.
- Folder membership may contain both a parent session and its descendants. Rendering treats only the highest assigned ancestors as folder roots because their normal session trees already include assigned descendants; persisted membership remains unchanged for cleanup and move semantics.
- Sidebar selection holds the clicked row's viewport position across navigation-driven sidebar updates. Wheel or touch input cancels the hold immediately, so programmatic compensation never fights intentional scrolling.
- Global session subscriptions are structural: create/delete, title, archive, directory, parent, and slug changes invalidate the tree. Recency-only `time.updated` changes do not trigger a rebuild, from the global cache or from the live child-store list: the collection subscribes only to the live sessions the global cache does not hold yet (`useLiveSessionsExcluding`), so a covered session's live bumps neither re-render the sidebar nor rebuild the structure. The separate lifecycle rank invalidates ordering only on `settled ↔ active` transitions, with root sessions ranked among roots and child sessions only among siblings of the same parent.
- The published worktree topology leaves out every checkout that holds a configured project in a sub-folder, as it leaves out checkouts that are configured projects (`partitionWorktreesByRegisteredProject` in `lib/worktrees/worktreeManager.ts`). For a project that is a sub-folder of a repository, the repository's checkout would otherwise show as a removable worktree whose delete dialog names the whole repository (issue #4666). The raw per-project lists keep that entry, because it ties a sub-folder project to its repository when one project's refresh replaces the buckets of the repository. The root-session `Move to worktree` menu does not offer that checkout either, unless the session is already there. Sessions in it outside every project folder belong to no project, like sessions in any folder that is not added: adding the repository root as a project shows them (maintainer decision 2026-10-11).
- A worktree Git still registers but whose directory is gone (`prunable` in `git worktree list`) stays in the topology with `worktreeStatus: 'missing'` and a warning icon on its group header. Its sessions remain accessible for manual movement or archiving through worktree deletion. Opening a session does not move it. The ordinary worktree delete action accepts a missing directory. Shift+click on the worktree delete button (it turns red while Shift is held) archives the group's sessions and deletes the worktree and its local branch without the dialog, never the remote branch, but only when a fresh status check finds no uncommitted changes and every commit already on the branch's upstream or, for a never-pushed branch or one whose upstream branch is gone, on the base branch the server compared it with (`aheadBase`, e.g. `origin/main`) or on another remote branch (`canDeleteWorktreeWithoutConfirm`); any other result, including a failed check or a never-pushed branch the server could not compare, opens the ordinary dialog. Topology discovery remains event-driven, including `session-created` and server `worktree-changed` control events, with no idle polling. A `session-created` event refreshes only the project whose root is the session's directory or whose known worktree holds it (`resolveProjectForCreatedSession`); any other directory, such as a new worktree nobody has listed yet, gets the full discovery, because a registered folder above it does not prove which repository it belongs to. After an instance switch the project list comes from the local cache, so discovery can run before the instance answers: projects whose discovery failed are discovered again once when the connection comes up. The worktree list and project-root caches are keyed by path, so a runtime switch clears them. The server sends `worktree-changed` after its own worktree create/remove and when a status or listing request notices that a repository's worktree set changed (see `packages/web/server/lib/git/DOCUMENTATION.md`); the event names every directory of that repository the server has seen, and the sidebar refreshes each registered project among them once, bypassing the 30-second list cache. A worktree this client created and is still bootstrapping keeps its `pending`/`invalid` status through that refresh. Hosted mobile and the desktop mini chat handle the same control event through `lib/worktrees/worktreeTopologyRefresh.ts`; VS Code intentionally excludes worktree topology.
- A worktree this client is removing shows it on its row, from the user's confirmation until git answers: a spinner replaces the branch icon, the row dims and its delete action hides. The desktop and phone worktree rows and the phone's project-edit worktree list all read `lib/worktrees/worktreeRemovalState.ts`. The row leaves with the topology once git confirms. It does not fade out: the server's `worktree-changed` refresh drops it as soon as the removal finishes, which would cut any exit animation short. A failed removal clears the state and the row returns to normal beside the error toast. Removing the files of a large worktree takes tens of seconds, so the spinner stays for as long as the deletion runs, never shorter. Another window removing the same worktree shows nothing until the topology refresh drops the row.
- Opening the root-session `Move to worktree` submenu force-refreshes the owning project's worktree topology so externally created worktrees appear without a full reload. While that refresh runs, the menu keeps the last known primary/linked topology visible; if the refresh fails, the stale topology remains and the load failure state stays explicit. Failure cleanup never removes or manages an existing destination worktree. The owning project resolves from the row's project id, then from the session's directory, then from the session's worktree metadata `projectDirectory` — the last step keeps sibling destinations listed for a restored session whose own worktree directory was deleted.
- Move session… is `Another project…` at the top of the session menu's `Move to` submenu, and a plain `Move session…` item where there are no worktrees to list (Chats); the composer's row offers it when the folder is gone (`MoveSessionDialog`). It lists the projects in sidebar order, the current folder disabled, then Choose folder…, which adds the picked folder as a project through the ordinary dialog and moves the session there. The session and its subsessions move, files stay, as in every session move. Subsessions, archived sessions, sessions in an isolated space and VS Code have no menu entry; a subsession's composer row moves the tree from its root; VS Code's composer row lists the workspace folders without Choose folder…, because only opening one adds a workspace folder. Chats use the same entry.
- Unarchiving a session whose directory the server confirms missing (its worktree was removed while it sat in the archive, by this app, by hand or by git) moves it, with its subsessions in that directory, to its project root (`lib/worktrees/relocateRestoredSession.ts`, maintainer decision 2026-10-02). OpenCode cannot run a prompt in a missing directory (it answers 500), while `session.move` works from one and appends a `location-switched` record that tells the model its working directory changed. The project root comes from the same ownership index as grouping (directory first, then OpenCode project metadata), so it survives a restart. A toast names the cause, the missing folder, not an action of this app. An unknown availability answer, an unresolved project or a missing project root leaves the session where it is; a rejected move shows an error toast.
- Cleanup after a PR merge is opt-in (`mergedWorktreeCleanupEnabled`, Settings → Sessions → Finished worktrees, beside archiving on Done, off by default; maintainer decision 2026-10-02). `hooks/useMergedWorktreeCleanup.ts` reads the bound branch PR status (`getFreshestBranchStatusForDirectory`) for each discovered linked worktree and, while the setting is on, has the server follow the open PR of every such worktree, collapsed projects included, so a merge is seen without its row on screen; finding a branch's first PR stays with the rows on screen, and `lib/worktrees/mergedWorktreeCleanup.ts` decides: wait while the host reports a session there running or cannot be asked, a background command runs there, the open session is there, or the worktree is the directory on screen (`lib/worktrees/worktreeUse.ts`, shared with Overview and Works); otherwise archive the worktree with its sessions. An archive keeps uncommitted work and commits outside the merged PR, so the earlier rule (remove only a checkout with nothing to lose, keep the rest) is gone with the checks it needed. A worktree and PR pair that was archived or restored is done with (remembered in local storage). A failed archive is retried after 1, 5 and 15 minutes, then hourly, with a toast only for the first failure; the retry state lives for the app run, so a reload tries again at once. A worktree being archived or removed right now is skipped, so Done and a pass never archive it twice; a worktree the user restored from the archive is marked handled for its PR on the next pass (`takeRestoredWorktree`), since restoring a merged worktree is taking it back. It runs on desktop and web only; VS Code has no worktrees and a phone would race the desktop it drives.
- CLI/server-created sessions use the low-frequency OpenChamber control event stream to refresh only the created session directory. The same event re-lists the worktrees of the session's project, or of every project when the session's directory is not a project root or a known worktree, so a newly created external worktree gains ownership without a view reload; it does not re-enable broad session or streaming subscriptions.
- A successful restore on the current runtime promotes only the session's ephemeral list-order rank. It does not change timestamps or live status, and it resets on a runtime switch.
- `useProjectRepoStatus` reads Git status once per project path while the sidebar is visible. A change to the project list that adds no path (collapse, rename, color, last opened) reads nothing; an added project reads only its own status; a failed read is retried on the next list change. New paths are prefetched through `GitAPI.prefetchProjectStatuses` while the store joins each directory's own promise. The HTTP adapter streams each completed directory into its cache and store without waiting for the batch; VS Code keeps its native bridge reads. Hiding the sidebar preserves its known paths; showing it re-ensures them, and switching runtime starts over.
- Structural updates rebuild grouped nodes only for projects whose local sessions, worktrees, repository state, branch, or worktree-ordering ranks changed; unchanged project sections preserve references so memoized group/session descendants skip the update wave. The grouping builder therefore keeps its identity across inputs the section cache compares per project: it reads git branches and lifecycle ranks at call time, and keeps the session ownership map while every session's scope directory is unchanged (the ownership index itself is rebuilt on any session-list change). Without a search query every group shares one empty search-data map, so a rebuilt section does not invalidate the others' group headers.
- Empty successful lists, unresolved loads, and failed loads are separate UI states. Failed groups expose Retry and retain prior data.
- List loading and workspace initialization have separate states. The spinner follows only the list queue; config, MCP, LSP, and live-state recovery cannot keep a successful empty list spinning. A core initialization failure has a separate localized notice and reuses the retry/native-access actions without clearing loaded sessions.
- Directory permission failures remain visible even when stale sessions are retained. Flat groups inspect every represented root/worktree directory; local Desktop may open the native picker for the exact failed directory, while other runtimes keep the ordinary Retry action.
- Pins and folder assignments are not pruned from the first startup snapshot or from optimistic mutations. Confirmed local deletion and routed external deletion clean immediately; a later authoritative omission after an established baseline covers missed external delete events.
- Pending-permission/question row badges are buttons, and a one-line row keeps them past its meta cluster at the row's end, outside what hides on hover or while the row menu is open. The hover actions then sit beside them: `resolveSessionRowActionLayout` moves the actions in by the badges' width (`endBadgeCount`) and widens the title's actions reserve by the same amount, so a row's text does not move when the pointer arrives and the badge stays under it. Rows without a badge keep the plain layout. Always-visible-actions rows already reserve the actions' room, as padding on the row or on the cluster at its end, so they keep their actions where they are. VS Code shows its actions only on hover even under `alwaysShowActions`, and it makes room for them with hover padding on the row; with badges at the end that padding would pull the badges out from under the pointer, so there the actions move in beside the badges as above, and the hover padding goes on the meta cluster before the badges instead (`endBadgeActionsRoomClass`). A detailed row shows the badges on its second line, which the actions never cover. In multi-select the badges are plain marks inside the meta cluster again and hide with it. Like the phone's, the badge buttons opt out of the 36px minimum a touch layout gives buttons (`mobile.css`), so a tablet's desktop rows keep the 12px glyph in line.
- A row's menu (session, worktree, run, project header) is its right-click menu. With a mouse there is no "⋯" button for it: it only repeated the right click and took room the title fades under. Touch screens keep the button: always shown in touch layouts (`alwaysShowActions`: the phone surface and tablets), and revealed like the other row actions on a touch screen elsewhere, such as the desktop app on a touch laptop (`pointer-fine:hidden` hides it for a mouse). The hover reserves count it only where it always shows, since a hover comes from a mouse. VS Code's webview leaves the right click to the page, so it has no button either. From the keyboard, Shift+F10 on a focused row opens the same menu under it (`components/ui/contextMenuKeyboard.ts`, wired into `ContextMenuTrigger`); Mac browsers do not turn that key into a right click themselves. The reserve the hover actions take is counted from the buttons actually shown.
- Hover-revealed actions on session rows, worktree headers and project headers swap in over the row's end (the right, or the left in a right-to-left layout) at once, without a fade; they do not re-lay the row out. What they cover (date, branch, badges, indicators) hides in the same step, and the title or label's tail fades away under them through the `oc-actions-mask` utility (`index.css`): the row's text line is an `@container`, `--oc-actions-reserve` says how far the actions reach in from its end edge, `--oc-actions-inset` how far the masked text starts from its start edge. A title whose own direction differs from the interface (`dir="auto"`) starts under the actions, so it takes `padding-inline-start` of the reserve instead of the fade. Reserves, insets and the mask's own gradient stops are rem so they track the interface font size, and the mask multiplies reserves and insets by `--padding-scale` because the buttons and offsets they describe are spacing tokens that grow with the density setting; a pixel reserve would stop short of the buttons at larger sizes and let the title show through. Change a reserve whenever an action's size, count or offset changes. Only permanently shown actions (`alwaysShowActions`) take layout room.
- Tooltips that list PRs or issues (session rows, timeline PR badges, worktree headers) render them as links through `sessions/SidebarRefLinks.tsx`. A link into a repository that is none of the project's names it after the number (`#118826 · dotnet/runtime · Completed`), since numbers are per repository; the repository is the part that truncates, and it is asked only while the tooltip is open. The chat's Context sources rows name it the same way (`useOutsideRepository`), where the title is what truncates. The PR badge and header tooltips close 750 ms after the pointer leaves, so the pointer can travel in; the whole-row tooltip closes at once and relies on the popup staying open while the pointer heads into it. The action buttons of a session, worktree, run or group header row sit in their own `TooltipProvider`: the pointer crosses them on the way, and a same-group tooltip would replace the open one at once. Each takes `DeferredTooltip`, so a button nobody reached mounts no tooltip. Their "…" menus are `DropdownMenu deferred`, and a row's export dialog mounts only once an export asks for it, closed first so its first opening animates like the later ones, so a row on screen keeps no menu or dialog root of its own beyond its context menus (`components/ui/DOCUMENTATION.md`, *A menu in every row of a list*). Every row but VS Code's has the whole-row tooltip, opening to the right (title, time, project, branch, links, recap); every other tooltip on a row, a header's folder name included, opens above its element (`sessions/RowMarkTooltip.tsx` for status marks), so it never covers the neighbouring marks and actions. A session menu item that opens a submenu explains itself only while disabled: the hint would cover the open submenu.


## Project action indicators

`SidebarTerminalActivity` shares terminal discovery with the project action views and the
terminal panel while the sidebar is visible. One server listing covers every directory on this
computer's server, including collapsed projects. A directory in an isolated space or on another
machine is not in that listing, so the sidebar never reconciles it from there; while such a
directory has a running project action, the sidebar lists that directory on its own server. The sidebar keeps that loop running only while a project action is
known to be running anywhere; with nothing running it lists once on mount, to pick up
runs another client started, and then stays quiet so an idle sidebar costs no polling. It preserves local mutations newer than the listing and keeps known
state on failure. Terminal discovery is separate from OpenCode session bootstrap.

`DirectoryActionIndicator` reads only its directory's terminal metadata. Output chunks and
unrelated directories do not rerender it. It displays a static `pulse` icon in `status.info`
for live project actions, including auto-discovered commands. Persisted idle tabs and ordinary
interactive terminals do not indicate activity. This indicates process activity, not server
readiness.

Grouped views show the icon on project-root and worktree headers. Flat project views show
it on the project-root header and on sessions in linked worktrees. In work shows it on every
session with an active action in its own directory. Archived buckets do not show action
indicators. Indicators stay inside the existing row/header action-padding boundary, so
hover, keyboard focus, and always-visible action buttons move them left without hiding them.

## Decisions

### Why a session delete waits in memory and is dropped on reload

A misclick on Delete, Shift+click Delete or the bulk shortcut removed a session for good, and the confirmation dialog can be turned off. The delete now waits 5 seconds, as a note, plan or memory delete does in Project knowledge (`pendingKnowledgeDeletes.ts`). The pending delete lives in the window's memory, so a reload or a closed window inside those 5 seconds drops it and the session comes back. Flushing it on the way out would delete what the user may have been about to undo, and a page that unloads cannot wait for the answer anyway. Only the places that open a session (sidebar, Archive page, session tabs, both switchers, Overview, command palette, conversation search) hide it while it waits, through the same overlay a running delete uses, and a chat column still showing it, such as a side chat, swaps its composer for a "Session deleted" row (`useSessionAwaitsDelete`), so nobody writes into a session about to be deleted: removing the record from the stores would start folder, tray and persistence cleanup that Undo could not take back.

### Why every row resolves a session's directory the same way

A blocking-request badge asks which directory store owns a session. The phone used to answer that by reading the global session cache by id, a second resolver with different fallbacks (no row session, no worktree path, no group directory). One session could then show its badge from its store on the desktop and from the additive index on the phone, which disagreed exactly after a lost settlement. `selectBlockingBadgeSessionScopes` is the only resolver: it walks the row's node, takes the session's own directory, then the node's worktree path, then the caller's group directory, and drops a session nothing can place. The row, the switcher and the phone all pass its scopes to `useSessionBlockingRequests`, so a session shows one badge everywhere; that lookup reads the cross-directory index only until the owning store's request snapshots are ready, and the store alone after, so no surface keeps a settled badge.

### Why merged cleanup asks the host whether a worktree is busy

The per-directory status cache (`getSessionLiveActivity`) answers "unknown" for a directory whose child store was evicted, which happens after 20 minutes nobody looks at it. A worktree waiting for its PR to merge is exactly that directory, so a cleanup gated on "confirmed idle" from the cache waited forever. `readWorktreeUse` asks the host's active-session map, one request that covers every directory, and treats a failed request as unknown, so the next pass retries.

### Why row text has three levels and metadata is never faded

A row's text takes three levels: a title that needs the user (full strength,
semibold for news), a title at rest (`oc-title-rest`, halfway between body and
muted text), and metadata (the theme's muted text colour). Metadata used to stack opacity on top of the muted
colour (`/40` to `/80`, eight levels across the sidebar); at `/50` the time and
branch measured 2.4:1 in OpenChamber Dark and 2:1 in Light, under the 4.5:1
readable minimum. Themes already keep the muted colour readable on their
canvas, so a fraction of it undoes that. Resting titles moved up a step so
they stay above metadata that is now full muted. The step is a mix of the two
colours, not body text at 80%: light themes keep body text soft, and at 80% it
measured at most 0.11 above muted, and often below it, in every built-in
light palette. Folder and archive labels take `oc-group-label`, three
quarters of the way to body text, for the same reason: at 85% of body text
they fell under the resting titles they contain in every light palette.

### Why a one-line row's badges sit beside the hover actions and not under them

The badges open the waiting session, so they have to stay reachable on the hover that reaches them. Inside the meta cluster they hid as the pointer arrived, and the actions took their place. Moving the badges in on hover would shift them under the pointer; reserving their room all the time would cost every row title width. Moving the actions in by the badges' width costs only the rows that wait.

### Why hover actions appear without a fade

The actions and what they cover swap in one step. A fade on every pointer
pass over a list reads as lag, and the mask under the title already keeps the
swap from jumping.

### Why the header uses the row's session menu and not its own

The header's tab menu was once a separate copy. It drifted: no Pin or Track,
a one-step Move to worktree, another name for Mini Chat, and fewer items on
an inactive tab. A header tab and a sidebar row are the same session, so
there is one menu. A surface supplies only what it alone knows, and an item
added to the menu reaches every surface at once.

### Why the session menu groups the way it does

The menu reads top to bottom as: where else to open it, its name, how it is
marked and where it lives, what leaves the app, and removal. Similar items
share a submenu only when there are two or more of them: `Open in` (new
tab, side panel, Mini Chat, run overview) and `Export` (Markdown and extension actions)
fall back to a plain item when only one applies, because a submenu of one only
adds a hover. In VS Code's opt-in session-tab mode, the run overview opens in
a member session's editor tab; a run row with a fusion opens its chat tab.
Open run overview shows only while the run has two active
members, as the run itself does; the survivor Keep leaves has no run to show.

### Why the session menu takes no new items

A session row's menu is already as long as it should be. A new session-level
action goes where actions of its kind already live, such as the chat's
work-status panel (`components/chat/work-status/`), and not into the row menu;
a "Link PR" entry there was turned down for this reason. Keep warm, Take
over on an agent's worker session only, and New tab under `Open in` are the
items added since, because the maintainer asked for those placements. Add a menu
item only when the maintainer asks for that placement.

### Hierarchy ideas that were tried and rejected

These came up while making the list read less cluttered, and the maintainer
turned each down. Propose one again only with a reason that is new.

- A "main" header over the project root's sessions: a level of hierarchy that
  made the list more complex. Root sessions sit directly under the project
  header.
- Project and zone headers as full-width tinted bands with hairlines, as
  collapsible sections look in other apps: tried in the running app and
  reverted. Headers are set apart by space and label weight (see "One view").
- Grouping In work by state (running, waiting, idle): the lifecycle order
  already lifts a work when a turn starts and when it finishes.
- Naming a worktree row after one of its sessions: see "Works", a worktree is
  named by its task or branch.

### Why every project list follows the sidebar's sort and has no sort of its own

The maintainer decided (#4829) that a project sits in the same place in every
list, so Settings, pickers and dialogs take the sidebar's project sort and
offer no control of their own. The Settings project selector sorted A to Z on
purpose before; that is replaced. The hook recomputes "Recent" from the global
session list instead of reading the order the sidebar last drew, because the
sidebar is not mounted on every surface (the phone drawer while closed,
another VS Code webview).

Scheduled tasks puts the projects that have tasks above the rest and adds a
search, with the sidebar's order inside each group. A second copy of the sort
menu there was proposed (#9015): the sidebar's menu is one click away at every
desktop width, and no sort says which projects have tasks.

### Why one view replaced Tree and List

Tree grouped sessions by worktree and List grouped them by project or time,
and neither said what the user was working on: a worktree was a folder of
sessions, and the reviews, forks and dispatched sessions of one task were
separate rows. The maintainer chose one view whose row is the work (a worktree
or a session in the project root with what grew out of it), named for its task,
with the grouping as its only choice (2026-10). Rows are one line with no
project icon and no date: the order already says how recent a work is, the
tooltip names its project and time, and the room goes to the title.

### Why the list by time has day headings and its rows still no date

One long run by recency made earlier work hard to find. The maintainer
accepted day headings the way a phone's lists show them, with no new setting (#6325).
A date on every row would spend the width the title needs and repeat itself
down a day; one heading per day says it once.

### Why a worktree is listed among the project's sessions

A worktree was a block of its own under the project, after every session of
the project root, with its own sort (recent, manual with dragging, A to Z).
Once a worktree became a work like a root session, that block hid it: a
worktree with the newest session sat under Show more, below sessions days
old. The maintainer decided (2026-10-24) that a worktree is a task like any
other of the project, with a collapsible group of its own, so it is listed
among them by its latest activity, and the worktree sort, the saved drag
order (`oc.sessions.groupOrder`) and worktree dragging went with the block.

### Why a row's hover card names the session's own project and not its group's

A child session listed under a lead can run in another registered project.
Every row in a project group is stamped with the group's `projectId`, so a
hover card that read it named the lead's project while the session panel
named the child's. The card reads the row's owner project instead
(`ownerProjectId`, falling back to `projectId` only where no owner is
stamped), so a child with no resolved owner shows no project line rather than
the group's. Restoring the group fallback brings back the wrong name. The
project icon of a detailed zone row still reads `projectId`: those rows are
roots, where both agree, and on VS Code the owner index matches a directory
exactly, so a session in a subdirectory has no owner but keeps its icon.

### Why the phone draws the desktop's rows and not its own list

The phone had its own list, built in its drawer: Tree and List views, worktree
groups, its own In work, per-folder drafts. Once the desktop listed works, the
two answered differently what the user was working on, and every change to
works had to be made twice. The maintainer chose (2026-10-24) one model for
both, with the phone's rows for a thumb: swipe instead of hover and menus,
the chevron always shown, two lines by default. The phone keeps its own
renderer rather than the desktop's rows, whose hover actions, menus and
drag-and-drop a touch screen cannot use.

### Why tree guides end in a corner at the last child

The Files trees draw one straight guide per ancestor level down every row.
The session tree frames a group instead: the line starts under the open row
and stops at its last child with a corner, so where a worktree's or a
session's children end reads at a glance, and a long tree is not striped by
lines that run through rows they do not belong to. A group's Show more, status
and empty rows sit at its child depth and count as its last children, so the
frame continues through them rather than breaking a gap above them. Rows with
no depth (project, zone and date headers, section captions) remain outside the
tree and close every line.

### Why a dragged project or section folds the list, and not a drop line

Rows drag the way a flat list of tabs does: the whole row lifts after 4 px of
mouse travel or a 200 ms touch press, a press on a button or switch in the row
works that control instead (`rowDrag.ts`, the row's own toggle carries
`data-row-drag`), a copy of the row as it was drawn follows the pointer up and
down only (`RowDragPreview`, `keepRowInList`), and a drop lands at once with no
flight back. Projects and sections are blocks of rows in one virtual list,
though, and a header sorted among its siblings left its rows behind, so the
other headers slid over them. The maintainer chose (2026-10-31) to fold the
list while a project or a section is held (`list/blockDrag.ts`): every project,
and for a section every section too, shows its header only, so the headers
slide past each other as single rows do, and the rows return on drop. A drop
line over a still list was the alternative: steadier, but nothing makes room.
The fold waits until the drag has measured where the header was picked up, or
the copy would start from the folded place; the held header stays where it is
on screen as the list folds, and where it was let go as the list opens
(`heldRowRef`), or where it was when let go in its own place. While sections
fold, Projects keeps its caption even with nothing above it, so a section can
be dropped above it. A project in a group of projects sorts the group's own
order, kept in the section, whatever the projects' sort; Projects sorts by
hand only when sorted manually. Session rows only drop into folders: their copy
follows the pointer, and nothing makes room.

### Why the list keeps the row the user sees and not the scroll position

Rows above the viewport changed and the scroll position stayed, so whatever
the user was reading slid away. Turning Detailed rows on or off changed the
height of every row at once: with 360 sessions and session 108 at the top,
Compact showed session 21 and Detailed after it session 142, since the
shorter list clamped the position at its end. A session an agent created in
the background pushed the list down a row, five of them five rows. On every
rows change that is not the user's own (`isSessionSidebarUserChange`),
`SessionSidebarRows` finds the row under the line just below the pinned zone
header (`getPinnedZoneHeaderHeight`), at the scroll position read before the
new rows reached the DOM, and scrolls so it sits there again. A row that
changed height keeps the same share of it above the line, not the pixel
offset: a pixel offset into a 51px row can lie past the end of the same row
at 32px, and a round trip through Compact then landed a row away. The line
sits under the pinned header because the row at the scroll top is hidden by
it; anchored there, the first row the user sees moved by 20px.

The row under the line is skipped when it moved elsewhere in the list (a
session that became active and went to the top, with its open subsessions;
a project sorted by recent activity that went above): following it would
scroll the list away. What stayed is found in two steps, each the longest
run of blocks whose new positions keep their old order, so whatever is left
out is the fewest blocks that moved. First sections, a project or zone with
everything under its header; a tie goes to the section on screen, since a
project going above it and it going below that project are the same change.
Then works inside the sections that stayed, a session or run with the rows
open under it and every other row on its own. The anchor is the first row of
those on screen. Rules tried before this followed what moved: checking the
row above a subsession (its parent moved with it), taking the shift most
rows on screen share (an open tree filled the screen), and the longest run
counted by rows or by works across projects (an open tree or a larger
project outvoted what it jumped over).

What the user does to the list keeps its own behaviour: a header opening or
closing (it has its motion), Show more or less (the new rows show where the
control was), subsessions shown or hidden, a search, projects or sections
dragged into another order. Most are told apart by what the user sets on rows: open or
closed, the count Show more asked for (`requestedCount`; `currentCount`
also moves as sessions arrive). A row that offers nothing to set is left
out: a session gains or loses its chevron, and an empty group or folder is
always open, as sessions come and go. A changed project order looks the same
whether the user dragged it or projects sorted by recent activity moved on
their own, so the drag says so itself: `SessionProjectScroller` names the
header it holds (`heldRowRef`), and the next change of the rows keeps that
header where it is on screen instead, with no disclosure motion. A project moving above the viewport on its own is
anchored like a session doing so. A hidden list (the phone's while projects
are reordered) keeps nothing. The sidebar never scrolled to a session the
user opened or created, and still does not; the phone's drawer brings its
row into view after the anchor (`scrollRequest`).

### Why rows read the live record and the structure rebuilds on a structural key

Every change to a session record replaced the global list, and the sidebar
rebuilt its whole structure from about 4,000 sessions for it: several times at
each turn's start and end, while the rows that changed were one to three. The
structure now keeps its input list while every record in it has the same
structural key (`list/sidebarStructureKey.ts`): the record minus the fields
only a row shows (tokens, cost, outcome, model, agent, `time.idle` and the
`openchamber.turn` and `openchamber.turnSigns` metadata), plus the facts the
structure derives from them (a done or review suggestion, which `time.idle`
decides, and a waiting reply, which `time.idle` and `time.busy` decide).
`time.updated`
counts only while the sidebar reads it: projects sorted by recent activity, a
custom section filtered by activity, a search. A row reads its session's
current record from the global store by id (`sessions/useLiveSessionNode.ts`),
so what it shows follows the record even when the structure kept an older one.
The live marks of a row (running, unread, the turn's length) already come from
stores of their own. A new field read by the structure belongs in the key, and
the key test (`sidebarStructureKey.test.ts`) names the fields left out.
Rejected: patching one row inside the built structure, which every derived
index (ownership, grouping, sections, row model) would have to support.
Measured at 4x CPU throttle with 4,000 sessions and four sessions in a turn:
structure builds per turn went from 5 to 7 down to 2 and the sidebar's time
from about 420 to 285 ms; time in tasks over 50 ms fell by 37 percent. What
still rebuilds the derived indexes at a turn's start and end is the ordering
store: a session going active and settling again publishes new ranks, and
group order reads those ranks too.

Drafts follow the same split. Typing saves the open draft over and over, and
each save used to rebuild the sections. `list/draftOrder.ts` hands the structure
a new list only when a draft's place or order changes, and a draft row reads its
text from the store by id (`works/useSessionDraftRow.ts`).

## Machines

The display menu offers "Show other machines" when a machine is paired, even
if it is offline or the list is empty. `sidebarShowOtherMachines` defaults to
on for each surface. Turning it off hides other machines throughout the sidebar,
including search, drafts and pins or folder entries reported by account sync.
The saved choice paints from local storage before settings sync. Connecting to
the same saved server on launch keeps it; switching to a different server
resets it until that server's preference arrives.
The sidebar filters its inputs before grouping and pagination. The session
cache and machine list still serve open tabs, notifications and the machine
picker. Switching the window to a server makes that server's own work local.
Hidden sessions leave the bulk selection. Folder moves still check every
matching checkout because a local session can belong to a folder there.

The Projects tree lists registered projects. Sessions of a matching machine
checkout are ordinary rows of their project's root group, ordered by time with
the local sessions and capped by the same Show more. If the preferred hub
checkout is gone, the first registered match in the machine mark owns the
sessions. A checkout without a registered match is a project of its own
(`list/useMachineProjects.ts`): after the registered projects in every sort,
the machine's name and status beside its label (`ProjectMachineMark`). Its id
comes from its machine folder, so its sessions, worktrees, folders and place in
a user section follow the ordinary project rules. Its header leaves out what
only a registered project or a folder on this computer has (Close, Edit,
reordering, reveal, Manage worktrees, Spaces, Source Board), and New worktree
shows while the machine is online. No project list holds its fold, so the fold
stays in the browser's `oc.sessions.projectCollapse` key.
A machine's folder never decides the active project, so what starts from an
open machine session asks `lib/locations/machineProjectAt.ts` for its project:
New session (`sync/draft-project.ts`), and a quick worktree and the command
palette's New worktree (`lib/worktrees/machineProjectInView.ts`). New worktree
(shortcut, menu, Quick worktree, dialog) keeps a matched registered project's id
for grouping but always works in the machine's checkout, so the worktree is made
on that machine; a machine folder no project resolves for, an offline machine
included, still targets the machine and never falls back to this computer. The chat
header and the window title name it through `../useOpenProjectLabel.ts`. The
projects leave the sidebar when the policy's `remoteMachines` is off.

The root group's folder scopes include every matched checkout next to the
project root (`folderScopes`), so the checkout's folders, its filed sessions
from other machines and its failure line ("Can't open this folder on
<machine>") show under the project. Each failed or paused folder of a group
keeps its own status row and Retry (`others` on the group status), so one
folder's failure never hides another's. A checkout session's folder owner is
the project (`resolveSessionFolderOwnerKey`), so it files into the project's
folders; a machine worktree and its sessions own `work:<directory>`. Filing
needs only the folder scopes the move changes to have loaded
(`incompleteScopeKeys`, `canWriteFolderScope`): an unopened checkout blocks a
move into or out of its own folders, never one between two local folders. The
session menu's Move to folder reads and clears the same project scopes,
checkouts included. A worktree
the machine lists inside the checkout folder keeps its own group, while any
other sub-folder of the checkout stays with the checkout. Each machine session row carries the server
icon with the machine named in its tooltip, never as visible text (`place:
'machine'` from the session's own folder; see the place mark above). A machine
worktree is an ordinary worktree group, ranked among the local worktrees; its
row is laid out like a local worktree's (worktree icon before the branch, the
same "Name worktrees by branch" naming) with the server icon added: it takes the
one-line row's leading slot (after a lead's face when the work has one), with the local worktree icon right after it so the
row still reads as a worktree (on touch too, where the slot keeps the server
icon and a tap on it toggles), and leads the detailed meta line; the tooltip
names the machine and the branch. The owning machine reports the worktree's
task name, branch and pin, and only a worktree in that report is a worktree
group. A session in any other folder of the machine (a worktree the machine no
longer has, one the hub remembers from the composer, a sub-folder) is an
ordinary row of the project's root group, as a session of a deleted local
worktree is, so no worktree action is offered on a folder that is not one. Work rows take their
actions from `useWorktreeWork`, so the desktop and phone rows of every placement
(the project, Pinned, In work, a folder) offer what the local twin offers
(`works/machineWorkActions.test.tsx`). Git actions address the project on that machine;
a remembered session directory alone does not enable worktree removal. Its sessions carry no mark of
their own. Ownership prefers the checkout the machine lists the
worktree under and then uses an unambiguous project id learned from sessions on
that machine. Each session retains its own directory for requests.

A session of another server (a space or a machine) is always a known session
of the sidebar list (`list/sessionCollection.ts` asks `upstreamKeyOf`): its
folder is never a registered project of this computer, so the registered-folder
filter would otherwise drop every machine session before ownership sees it.

A machine that is offline uses the existing read-only session behavior. VS Code
shows no machine sessions or groups.

### Why the project header's "+" follows the last-used machine

Outside Separate by machine, a registered project with a matching machine
checkout has one header for both copies, and its "+" named the local root, so
a new session always started on this computer even when the project's last
draft was on the machine. The new-session shortcut follows the folder in
view, and the remembered last draft when no session folder is in view. The
header (desktop and phone, New lead included) now asks the draft store to
prefer the last-used machine (`preferLastUsedMachine` in
`sync/session-ui-store.ts`). An open session of this project says where the
project is in use, as it does for the shortcut; otherwise the remembered last
draft does. While that folder resolves to a listed machine checkout of this project, the draft opens at that checkout's
root, so a remembered machine worktree or sub-folder does not carry over. A
last draft in another project, a checkout the machine no longer lists, a
machine known to be unreachable or hidden (Show other machines off, or the
policy's `remoteMachines` off), or a local folder leaves the draft at the
local root, and every other caller that names a folder keeps naming it.
Until the machines report, a missing checkout proves nothing: such a click
opens at the local root but keeps the remembered machine, so the next click
can still follow it.
Separate by machine gives each computer its own header, so the store ignores
the preference there: this computer's "+" stays here and the machine's header
names its own checkout. The headers always ask and `sync/draft-project.ts`
alone holds these rules. The header still passes the local root, which VS Code's session
tabs use to pick the workspace; VS Code shows no machines, so nothing
changes there.

### Separate by machine

The display menu's Separate by machine (`splitByComputer`,
`sidebarSplitByComputer`, off by default) shows while a machine is paired. It
gives each computer a heading with its own list below: this computer with its
sections first, then each machine that has projects or chats
(`sections/sidebarComputers.ts`). It works while all projects are listed by
project (`isSplitByComputer`); the list by time, one project at a time and a
focused section stay as they are.
With other machines hidden, their headings and projects stay out of the list,
and showing them again restores the selected layout.

A machine's list holds every project it has, with the icon and color set there.
A repository both computers have is then listed under each, so no hub root
takes it (`useMergedHubRoots`). The sections are the machine's own: it reports
them to the hub with its projects, and a section with nothing to show is left
out. An older machine reports none and gets the default ones. Their ids carry
the machine's id (`<node>/<section>`), so folding one leaves this computer's
section of the same name alone; they cannot be dragged or edited here. Folders
are this computer's: the ones made on the machine do not show.

A machine's chats sit in a Chats section of its own list
(`list/useSidebarChatGroups.ts`), left out when it has none. This window's
Chats switch hides them on every computer, while a pinned chat stays in its
own computer's Pinned. Without the split all chats share
one Chats list.

Rows below a machine's heading carry `underMachine`, which drops the server
icon and the machine's name the heading already says (`works/underMachine.ts`).
A folded heading shows what runs below it, as a folded section does.

### Why a machine's own project is a project header and not only a row in Settings

Work on a machine whose repository this computer does not have had no place in
the sidebar, only in Settings → Machines, while a checkout that matches a
project shows under it. Before 2026-12-06 such projects sat in a folded section per machine
below the list; they were removed with the "On <machine>" groups and not given
another place. One list per project stays (2026-12-07): a project appears once,
under its own header, and the header joins the registered project as soon as
this computer adds the repository (maintainer decision, 2026-12-10).

### Why machine sessions join the project's root group and not an "On <machine>" group

A separate checkout group per machine split one project's recent work across
blocks with their own limits, so the newest session could sit below older ones
and a busy machine pushed local sessions down. In the root group every session
ranks by time and Show more caps them together; the server icon on each row
keeps the machine visible.

### Why a session whose folder is gone is shown in Archived

A worktree or folder removed behind the app's back (`git worktree remove`, an
agent or a script cleaning up) leaves its sessions in a folder that no longer
exists. On this computer the registered-folder filter used to drop them: they
were in no project, not in search and not in Archive, while the same session on
a machine was listed with nothing said and its panels failed with Retry. Now
both sides ask the folder's own computer (`lib/locations/folderPresence.ts`),
and a root session whose folder is gone is shown in Archived: the project's
archived bucket (shown inline in VS Code), the Archive page, search's Archived
block and the phone, all
from one set (`list/goneFolderArchive.ts`). The placement is derived, never
written: the session is not archived, no Unarchive is offered for it (Archive
and Delete are), and when the folder is back the next check puts it under its
project again. A check that failed or a machine that did not answer moves
nothing.

The project list would otherwise fill with leftovers after every cleanup
(maintainer decision, 2026-12-09). What the person placed stays where they put
it, with a warning mark naming the machine: a pinned session, one filed in a
folder, one tracked in In work. A running session is not moved while it runs.
An open tab stays open. Opened from Archived the session reads as before: the
header says the folder no longer exists, Git, files, changes, terminal,
walkthrough, the pull request panel and preview show one calm state
(`FolderGonePane`), and the composer is read-only with Move session (this
computer) or Move to the main checkout (a machine, the session's own project).

Its project comes from its OpenCode project: through the configured project
whose canonical folder is that project's, for a machine session too when no
live session of the project is left on the machine. The OpenCode project list
is always this server's own (`opencodeClient.listProjects` asks without a
folder); it used to follow the open folder, so with a machine session open it
held the machine's projects under the machine's paths.

Which folders to ask about, and which sessions sit in a known folder, is
answered once per folder in each pass, never once per session
(`useGoneFolderProbe`, `knownActiveSessionDirectory` in
`list/sessionCollection.ts`). Thousands of sessions share a few dozen folders,
and matching every session's folder against every project and worktree took 18%
of the main thread on a 1,800-session account, on every session list update.
The candidate lists keep their identity while their folders are the same
(`useSameFolderList`), so what reads them does not rerun. The presence check
still runs again on each session list update (`useCheckedFolders`' second
argument), within its 60 s recheck window, so a folder that comes back is seen
without refocusing the window.

### Why only a reported machine worktree is a worktree row

The hub learns a machine's worktrees from its project report, read on a probe:
every minute on a direct route, and on the relay only at start. Rows built from
anything else lied in both directions: a worktree made after the last read lost
rename, pin, archive and delete, and a path the hub only remembered (the
composer's choice survives in the machine-projects cache) kept every worktree
action after the machine had removed it, so Archive failed with "Not a worktree
of this repository". The hub now reads the report again when the machine
announces a worktree change (`web/server/lib/nodes/DOCUMENTATION.md`,
*Probing*), so the report is the authority within about a second, and a folder
it does not list is treated as a folder.

### Why Settings opens the project in the project tree

The action locates a checkout rather than choosing a session. Its sessions live
in the project's root group, so it shows the project tree, unfolds the project
and its section, and scrolls the shared sidebar list to the project header
without selecting a session or opening a draft.

### Why archived children get a list of their own and walks push one child at a time

The children of a session come from two sources: the active tree, built once
per structure and kept while the structure key holds, and the archived list,
which changes on every archive, restore or update of an archived record.
`withArchivedChildren` (`list/sessionCollection.ts`) copies a parent's active
list before it adds that parent's archived children, so the active tree stays
as built and each archived child is listed once however often the archived
list changes. Rejected: appending to the active lists in place, which listed
every archived child again on each change; with 500 archived children under
one parent, 123 changes made a list of 123,001 entries. The walks over
`childrenMap` (`buildSessionRootIndex`, `collectWorkSessions`) push one child
per call, because `stack.push(...children)` passes every child as an argument
and the engine throws `RangeError: Maximum call stack size exceeded` past
about 120,000 of them in Chromium.
