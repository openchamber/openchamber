# Sidebar sections

The sidebar is an ordered list of sections. Five are built in (Pages, Chats,
Pinned, In work, Projects); the user adds their own, each a filter over the works the
sidebar lists or a group of whole projects. This folder owns which works each
section lists, the manager and editor that arrange and define them, and Pin to
with its named pin lists. How the rows are drawn stays with the row model
(`sessionSidebarRowModel.ts`, `SessionSidebarBlock`).

- `lib/sidebarSections.ts` (shared with the settings registry and the server
  sanitizer's copy): the stored shapes, `normalizeSidebarSections` (drops broken
  entries, restores missing built-in sections at their default place), the
  filter (`matchesSidebarSectionFilter`) and the editor's templates.
- `sectionMembership.ts`: `resolveVisibleSidebarSections` (what this surface
  draws, the section being edited included) and
  `resolveSidebarSectionMembership` (which works each section lists).
- `sidebarComputers.ts`: the same two steps once per computer, and the headings
  between them, for Separate by machine (`../DOCUMENTATION.md`, *Machines*).
- `workFacts.ts`, `useSidebarLiveFacts.ts`: what a filter is matched against.
- `sectionActions.ts`: the editor's device-only state (`useSidebarSectionsUiStore`)
  and every write of sections, visibility and pin lists.
- `SidebarSectionsManager.tsx`: the manager and the editor, a popover beside the
  sidebar opened from the header's Customize sections button. It loads on its
  first open. Its rows
  drag anywhere but their controls, as the sidebar's do (`../rowDrag.ts`); in
  the sidebar a section drags by its caption
  (`projects/SortableSidebarSection.tsx`), and both write the same order.
  It also holds the sidebar's batch size (`sidebarSessionBatchSize`), one
  number for every limited list: the manager is where sections are arranged,
  and a number field reads badly in a menu or far away in Settings. A limit
  per section was rejected as more controls for a need one number covers.
- `PinToMenu.tsx`, `NewPinListDialog.tsx`, `apps/mobileSidebar/MobilePinToSheet.tsx`:
  Pin to on the row menus, the swipe on the phone, and naming a new list.

## Invariants

- The manager ignores outside-close events on its own toggle, preventing the
  following click from reopening it. Escape inside a child menu closes that menu
  before it can discard the section editor.
- Batch-size digits commit on blur or Enter, so typing a multi-digit value cannot
  clamp its first digit and corrupt the value being entered.
- Switching between work filters and project grouping retains the unsaved editor
  choices. Saving a project group keeps only its projects, and an empty work
  filter cannot save a section that would list nothing. A group of projects
  always claims its projects, so its stored `claims: true` is not an editor
  choice. Its draft opens with "Also show under projects" on, and changing it
  to matching sessions keeps its works in their projects until the user turns
  the switch off (#9351).
- Phrase entry handles Enter and Escape before the surrounding form and panel;
  IME composition retains both keys for text entry.
- Facts derived from session metadata cache by record identity because records
  replace on updates and a sidebar can contain thousands of them. Subagent work
  state does not count as the user's work state.
- With worktree grouping off, each root in a local worktree matches filters independently.
  Its subagents contribute live activity only to their own root. A root inherits
  the worktree's folder and pin list unless it has its own, and still counts as
  a worktree for the Worktree condition and its exclusion (`inWorktree`).
  Grouped, one set of facts covers the whole worktree.
- Custom time-grouped sections support `filter.exclude`, with the same values
  as the positive filter. Every positive category must match one of its values.
  Any matching excluded value rejects the work, including a value also included.
  An exclusion-only section is valid. Empty exclusions have no effect.
- Clicking a selected chip's label toggles its exclusion. Excluded chips show
  "Not" and expose the pressed state. The separate cross removes either kind.
  The editor normally selects one activity, included or excluded. Imported
  positive and negative activity bounds are both shown; removing either bound
  preserves the other. Whole-project grouping still keeps only positive project
  IDs. Built-in filters do not change.
- Exclusions use the same live, plan, and hourly activity dependencies as
  included conditions. Running and Needs an answer can both match one work.
  Excluding Running therefore excludes that work even while it needs an answer.
  A separate Needs an answer section can still show it.
- "Not Plan" requires a successful plan snapshot for the work's project.
  Loading, a failed first read, and an unresolved project do not prove absence.
  A failed refresh keeps the last successful snapshot. A project marked loaded
  by a note or todo write has not read its plans: Not Plan matches there only
  once `plansLoaded` is set, and a shown plan section reads them. Plan knowledge uses
  sidebar project IDs, while the context store uses path-derived storage IDs.
  The project-context reader is local to the current server. A virtual machine
  project path cannot prove the machine has no plans. A machine project uses
  the complete plan snapshot from its owning machine; an offline machine,
  failed read, or partial shared-plan listing does not match Not Plan.
- The UI and server validate excluded values at their existing settings
  boundaries. Existing positive-only settings need no migration. Older builds
  do not understand exclusions and can drop them when saving sections.

- A section of the user's own lists every work that matches its filter, so one
  work can show in several. In work lists what no shown section of the user's
  own lists, so it holds what is not sorted yet; the work stays in work
  everywhere else. A section filtered by state (`states`, included or excluded)
  takes nothing from In work, nor does a group of projects. Hidden sections take nothing, and the
  order does not matter. The section's one choice is about projects: with "Also show
  under projects" off (`claims`), its works leave their projects; on, they stay
  there too and leave them only during a search. Pinned and In work have the
  same choice (`keepPinnedInPlace`, on by default; `keepWorkInPlace`, off by
  default). With "Also in work" on Pinned they can share a work; In work never takes
  a pinned one out of its project, so their order decides nothing. Projects lists what no section took out and no group of
  projects took, wherever it stands in the order.
- A group of projects (`grouping: 'project'`) takes whole projects, and only
  projects: its filter keeps `projectIds` alone, and it always takes them, so
  a project is drawn in one place (two project headers of one project would
  share row keys and sticky headers): from Projects, the list by time and any
  later group. It draws them under its own caption with the project headers the
  Projects caption has. The works of its projects still show in the user's
  other sections.
- A search lists each match once, in the first section that shows it: while a
  query is applied a work leaves its project, the later sections and the list
  by time.
- A section of the user's own lists its works by time with no work lifted for
  its pin: it reads the lifecycle order built without pins
  (`getTimeOrderedSessions`), since the sidebar's own order puts pinned
  sessions first by creation date. Pinned and the list by time keep that order.
  It shows the sidebar's batch of works before Show more (row model,
  `sessionBatchSize`), so a broad section such as Recent ("Last 7 days") pages
  instead of listing everything.
- At most `SIDEBAR_SECTIONS_MAX` sections of the user's own and
  `SIDEBAR_PIN_LISTS_MAX` pin lists. The editor and Pin to stop offering a new
  one at the limit; the normalizer would otherwise drop one the user has.
- Activity filters ("Today", "Last 7 days", "Idle 3+ days") compare against a
  clock that moves by the local hour while such a section is shown
  (`useSidebarClocks`), so "Today" turns over at local midnight in any
  time zone. The same clock runs while the list is grouped by time, which
  reads only its local day; the filters see a fixed time while none is shown.
- The Folder condition asks for folders of a project's root by id, across
  projects. A session is in a folder when it is filed there, a worktree or a
  space likewise. The choice omits folders in Chats and inside worktrees.
  The list comes from `foldersMap`, so it needs no read
  of its own. Deleting a folder takes it out of every section as deleting a pin
  list does (`removeFolderFromSections`), and a section left asking for no
  folder goes with it.
- "Lead" and "Scheduled run" are types of their own beside what the work is (a
  session or a worktree): a work whose top-level session is marked as a lead
  (`openchamber.lead`, cleared on a fork) or started by a scheduled task
  (`openchamber.kind = 'scheduled'`, cleared on a fork). With the text
  condition "Scheduled run" lists the runs of one task, whose sessions carry the
  task's name.
- The text condition ("Title or branch") holds phrases, any one of which
  matches, each a chip like another condition's values (an older build stored
  one phrase as a string, read as a list of one). A phrase matches as the
  sidebar search does (`SIDEBAR_SEARCH`): every word at the start of a word in
  the title of one of the work's top-level sessions, the worktree's name or
  its branch, so
  "fix" finds "fix/relay" and not "prefix" (maintainer, 2026-11-01: a standing
  section filling with mid-word matches is noise; the pickers keep matching
  anywhere). Save as section in the search makes a
  section from the query this way, then closes the search so the sidebar shows
  the section being made. Sections cached on the device by another build are
  read through the same rules as the stored setting (the persisted store's
  `merge`), so a field added later is never missing.
- Section definitions and pin lists are profile settings shared by every
  surface (`sidebarSections`, `sidebarPinLists`). Which sections a surface shows
  is its own: the user's sections through `sidebarHiddenSections` (per surface),
  the built-in ones through the show toggles they always had
  (`sidebarShowChatsSection`, `sidebarShowPinnedSection`, `sidebarShowWorkSection`),
  which older clients still read. Projects is always shown.
- Starting a chat while Chats is hidden shows the section, since the chat would
  otherwise be listed nowhere, and from then on the section follows the chats
  (`chatsSectionFollowsChats`, the runtime key it was set on, stored on the
  device): `sync/chats-section-visibility.ts` hides it when the last top-level
  chat leaves the loaded list (deleted, archived, moved into a project, here or
  on another device) and shows it when one comes back: an undone archive, or
  any new chat, since a chat must never be listed nowhere. Subsessions do not count, since a deleted chat's subsessions stay in
  the list until the server's events remove them. Any other change to the
  section's visibility, by hand on this device or arriving from another one
  through settings, ends the following, so a choice the user made is never
  undone; another server never follows a choice made on this one. Following
  resumes when the app comes back to its server: the first settings read after
  a server switch rewrites the section with that server's saved value, which
  is no one's toggle, so changes until that read lands do not end following.
- It reacts to a chat leaving or joining the list, never to a list without
  chats: a list still loading, a new chat that has not arrived yet, or a chats
  folder the client does not know yet would all read as no chats. It subscribes
  only while following, so a sidebar that was never hidden pays nothing.
- Each page of Pages has its own switch and drag order in the manager's page
  list, opened from the Pages row's edit button as a custom section opens its
  editor. The order (`sidebarPageOrder`) and the hidden pages
  (`sidebarHiddenPages`) are one choice for every surface. Both are lists of
  page ids (`overview`, `archive`, `guest:<extension id>`), belong to the
  instance as the sections do, and keep ids this client does not have: a page
  another surface lists keeps its place and its hidden state. A page the stored order does not name,
  a new built-in page or a newly installed extension, shows after the page it
  follows by default (`pages/sidebarPageOrder.ts`), so it appears and never
  goes missing. With every page hidden, Pages draws nothing.
- Sections, pin lists and hidden sections belong to the instance they came
  from (`sectionsOwner` in the display store, stamped by every write). The local
  copy is a startup cache: switching to another instance, or starting on one,
  drops it back to the built-in sections until that instance's settings
  arrive, so one server's sections never show on another. A transient
  disconnected state keeps them.
- VS Code draws no section of the user's own; its list stays as it was.
- Live state (running, a waiting request, unread, failed) is subscribed only
  while a shown section filters on it, and only while the sidebar is visible.
  Unread and failed come from the session record (`time.idle` / `time.viewed`,
  `outcome`), so they survive a restart; running and waiting requests from the
  live indexes.
- Running and unread follow the session's row (`useSessionTurnActivity`). A
  session idling on a subagent, a background command, a workflow run or its
  pull request is running, and turns unread only when that work ends, though
  its record already carries `time.idle`.
- Waiting on you matches a work with a top-level session whose last reply seems
  to wait for the user (`isWaitingOnYou`) and that is not running. A subagent's
  sign does not count. It is a classification model's guess, stored by the
  server (`packages/web/server/lib/session-work/DOCUMENTATION.md`), so without
  a classification provider the state matches nothing.
- The Plan link comes from project knowledge, which lives outside the session.
  It is read only for the projects a shown section asks plans of (every project
  when it names none), once each through the background gate, and again when
  the server sends `project-context-changed` for one of them; nothing polls.
  Machine reads use the paired route and that machine's own project ID.
  Changes carry their machine ID so an identical local path does not refresh
  a different project's plans.
- A pin's list lives where the pin does: `openchamber.pinned.list` in session
  metadata, `<at> <list>` in the branch's `openchamberPinned` for a worktree.
  Pinned lists the pins with no list. Deleting a list takes it out of every
  section's filter and deletes a section left asking for no pin list, whose
  other chips would otherwise list far more than it did; a pin filed in it stays
  pinned and shows in its project with the pin mark.

## Decisions

### Why a section takes its works out of In work by rule and not by a switch

A work in a user's section stood in In work too, so sections did not cut the
noise and what was not sorted yet could not be seen (#6220; maintainer,
2026-11-25). A switch per section would look like "Also in work" on Pinned and
mean something else; first match by order was tried and removed on 2026-10-31,
because dragging a section then changed what others listed. State sections are
excluded because their rows come and go with every turn.

### Why exclusion chips keep separate removal controls

The label toggles inclusion and exclusion, while the cross removes the value.
This preserves explicit removal and gives keyboard users a named exclusion toggle.
Exclusions reuse the existing filter categories, without adding nested rules or
changing section order, claims, or the work facts.

### Why sections are filters over works and not a second list of sessions

Pinned and In work were already filters with a fixed place: pinned works, works
in work. Making every section a filter over the same works keeps one row model,
one ordering and one set of rows; the user's sections and the built-in ones
differ only in their filter. A list of sessions per section would have needed
its own lineage, ordering and Track / Done rules.

### Why sections may repeat a work and the switch is about projects only

The first version handed works out from the top down: a section that took its
works hid them from its projects and from every section below it. That one
switch did two things, and the second depended on the order the user drags,
so "the sections below" read as noise (maintainer, 2026-10-31). Now a section
shows every work that matches, and its switch only says whether the work also
stays in its project.

Pinned Chats also appear in sections whose Pins condition matches their list.
Other custom filters keep their project scope. A pinned Chat follows the same switch as a pinned project work: it leaves Chats only when its section takes works out of their projects (maintainer, 2026-11-26).
The macOS Dock and the Windows Jump List count an unread Chat by the same rule while Chats is hidden: listed in Pinned or in a shown section whose Pins condition matches (`isChatListedInPinSections`).
Pin sections read a Chat's list from its saved metadata. The optimistic pin mark does not name the list, so using it for placement would show a new named pin under Pinned until the write returns.

### Why the user's sections leave works in their projects by default

A section that filters on live state would take a work out of its project at
the start of every turn and give it back at its end, so the list would jump
under the pointer. New sections keep "Also show under projects" on.

### Why the attention link focuses the list on a section and does not add one

`openchamber://sessions?filter=attention` (the *Waiting on me* quick action and the iOS widget's attention link) opens the phone's session list on the sessions waiting on the user. `useSidebarSectionsUiStore` holds only which filter is on (`focus`, set by `focusSidebarSection`, cleared by `clearSidebarFocus`); the list builds the section from it on each render (`attentionFocusSection`, the *Waiting on me* template under the fixed id `focus-attention`, needs an answer or unread, `hideWhenEmpty` off), so its name follows the current language. `resolveVisibleSidebarSections` then returns that one section, marked `focus`, so membership, facts and rows are the ones a saved section gets, with two differences:

- It lists Chats too. A saved section leaves Chats to the Chats section, but the focus replaces that section, and the widget's count includes Chats.
- Until the session list has loaded once, an empty result says "Loading sessions…" or that the read failed, never "Nothing here yet".

It is never saved, and neither is its heading's collapse (`useSessionProjectViewState` leaves the `focus-attention` key out of storage). The phone sheet shows it as a chip that clears it. An attention link that arrives while the list is already open (the tablet sidebar included) closes its search and its project reorder, so the focused list shows at once; a search typed afterwards drops the focus and its chip, since search runs over every session (`useMobileSessionsSearch`). Closing the sheet or the tablet sidebar clears the focus, and so does switching to another server; a transport change on the same server keeps it.

### Why the built-in sections keep their show toggles

Older clients read `sidebarShowPinnedSection` and its siblings. Keeping them as
the built-in sections' visibility means nothing has to be migrated and an older
build still shows what the user chose; only the order and the user's sections
are new.

Pages came after the sections did, so it has no show toggle of its own: it
follows the surface's hidden list (`sidebarHiddenSections`), as the user's
sections do. It is not renamable, deletable or filtered. An older client does
not list `pages` when it saves the order, so the server keeps the stored entry
of every built-in section a save omits, after the stored neighbour it followed
(`keepOmittedBuiltinSections` in `settings-helpers.js`): the user's placement
survives, and its hidden state does too, since the hidden list keeps ids the
client does not know. Only a profile that never had a built-in gets it at its
default place, from the UI normalizer. The server's cap on stored entries counts every
built-in section, so adding one never cuts the user's last section.

### Why pages are kept in fields of their own and not in the section lists

Pages are rows of one section, not sections, so their hidden ids and order go
to `sidebarHiddenPages` and `sidebarPageOrder` instead of `sidebarHiddenSections`
and `sidebarSections`. An older client never writes the new fields, so it
cannot drop what a newer one stored, and extension page ids (up to 70
characters) do not have to fit the 64-character section id. Storing the order
as a full list instead of moves keeps it readable, and a page missing from it
is placed by the default order instead of hidden, which is what lets a new
extension show up without a migration.

### Why the hidden pages are shared by every surface

The user's sections are hidden per surface, but Pages shows only in the
desktop layout (web and desktop), so a per-surface list would separate little.
A per-surface value is stored under its surface alone, and a build that does
not know the field drops it when it saves anything; a shared value reaches
such a build as a plain field and is written back. A shared list therefore
survives an older desktop app or VS Code extension saving its settings.

### Why the pages are arranged in a view of their own

The first version listed them under the Pages row, expanded in place. The row
then dragged as one tall block: its center decided where it dropped, so it
landed a section further than the pointer, and a block taller than the panel
could not move at all. The page list replaces the section list the way the
section editor does, and the Pages row stays one line.

### Why the editor shows only the conditions the section asks for

Every category's chips on screen at once read as a wall of identical buttons
(maintainer, 2026-10-31). The editor lists the conditions the section has, one
row each, and offers the rest behind "Add condition"; a row's menu picks its
values, its cross removes it.

### Why the text condition reads top-level titles and not subagent ones

The search also lists a work for a matching subsession, as context around the
match. A section is a standing list, and subagent titles ("apply
relay-transport", "Explore the codebase") would file whole works under a topic
one helper touched, so the condition reads the titles the rows show, the
worktree's name and its branch. A section saved from a search can therefore
list fewer works than the search showed.

### Why the manager panel is opaque and not glass

The editor opens menus over the panel. A glass panel under a glass menu left
the menu looking transparent, as the menu could not blur through it. The panel
takes the opaque floating surface with the same light and shadow; the menus
over it keep their glass.

### Why Pin to replaces the Pin item

The row menu has no room for another item. Pin becomes a submenu (Pinned, the
user's lists, a new list, Unpin), so manual collections need no mechanism of
their own: a list is a pin with a name, and a section shows it.
