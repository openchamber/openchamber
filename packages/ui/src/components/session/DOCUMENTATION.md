# Session controls

## Ownership

This module owns session dialogs, project and worktree entry points, scheduled-task
editing, and shared session controls. The sidebar owns work projection and row
interactions in `sidebar/DOCUMENTATION.md`. Project knowledge and project discovery
own their contracts in `project-context/DOCUMENTATION.md` and
`project-import/DOCUMENTATION.md`. Space UI contracts live in
`spaces/DOCUMENTATION.md`; host enforcement stays in `lib/spaces` and the server.

## Invariants

- Directory browsing resolves relative names against the browsed folder because
  the server's working directory can be somewhere else. An absolute path pasted
  after the untouched `~/` prefix remains absolute.
- Project identity uses the resolved filesystem path. Symlinks to an added project
  cannot add it again, but added folders remain browsable for subfolders. A linked
  ancestor alone does not make every descendant a symlink.
- Folder listings publish resolved identities with their rows, so a symlink never
  briefly appears addable. Previous rows remain until the next listing arrives
  to avoid a loading flash, and actions check which folder those rows belong to.
- Each browsed folder keeps its scroll offset per runtime (`browseListMemory`).
  The key and the check that the rows are the folder's own use one identity
  with case kept, so `/work/Foo` and `/work/foo` stay separate lists on a
  case-sensitive filesystem. A read in flight, its loading message included,
  or a failed read neither takes the saved offset nor records its own.
  A name filter or the hidden-folders toggle makes its own list, so clearing
  the filter returns to the full folder's offset.
- Batch selections survive folder navigation and take precedence over creating
  the directory typed in the filter. Space toggles selection only while browsing;
  during path entry it remains a literal space.
- An existing clone destination is a parent directory; a nonexistent destination
  is the checkout itself. Cloning never overwrites an existing folder.
- Repository identity proposals describe existing configuration. Adding a project
  changes its author or account binding only after an explicit identity choice.
  System Git writes no author override. A local-only repository can still receive
  a signature, and a failed identity write does not undo adding the project.
- A managed remote grant covers fetch and push together. A transport is eligible
  only when both endpoints agree; endpoint host and SSH port come from the fetch
  address. An incompatible identity remains visible with its reason and is never
  proposed or used for a clone. A host change resets the proposal, while a user
  choice for the same host stays selected.
- VS Code adds workspace folders through its host and offers no clone or OpenCode
  import entry. Mobile sheets keep the shared overlay width and avoid autofocus
  that would cover the folder list with the keyboard.
- VS Code session-tabs mode passes the chosen workspace, folder and lead draft
  intent from the sidebar to the editor that will own the draft.
- Confirmations set the affected name through `EmphasizedObject`: the translation receives a mark in place of the name, so a name that repeats a word of the sentence is not emphasized in the wrong place. Archiving can be undone and keeps an ordinary primary action; only permanent deletion is red.
- Forks inside an isolated space stay there because a host worktree contains none
  of the space's changes. Goal and review loops require the OpenChamber server,
  so VS Code only displays their state.
- Dialog defaults reset on opening. Background configuration refreshes and goal
  toggles preserve user-edited instructions; closing retains fields through the
  exit animation.
- New-worktree source selection waits for fetched branches. Persisted branch
  seeds contain only local branches and can incorrectly select local `main` when
  the bound remote's default branch should win.
- The "Based on" picker lists each remote's detected default branch first while
  nothing is typed, the bound remote's first, and only when that branch is in the
  fetched list. A typed query ranks them with every other branch. The
  existing-branch picker lists no defaults: it checks out a branch, not a base.
- A stacked branch starts from its named parent, fetching the remote copy when
  needed. Failure to find it never substitutes the project root's current branch.
- Worktree folder names remain ASCII and keep their initial random name when a
  branch produces an empty slug. User-renamed folders stop following the branch.
- A worktree created for an issue or change request opens its draft before loading
  the item's context. The resulting chip targets that draft only. Change-request
  fetches use the chosen repository account and verify the selected revision;
  contributor setup commands require consent after checkout.
- Scheduled-task eligibility comes from the scheduler's membership rule. Failed
  eligibility reads remain errors because an empty picker would claim the project
  has no sessions. Request identity depends on session directories and IDs, so
  streaming record updates do not restart eligibility reads.
- The target picker's candidates take the global session cache as authority; a
  live directory copy only adds a session the cache holds neither as active nor
  as archived, through the stores' own gap-fill helper
  (`addUnlistedLiveSessions` in `stores/globalSessions.ts`). Until the cache's first
  full load is done (`hasLoaded`) and an eligibility read started after it has
  answered, the picker reads as loading, even when live sessions are already
  checked, so a partial list never looks complete. Candidates that no read has
  started for yet also read as loading; only an empty candidate set is an empty
  project. A later refresh keeps the shown list (`useScheduledTaskTargets`).
- The target picker lists root sessions while its search is empty and subagents
  only through a search, each named as its parent's subagent. Review sessions
  count as roots and `ownWork` workers never appear. A query equal to a whole
  session id finds that session; anything else, `ses_`-prefixed text included,
  searches titles. The saved target shows first on the empty list, even when it
  is a subagent, ineligible or not loaded; a saved target that became an
  `ownWork` worker stays on the field but is not offered as a row. Ctrl+N/P in
  the search box moves the highlight by physical key, so it works on any
  keyboard layout.
- The selected scheduled-task scope is mirrored synchronously for async work.
  Only the newest request for the scope on screen can replace the list or finish
  its spinner. Task actions retain the scope of the displayed list, and an editor
  retains the task owner captured when it opened. A scope reorder changes neither.
  A scope picked on the page stays selected while the project list changes, until
  the active project changes or that scope goes away.
  A new task's editor keeps the scope selected when it opened, even when another
  window removes that project and the list moves to another scope: the editor says
  the project was removed and holds Save, also for a task on the session defaults,
  so a draft never saves under a project the user did not pick. Its Project field
  stays while any other scope is left, even a lone Chats, so the draft can move.
- The editor lists and checks models and agents against the directory the task
  runs in (`useScheduledTaskCatalog`): the project root or the Chats root for a
  new session, the target session's own directory for an existing one, which is
  where the server checks the model. Until that directory is known the editor
  shows no pickers and borrows nothing from the root.
- When that directory changes, what the previous one's defaults filled in is
  replaced. A value the user picked, or a saved one, stays unless the new
  directory's loaded catalog does not offer it. A catalog that failed to load
  rules nothing out, cached lists included: the choice stays, Save is released,
  and the check runs when that catalog loads (`awaitsCatalog`). A task that has not moved is never checked, so opening it
  keeps a saved agent its project no longer lists.
- The editor fills in only what it may pin (`resolveDirectoryDefaultSelection`
  with `toPin`): a named model, because the save endpoint refuses Auto, and an
  agent the directory's loaded list has. An agent it cannot confirm stays unset.
  Each choice in the draft is `default` (filled in), `picked`, or `carried`:
  picked in another directory and not yet checked against this one. Save waits
  for the first check of a carried choice.
- The editor's pickers say Unavailable only after the last failure
  (`useCatalogLoadFailure`). The state stays in the editor and reaches the
  pickers as `loadFailed`; other users of the same pickers never show it.
- The Scheduled tasks page lists the projects that have tasks first, each with its
  number of tasks, paused ones included, and keeps the sidebar's order inside both
  groups. The numbers come from one request when the page opens, and every task
  list the page reads or writes replaces its project's number. While they are
  unavailable the list stays in one group without numbers, so a failed read never
  says a project has no tasks. The selected project is kept in view by
  `useRevealInScroller`: `scrollIntoView` also shifted the clipped page sideways in
  a narrow window.
- That page swaps its project column for the phone's sheet picker when the page
  itself is narrower than 42rem, the width the Archive page uses too. A container
  query decides, so opening the sidebar changes both in the same frame; a measured
  width would paint the old layout first. The column stays mounted while hidden
  and keeps its search.
- Moving a task writes its destination copy before deleting its source. A failed
  source deletion leaves 2 copies and reports them, preserving at least 1 task.
  After a mutation, refresh targets the scope currently on screen.
- A task's target session and base branch belong to its selected project and clear
  on a project change. Non-Git projects save in-directory runs; switching isolation
  off sends explicit choices so the stored task cannot retain isolation.
- A task's check command is saved trimmed and left out when empty, which removes
  it from the stored task. A skipped run is not a failure: its reason shows as a
  neutral note on the task, and a Run now the check skipped shows the reason as
  an info toast and opens no session, since none was created.
- Opening a scheduled run uses the session's own directory, including linked
  worktrees. A session missing from the global cache is fetched before routing,
  since a run can create it after that cache last loaded.
- Worktree removal reads current global and live sessions at each step, including
  subdirectories, and reads the current navigation state after slow teardown.
  Kept sessions move before removal; archived sessions are archived while the
  folder exists and restored if removal fails. Repeated quick-delete clicks share
  one pending operation, and a failed safety check opens the ordinary dialog.
- Todo sends start from the destination project's defaults, preserving an agent
  picked while defaults load. Sending waits for those defaults. A new worktree
  applies its own directory defaults to untouched choices; explicit model and
  effort choices survive, with dialog values as fallback when no model resolves.
- Side-panel tabs live under the main chat's directory and carry the opened
  session's own directory separately, so sessions from other projects resolve.
- Search drafts preserve typed spacing when the parent confirms the same trimmed
  query, so a debounce cannot erase the space before the next word.
- Activity counters subscribe in a leaf span so ticks do not rerender the row.
  A running turn with no authoritative start shows no guessed duration. Durations
  drop seconds after an hour to fit row metadata and localize complete unit text.
- AI rename checks eligibility only while its controls are open and requires the
  small model; unavailable configuration disables it with an explanation.
- The Lead appearance picker offers a pack selector only when an extension pack
  is available. Choosing a pack only changes which symbols are listed. The
  face changes on a symbol, a color or Shuffle, so looking through packs never
  loses the saved pick.
- A pack without `tint` shows its images in their own colors and hides the
  color controls. Picking and shuffling there keep the saved color.
- The color controls are also hidden while the saved icon is unavailable,
  because a save always writes the icon and the color together.

## Decisions

### Why a lead image leaves an empty slot while it loads

Drawing the built-in bot until the catalog and the image arrive would show
another face for a moment on every start. The bot appears only once the icon
is known to be missing or its image failed.

### Why the branch picker explicitly focuses its input

The picker requests autofocus because Chromium's focus scan can skip candidates
under its `display: contents` portal. Keyboard events reach cmdk before propagation
stops, so the enclosing menu's typeahead cannot consume branch navigation.

### Why the base picker lifts every remote's default

The comparison picker lifts only the bound remote's default because it rejects a
base on another remote. A new worktree can start from any remote branch, and work
in a fork often starts from upstream's default, so every remote's default is lifted.

### Why repository identity is one choice

An identity carries account, authentication transport and commit signature together.
One choice keeps the add and clone dialogs from assembling incompatible answers.

### Why repository hints stay in the footer

Discovering an existing repository changes the footer hint without moving folder
rows under the pointer. Phone identity controls retain a labelled line because
touch offers no tooltip to explain an icon alone.

### Why session menu hints ignore focus

Each hint waits for a resting pointer in its own tooltip group. Menus focus hovered
items, so focus-triggered hints would open immediately while scanning the menu.

### Why the target picker hides subagents until a search

A task may target a subagent session (#3340), so hiding subagents outright would
remove an accepted feature, and listing them all buried the root sessions under
hundreds of runs. The maintainer chose roots at rest with subagents one search
away. The list stops at 100 rows with a line asking for a sharper query, because
cmdk renders every row it navigates and a project can hold thousands of sessions.

### Why the switcher orders by recency

Pins ordered by creation can fill every switcher slot and hide recent conversations.
Opening shows the cached recency list and refreshes authoritative records; Mini Chat
reads only the newest page because it keeps no complete session list.

### Why waiting marks are bare glyphs from one component

`SessionPendingMarks` draws what waits on the user: a permission shield, a question mark, or both, in that order. Both are bare marks at the row-mark size, so a question reads as the peer of the permission it ranks below, as `SessionActivityIndicator` is the same kind of mark; both take the warning colour, as the permission card does. Each mark's label is its native title. Sidebar rows keep their clickable badges (`PendingRequestBadges` with `onOpen`), which colour each glyph the same way.

A switcher row counts the waiting requests of its own session and of every descendant without a row of its own: `collectSwitcherChildren` keeps every child in the node, workflow agents included, and `listedChildren` decides which of them get rows. Workflow agents never get one, and neither does a child whose folder is outside the registered projects and worktrees (`unlisted`), though its requests still count; subagents keep theirs whatever the sidebar's subagent setting says, as the switcher listed them before. A folded switcher row and the phone's recent list (parents only) stand for their whole subtree the way a collapsed sidebar row does, and a waiting request replaces the running mark, as on the sidebar and mobile rows.
