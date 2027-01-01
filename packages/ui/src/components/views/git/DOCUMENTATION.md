# Git view controls

## Ownership

This module owns the shared Git controls, branch comparison helpers, publish
chooser, operation recovery presentation and history graph. The surrounding
views compose these controls. Shared view lifecycles, repository selection,
comparison scopes and push-for-review presentation are documented in
[`../DOCUMENTATION.md`](../DOCUMENTATION.md). Git execution and durable network
operation contracts belong to the runtime APIs and source-control modules.

## Invariants

### Comparison references

- A comparison base must resolve to an existing ref and must never be the
  current branch itself. Automatic detection also skips the current branch's
  remote-tracking copy; an explicit choice may name that copy, which compares
  the local branch with what was pushed. A guessed `main` cannot make a
  comparison available by itself.
- Remote branch matching compares the whole branch name after the remote
  prefix. A suffix match would mistake `origin/feature/main` for `main`.
- The repository default read from `remote/HEAD` has authority over conventional
  branch-name guesses. It stays separate from the root worktree's current
  branch hint because those inputs answer different questions.
- The comparison base picker opens with an inferred chain group holding the
  resolved base candidates in priority order (explicit choice, pull request
  target, Git-detected parent layers, default branch), each labelled by where
  it came from, above the ordinary branch list. The chain is fetched on demand
  when the picker opens; ordinary status refreshes keep the short-circuiting
  `getBranchBase` result and pay no extra Git cost.
- Cross-repository pull request generation starts from the upstream default's
  SHA. A bare name can resolve to the local branch and produce an empty range
  such as `main..main`.

### Publication and branch switching

- A dirty branch switch requires an explicit commit-or-revert choice before
  checkout, so local work cannot silently follow the switch or be lost. Cancel
  leaves the working tree untouched; an empty commit message uses the commit
  panel's generation pipeline.
- Revert all, the dirty-branch choices, and the branch, merge, commit, History, Stash and retry, and stash create, apply, pop and drop actions on the desktop and the phone belong to the server visit in which they start. After a switch an action sends no later request and shows no result. Returning to the server does not restart the queue, dispatch an unsent push, start checkout, or publish the old dialog result. A change of transport within the same server keeps the visit. If the client is already back when a stopped write other than a checkout finishes, it refreshes that server's status to show the writes that landed. Losing a relay reply can leave a write running. Its runtime and repository keep a status refresh due until a read can wait for the accepted writes on that server.
- A dirty-switch push preserves the tracked destination branch even when its
  name differs from the local branch. An upstream outside the available
  remotes has no automatic fallback because another destination could expose
  work kept on a local path.
- A new branch's automatic publish destination comes from its bound identity
  or its sole eligible remote. Inherited fork access permits fetching and
  requires an explicit choice before publication to that fork.
- Only a destination confirmed in the mounted panel can supply reusable push
  authority. Tracking alone grants none, and a failed post-push read cannot
  undo a completed push or preserve authority for another one.
- Review hosts receive changes through push for review. A regular branch push
  could land the commits without review.
- Change-Id preflight examines the newest 50 commits. Only a missing Change-Id
  on the tip can be repaired by the panel's amend action; older missing trailers
  require a rebase and hold the push back.
- A Change-Id counts only in the final trailer block of the commit message; a mention in the body does not
  (https://gerrit-review.googlesource.com/Documentation/user-changeid.html). The link lives here because shared
  UI sources may not name a review host (`lib/source-control/providers/neutrality.test.ts`).
- The remembered merge-method preference excludes Submit because a review
  host offers no alternative method to choose.

### Change request state

- A created change request is associated with the open session only when that
  session works in the Git view's directory. The view can show another worktree.
- An automatically detected base can arrive after the form opens and updates
  it until the person chooses a base. A manual choice stays authoritative.
- The default branch remains the trunk when inferring a stack parent, even if
  it has an open release request.
- A failed refresh preserves the last authoritative result for its context.
  Status supplies the current request state and head; a list lookup adds missing
  labels and counts without replacing those fresher fields.
- The request's own detail supplies its stack when available. The branch
  status's stack is a fallback only until that detail answers.
- Explicit refresh invalidates the server's short-lived request answers and
  refreshes its followed item where supported. Refreshing branch status alone
  leaves the sidebar badge stale. Focus refresh reads staleness at event time
  because a request can change while the app is away.
- Provider identity and terminology remain available when no connected account
  can read the project, so an authentication failure still names the right host.

### Recovery and repository resolution

- An unreadable repository shows Git's diagnostic and retry. Initialization is
  unavailable because failure to read a repository does not establish its
  absence. Home and disk roots also exclude initialization because a repository
  there would cover every file. A readable nested repository the user picked
  shows its own content even when the project root is unreadable, as a worktree
  inside a bare clone does. An automatic selection keeps the root's diagnostic.
  `repositoriesKnown` is true for such a pick once discovery has answered:
  surfaces wait for it to open a file, and an unreadable root never answers.
- Once a repository becomes readable again, recovery re-reads its binding so a
  `safe.directory` refusal cannot leave a stale blocker behind.
- Failed durable-operation reads and writes retain the blocker. An immediate
  reconciliation failure still permits delayed reads to resolve an interrupted
  mutation.
- Nested resolution keeps loading while a discovered repository awaits
  selection or probing. An unsupported discovery runtime shows the plain
  not-a-repository state because retry cannot provide the missing capability.
- The repository list, and the repository picker of the surfaces that still
  have one, include a repository root even before its first commit, so
  working in a nested repository does not remove the route back.
- A sync, fetch or pull reports its result and refreshes the repository it
  started in whichever repository is active when it returns; only a runtime
  switch drops the report. Its conflict dialog opens only while that
  repository is still the active one.
- Conflict resolution uses prompts from the repository's project even for a
  temporary worktree. Failure to read those prompts leaves the dialog open
  without opening a session or filling its input.
- Cherry-pick conflict prompts name the machine's own filesystem paths.
  The prompt lookup and draft directory retain the machine's routing keys.

### Interaction and layout

- Revert actions require confirmation because they sit beside staging actions
  and an adjacent click must not discard work. Revert-all deduplicates paths
  shared by staged and unstaged groups.
- Prefetch starts at the first visible row, excluding overscan above the scroll
  offset, so offscreen files cannot consume the visible-path budget.
- Collapsed directory chains retain the deepest node's expansion key. A
  directory path's trailing slash remains meaningful to its displayed name.
- Check and failed-step expansion state belongs to the caller so closing the
  list does not erase it. Mounted previews keep a live clock because the Git
  panel can remain mounted for hours.
- Integration cannot be cancelled or closed while its operation runs; its
  dialog remains available to show progress. Net-deletion celebration waits
  for the push when a commit includes one.
- A diff tab takes the zone the Git panel sits in, so opening one unmounts the
  changes list. Its offset is kept per runtime and listed folder (the project
  root when repositories are listed, else the repository) in a module-level
  map and restored before the remounted list paints (`ChangesPanel`'s `memoryKey`).
  A list of 100 rows or more (1,000 on a phone, whose taller rows would correct
  the scroll mid-flick) is virtualized: the virtualizer reads its first
  offset while rendering, before the scroller mounts, and writes it to the
  scroller when it attaches, so its `initialOffset` is the saved offset.
- Bare icon actions in Git and diff rows share `ROW_ACTION_CLASS`: hover brightens
  only the icon. Callers add the size.

### Unified Git and Changes surface

- A refresh hint gives each hinted path, or every entry for a pathless hint, a
  new content revision (`useWorkingDiffFreshness`). Clearing the shared cache
  alone leaves an open entry on its own patch when status line counts match.
  Hints received while the panel is hidden apply when it shows again. The hook
  keeps revisions per listed repository: a hinted path belongs to the deepest
  listed repository that holds it and is counted under its path inside that
  repository, and a pathless hint counts for every repository the owner
  re-reads for it. It reads no status; `useProjectRepositories` does.
- Scope writes are idempotent: the panel switches to `turn` only while it is not
  already there, and the tab is rewritten only when its scope changes, so a
  pending changed-file chip cannot loop through tab updates.
- A changed-file chip settles once the turn snapshot does: a listed file is
  revealed and scrolled to, even while the search for repositories is out. A
  miss inside the project keeps the request pending until that search ends;
  when it finds no repository for the file, the file opens in the editor and
  the panel stays on the turn. The turn view renders in a folder that is no
  repository, since its diff comes from the session, and a repository becoming
  active leaves its open and selected files alone. Otherwise a fresh Git status in the file's
  repository decides whether to reveal a working change or open the file in
  the editor. A chip with a renamed file's previous path reveals its current
  row. Staged entries and collapsed untracked folders count as working
  changes. Failed reads keep the Changes path. A file outside the project
  opens in the editor at once, since no listed repository can hold it.
- A file the panel is told to open is held at the top of the list until the
  reader moves it. Entries above it still load their diffs and grow, and a diff
  instance mounting shifts the shared scroller as it replaces content, so the
  hold re-aligns on content resizes and on scroll changes it did not make.
  Reader wheel, touch, pointer, focus or scroll-key input, a newer request and
  the settle window end it; a row that has not rendered yet is scrolled once it
  registers (`useScrollToSection`), and a row that unregisters or leaves the
  document ends it. A find reveal cancels the hold and any request still waiting
  for its row (the wide layout registers none), expands the entry and scrolls to
  the match, so neither the match nor a later narrowing is pulled to a header.
- The wide layout fetches only the selected file, even when no row is
  expanded; the narrow expansion set waits until the panel narrows again.
- The wide layout's sidebar follows the Changes view setting: Tree view, the
  default, shows the tree, folders expanded until the user collapses one, and Flat list shows
  flat rows. The narrow layout shows its file accordions in both modes. The
  phone's Changes list is flat until the user picks a view
  (`stores/ui/changesViewMode.ts`), then follows the same pick.
  A newly selected file opens its collapsed group and folders, so the selected
  row is never hidden; the user can collapse them again afterwards.
  Every wide scope (working changes, commits, turn, branch, PR) shares one
  sidebar width, `gitSidebarWidth`, resized by dragging its edge and reset by
  double-clicking it; the diff column keeps at least 360px. A drag of that edge
  ends on any release of its pointer in the window or when the window loses
  focus, like the panel resize handle, so a release lost to another app does
  not leave the edge highlighted and following the mouse.
- New Git panels open on the last manually chosen scope (`lastGitPanelScope` in
  `useUIStore`, defaulting to `working`). Programmatic jumps (`pendingDiffScope`,
  `pendingTurnDiffFile`) and automatic scope coercion (for example, `branch`
  falling back to `working` when there is no other branch to compare) switch the
  active view without overwriting the saved default.
- The sidebar's change tree uses the file tree's rows (`ChangesTreeRows`): whole
  names, sideways scroll, the status letter before the file icon and the revert
  stage and review buttons in an end lane that takes no width and fades in on
  hover. A reviewed file shows its check at rest at the row's very end, where
  the review button sits on hover. It shows no line counts; the open diff's
  header has them. With the Changes view setting on Flat list the wide
  sidebar uses the flat change rows instead: full paths with line counts,
  no directory rows, and no sideways scroll. The review button closes the row
  there too, with the same review-and-advance action.
- A diff header's stage button is its last control, after the "Reviewed" mark.
  In the sidebar tree the review button is last, so the reviewed check needs no
  empty column after it to stay where the button appears. The expand chevron and the click area that opens a diff
  never hold it.
- Commits and pull requests drill down the same way (`GitDrillHeader`). Wide:
  the sidebar lists commits or pull requests, picking one turns the sidebar
  into that item's file tree under a header with an icon-only back button, and
  the right side shows the selected file. Narrow: the list, then the item's
  files as accordions under the same header (windowed from 40 files, as in
  `diffView/DOCUMENTATION.md`). Pull requests are listed in
  `PullRequestListPanel` instead of a dropdown; a pull request selected from
  elsewhere (a handoff or the branch's own) opens drilled in.
- The panel header's toolbar holds the scope, review and sync controls; the
  branch picker sits in the row below, next to the identity. When the toolbar
  still does not fit, the scope label truncates rather than overflowing onto
  the panel's own window buttons.
- Wide or narrow is chosen once, when a zone resize animation starts, from the
  zone's target size (`data-zone-size`) minus the inset measured at rest. Deciding
  from the measured width swapped the whole body mid-animation, where the
  remount showed as a stall; widths seen during the animation are ignored, and
  the settled width is measured again afterwards. A view mounted while its panel
  opens reads its width at once, because the card inside the moving panel already
  has its final width, and renders no body before that (`isMeasured`): the first
  open built the whole narrow list and swapped it for the wide one when the
  panel stopped. While the panel moves, the body comes with the paint after the
  header's (`lib/timing/betweenPaints.ts`), because both in one task held a frame
  for 50 ms. A transition has no such limit: a busy page could hold the body back
  until the panel stops. A panel hidden behind another
  surface has no width and keeps its layout, or each visit elsewhere swapped the
  body twice. The swap happens on the click,
  and through the animation the view's root is pinned to the target width on
  a compositor layer (`will-change: transform`), so the zone only clips and
  moves finished content: no layout or paint per frame. On a 120 Hz screen a
  frame has 8 ms, and re-laying the panel's content each frame cost 12 to
  14 ms of paint alone. Rendering the new layout mid-animation, as a
  transition, dropped frames wherever it landed.
- Work that would land during the animation waits for it to settle: rows past
  the first ones (`ProgressiveRows`, `useRowLimitAfterSettle`) and the wide
  layout's diff body.
- `GitView` is memoized and its parent passes it stable callbacks: an expand or
  collapse re-renders the zone, and before that every changed-file row and its
  tooltips rendered again on each click. The branch picker builds its menu only
  while open, since a repository's remote branches made every header render
  slow. A changed-file row mounts its hover actions on first hover or focus,
  and its stage button uses the list's delegated tooltip.
- A narrow-layout changed-file row (`WorkingChangeRow`) re-renders only when its
  own data changes. It takes values and one stable `actions` object that reads
  the body's latest handlers, and keeps its `FileEntry` object while a status
  refresh rebuilds an equal one. Each cached entry remembers the status record
  it came from: one path can briefly sit in a group twice (an optimistic stage
  of a recreated deletion), and each row shows its own record.
- Opening or closing the panel re-renders no collapsed changed-file row, in
  either list. A row's `visible` is the panel's visibility and its own
  expansion, the comparison's fetchers and the reviewed toggle keep their
  identity, and only a shown diff reads `ZoneClosingContext`. Before that, each
  click on the panel's button rendered every mounted row of a commit again,
  most of the click's work.
- A narrow row renders its full entry only while it is within 400px of the
  list's viewport, focused, held by the entry (an open comment, an editor
  opening, a context expansion, a hunk action), or has been expanded at least
  once; the first 24 rows start full. An expanded-once row keeps the state that
  lives in the entry (unchanged context, Render anyway, the loaded staged patch,
  Find's full-context registration) across collapse and scrolling, as it did
  before windowing. Other rows show a placeholder of the same height with the
  file path; a click, Enter or Space on it expands the file and focus lands on
  the real header once it mounts. The row's wrapper, not the entry, is the
  scroll section, so scroll-to and reveal hold a node that survives the swap.
  `useIntersectionRows` ignores observer entries while its scroller is not
  rendered, so a pane hidden behind another surface keeps each row as it was.
- `GitHeader` is memoized and `GitViewBody` hands it only stable props: handlers
  through `useGitHeaderActions` (stable identities that call the latest
  handler), the scope selector and diff options menu as memoized nodes from
  `useWorkingHeaderControls`, and a memoized `remotes` list. An optional action
  is still `undefined` exactly when the action is unavailable. A new inline
  handler or JSX prop on `GitHeader` brings back the header's re-render (about
  100 components) on every body render.
- Re-opening the panel for the same directory keeps the last worktree bootstrap
  status until the probe answers, and equal answers keep the same snapshot, so
  an open does not re-render the body twice for nothing.
- AI Review and Walkthrough stay in the header at any width: the toolbar fit
  drops their words first and moves them into the menu only when the row
  still does not fit, so a resize never makes them appear or vanish at once.
- Measured on the production build with 76 changed files (2026-11-23, 60 Hz
  capture): the click restyled 7,600 to 10,600 elements before (the zone's
  size was an inherited custom property) and 584 after, the same as a small
  surface; no main-thread task over 8 ms runs during the animation. The click
  itself costs 45 to 50 ms, the price of rendering the new layout up front.
- Commits pages through the current branch in List and Git's topological
  history across all refs in Graph. Both use the same selection and actions.
  The view mode is a local preference. The header collapses both labels with
  the review labels and keeps the two icons visible.
- Find in changes and Alt+Up/Down file stepping run on the standalone diff
  view's hooks (`useDiffViewFind`, `useDiffFindSurface`, `useChangedFileStepping`)
  in both bodies: working changes (`useWorkingDiffNavigation`) and the review
  scopes. Each body's root is its own `[data-find-surface]` and hosts the
  `DiffFindBar`. A step lands where a chat reveal does: working changes through
  `useWorkingFocus`'s `focus` (open the group, expand, select, scroll), review
  scopes through `revealTurnFile`. A find match takes the same path without the
  scroll to the header (`revealEntry`, `expandTurnFile`). Review scopes search and step
  only while files are on screen, so not over a commit or pull request list.
- The Unreviewed files only filter is local to the Git panel and follows scope
  switches. In working changes, a path in both groups is filtered per group.
  A chat reveal can clear the filter to open a reviewed target. Revert all is
  available with the full list because a revert of a partly staged file can
  affect both sides.
- Every scroller that holds `MultiFileDiffEntry` diffs (both layouts, both
  bodies) is a `data-diff-virtual-root` around a `data-diff-virtual-content`,
  as in the standalone diff view. Without it Pierre's shared virtualizer binds
  to `document`, which never scrolls here: a long diff rendered its first rows
  only, and find could not bring a match further down into view.
- A changed file entry in working changes is a repository directory, a
  section (`staged` or `unstaged`) and a path (`workingEntry.ts`). Its key is
  built and read only there, and is the one name for the entry in selection,
  expansion, section refs, stepping and find. The key is the section's id
  followed by the path, and the id carries the repository's length before its
  text, so a `:` or a line break in a path or a folder name cannot be read as
  a separator. Two repositories that both change `src/index.ts` are four
  different entries at most, never one.
- **Repositories of a project.** The desktop panel shows every repository
  `useProjectRepositories` lists, each as one row (icon, name, branch, ahead
  and behind, changed-file count, and a hover stage-all button when it has
  unstaged files) over its indented tree (`RepositoryRows.tsx`,
  `useGitPanelRepositories`). When a listed repository has only unstaged files,
  the redundant `Changes` header is omitted and files sit directly under the
  repository row; once a repository has staged files, quiet non-sticky
  indented `Staged` and `Changes` sub-headers appear. Nested repositories
  without changes are one collapsed row at the end, a repository whose read
  failed is a row with Retry, one still loading is not shown, and one line
  says when discovery stopped before it had looked everywhere. A View Options
  toggle (`gitShowAllRepositories`, on by default) lets projects with more than
  one repository switch the working-changes list between all repositories and
  the active repository only. A project with one listed repository gets no
  repository row and looks as it did before the list existed, unless discovery
  failed: then the root repository is listed with its row, and a quiet row
  under the list says the search for other repositories failed, with Retry
  (`retryDiscovery`). A failure is no empty answer, so it never looks like a
  project that has only its root. A discovered folder whose read says it is no
  repository does not count towards "more than one". Linked worktrees of the
  root repository are never discovered
  (`packages/web/server/lib/fs/DOCUMENTATION.md`).
- One repository is active: the header's branch, identity, sync and pull
  request, the commit box, Walkthrough and the Branch, Commit and PR scopes
  all work in it. Selecting or opening a file, staging or unstaging a file,
  a folder, a section or a hunk, and a click on a repository's row or on a
  clean repository make that repository active. A discard does not: a
  file, a folder or a hunk thrown away in another repository goes to that
  repository and leaves the commit box, the header, Walkthrough and the
  scopes where they were. `activatesRepository` (`lib/projectRepositories.ts`)
  is the one rule, and mobile Changes asks it too. Collapsing a repository
  and Retry do not make it active either, and neither does find: a match
  revealed in another repository selects and expands its file while the
  commit box and header stay where the person works. With no file selected the wide layout shows the active
  repository's first file.
- The commit box belongs to a repository (`useCommitBox`). The draft and the
  generated highlights live per directory in `gitViewSnapshots`, and the
  committing and generating states are kept per repository. A commit or a
  generation writes its result, its clearing and its error into the
  repository it was started in; commit and sync also takes its recovery
  scope at the press, so the push and the refresh after it go to that
  repository whichever one is open when the commit returns. The header's
  sync state is per repository for the same reason.
  Only the commit box reads the draft as it changes (`useCommitDraft` in `CommitSection`). The panels that call `useCommitBox` read it from the store when a commit, a generation or an insert runs, so a key in the message renders the commit box alone.
- A sync, publish or push prepared in one repository stays valid when another
  repository is opened (`useGitPublishChooser`): only a change of that
  repository's branch, a runtime change or the panel closing makes it stale.
  A remembered publish selection is reused only for the directory it was
  made for. The operation's repository is refreshed on every way out,
  including a refusal before anything was sent.
- With repositories listed, a result toast for a repository other than the
  active one names it (`describeResult`, "Pushed to origin (in api)"); a
  result in the active repository, and any result in a one-repository
  project, reads as before.
- Commit and sync is disabled while the active repository's recovery scope
  is blocked (an operation running or unresolved there); Commit stays
  available.
- A file the panel is asked to open (a chat tool row, a pending diff file, a
  comment's opener) is resolved against the project root to an absolute
  path, then to the deepest listed repository that holds it, and matched
  only among that repository's rows. A row for an unlisted folder that
  holds the file is the match when the file itself is no row. A listed
  repository that does not show the file yet becomes active and the request
  stays open until that repository's status is next read: a read that brings
  the file opens it, a read without it ends the request. Selecting a file,
  activating a repository, changing scope or hiding the panel ends it too, so
  a file that appears later never takes the selection or the active
  repository away.
- A working-tree comment on a file of a nested repository is labelled with
  the file's path from the project root (`web/src/index.ts`), so drafts on
  the same path in two repositories stay apart and the agent is given a
  path that names the file from the session folder. A root file keeps its
  repository-relative label.
- A folder that is no repository with exactly one repository listed looks
  as a project with one repository does: no repository row.
- A folder that is no repository can list repositories and have none active:
  the automatic pick has no candidate left once it skips repositories in a
  dot-folder (on purpose, #5357), ones dropped as stale, and ones whose last
  probe failed (`useAutoNestedRepoExclusions`, #8674). The panel then
  shows the repositories alone (`RepositoryPickList`): no header, no commit
  box, nothing bound to the folder. A click on a row makes that repository
  active and the panel is the usual one from there. This also lists a single
  such repository, which otherwise looks like a project of one.
  `awaitsAutoNestedRepo` tells this state from the moment before an automatic
  pick, which keeps the checking state, so a folder with one visible
  repository never flashes a list. Discovery pending, failed with Retry,
  unsupported, and an empty result with Initialize Git are unchanged.
- A conflict and a stash-and-retry offer keep the repository they were raised
  for with their files, operation and branch. The conflict dialog shows that
  repository's conflict, and its abort, the stash, the retried merge or rebase
  and the refresh afterwards go to it, whichever repository is active by then.
- Update branch identifies its stash by the unique retry message and the single new commit hash in the shared stash list (`retryStash.ts`). It applies that hash once after the retried merge or rebase succeeds or throws, then tries safe Drop. Refused cleanup shows that the changes were restored and why Drop failed. A failed Apply keeps the stash and refreshes the index; the toast shows the error without suggesting a second Apply because Git may have restored some files.
- Apply and Pop invalidate cached Git status on HTTP errors, transport errors, and unreadable success bodies. Git may have changed files before the error reached the client, so neither path retries the mutation.
- A conflict stops before restoration. An unreadable or ambiguous list after stashing or a merge/rebase conflict leaves the stash for manual restoration. An unreadable list before the push stops the retry. A failed stash push can still have saved changes, so the retry compares with the original list and warns when the stash may exist. With automatic restoration off, the retry only reads the list after a failed push.
- The Stashes dialog applies any stash by commit hash and enables Pop and Drop only when `hashActions.available` is true: one stash is listed and Git is 2.33.1 or later. Otherwise the dialog shows a translated reason above the list (several stashes, an old Git version with its version, or an unreadable version) and disables Pop and Drop while Apply stays available; a refused action refreshes the list and its availability.
- The header renders an interactive repository picker (`NestedRepoPicker`)
  across every Git panel scope (Changed, Branch, Commit, PR, Turn) whenever
  more than one repository is listed, and names the active repository as plain
  text when a single nested repository is active inside a non-repository root.
  A project that is one repository at its root shows neither. The commit box
  and Revert all name a repository only when several are listed in the working
  changes view.
- The question before a file is discarded names its repository when several
  are listed (`revertFileQuestion`); two repositories can hold the same path.
- With repositories listed, Revert all reverts the active repository only.
  Its button and its confirmation name that repository, the count is that
  repository's files, and the button is absent while the active repository
  has nothing to revert, however many files the others hold. A project with
  one repository keeps the unnamed button.
- Both layouts keep one scroller. The wide sidebar is still one
  `ChangesPanel`: repository rows enter its row list as extra rows before a
  repository's first section (`rowsBefore`) or after the last one
  (`rowsAfter`), and a collapsed repository's sections are hidden
  (`hiddenGroups`). `revertIn` names the repository Revert all acts in; a
  collapsed active repository still has its files counted.
- Reviewed marks are per repository and per section: `useWorkingReviewedFiles`
  keeps one reviewed scope for each (repository, Staged or Changes) pair of
  the groups it is given, so two repositories holding the same path are
  marked apart. The body asks it once for every repository, which is what the
  Unreviewed files only filter, the step to the next unreviewed file and the
  focused file's review shortcut need: each of them walks the whole list and
  moves on into the next repository. Mobile Changes uses the same hook
  (`apps/useMobileChangesReview.ts`). A narrow row is a `WorkingChangeRow`
  addressed by its section's id, which names the repository too.
- A repository's marks are shown, pruned and changed only once its status
  came from a full read (`useLinesOwed`, the store's `linesOwed`). A
  repository that is not active is read light first, a light status lists its
  files with no counts, and a mark's fingerprint holds the counts:
  reconciling then would delete every mark of that repository on its first
  read after a reload. The signal is the kind of read, never whether counts
  are present: the VS Code runtime's status carries no line counts at all,
  and waiting for counts there left every file unmarkable.
- A row of such a repository holds its diff until the full read lands
  (`awaitsLineCounts`). `MultiFileDiffEntry` keys a diff read on the file's
  line counts, so a diff opened on a light status was read again when the
  counts arrived.
- With the Unreviewed files only filter on, a repository's row counts the
  files its sections show. When the filter leaves no file and repositories
  are listed, the rows, the clean row and the Retry row stay, with the
  all-reviewed note under the rows; a project that is one repository shows
  the note alone. A file asked for from outside unfolds its repository even
  when the filter had emptied that repository's section.
- Moving, reverting and reverting-everything markers are kept per repository
  (`useWorkingChangeActions`), and a section carries its repository's markers
  to its rows. Stage, unstage, discard and the status reconcile after an index
  change take the repository they act on; each repository has its own
  reconcile, so a second repository's change does not cancel the first one's.
- A stage or unstage that finishes after a status read of its repository
  landed during it reads the status again at once instead of after the
  reconcile delay. A read begun after the optimistic move and answered before
  the index changed (the read that making a repository active starts) puts
  the old rows back, and the store cannot tell it from a fresh one.
- Working-changes find searches every entry on its own: a file in both Staged
  and Changes is two sources, each reading its own side's diff from its own
  repository, so a match reveals the entry that holds it. `useDiffViewFind`'s
  `findKeyOf` gives a file its find key and `directoryOf` the repository to
  read it from; viewers, word requests, full-context changes and reveals cross
  between that key and the entry's path with the section id. Stepping walks
  every entry, Staged first, in list order, and each step carries its
  repository.
- Find results are cached per source revision. A working source's revision
  holds the content revision the displayed patch also follows (index revision,
  refresh hints, per-file nonces), the file's status letters and line counts,
  and the number of times the panel has been shown, so an edit made while the
  panel was closed is read again on reopen. A comparison source's revision
  holds the comparison range and the file's branch revision, so a path one
  commit has not loaded yet never reuses another commit's patch, and a patch
  the stacked window evicts and reads again is not searched again.
- The navigation cursor follows the user: opening a file by hand in the narrow
  layout selects it, so Alt+Up/Down steps from there. Review scopes close find
  when their files leave the screen (back to the commit or pull request list).
- Saved local `diff` tabs become the `git` tab; a converted tab replaces a plain
  Git tab and the panel's and zones' active ids follow it.

## Decisions

### Why a fresh Git status decides a turn chip's fallback

The chip records a past edit. A commit outside the app can remove its working
diff while the cached Changes list still has a row for it. The click asks the
file's repository for the current list before choosing the editor.

### Why qualified remote bases and not bare local names

The range API uses refs literally, so a bare base resolves to the bound remote's
copy before a local branch. Explicit `refs/heads/` choices stay local, and refs
on other remotes are rejected because matching names can belong to different
projects. The shared base-selection precedence remains documented in the parent.

### Why an explicit choice of the branch's own remote copy and not hiding it

The picker lists every branch except the local branch itself, and comparing a
branch with what was pushed is a real comparison. Automatic detection still
skips the copy so a fresh tab never defaults to comparing a branch with itself,
while a person choosing it asks for the unpushed range.

### Why a create form after closure and not a read-only preview

A closed or merged request remains visible as branch history while the form
offers the next request. Closure releases the branch for new work.

### Why a recovery card and not another progress indicator

The initiating control already shows a running transfer. The card reserves its
space for saved operations, failures and unknown outcomes, retaining the
operation ID so the person can investigate outside the app. A running transfer
the view did not start, as after a reload, has no such control, so the card
shows it with Check again. Check again reads every transfer the view still
holds unresolved, since a view can hold several that other views started. In
the Git panel and the phone's Changes screen, Check again then reads the
repository status fresh, past the status cache: after a reload the client no
longer tracks the transfer, so its end clears nothing on its own. That refresh
is skipped when the server changed while the reads ran, so no request for the
old folder reaches the new server.

### Why one unified Git & Changes surface and not two rail icons

Git operations and inline diffs share the same working-tree loop: staging files or hunks, reviewing edits, and committing. Merging them into the retained `git` surface removes the tab-switch ping-pong, adapts automatically between narrow inline accordions and wide master-detail without a manual tree toggle, and keeps `DiffViewOptionsMenu` (`equalizer-2`) separate from repository operations in `···`.

### Why the diff layout comes from one shared hook

`useDiffLayout` (`../diffView/diffLayout.ts`) applies the Diff layout setting for
this panel and for `DiffView`. Each used to read the setting itself, and here
Dynamic fell through to inline. Dynamic shows new files inline and modified files
side by side in a window at least 1100 px wide. The options menu shows what a
modified file gets. Chat previews and the walkthrough keep Dynamic inline on
purpose; see their own documents.

### Why the graph shares the commit list

Each commit owns its section of the graph so wrapped refs and changes in row
height keep the links aligned. A track has its own identity because unrelated
branches can reuse a column. Hovering anywhere on a commit emphasizes its
track and labels, even on a single branch. A line passing through the row
takes precedence under the pointer. Graph search dims misses in place: sorting or
removing rows would change the ancestry shown by the lines.

### Why a collapsible desktop commit dock

In narrow docked panels, an always-expanded commit form consumes vertical space while reading inline diffs. Collapsing automatically to one line when nothing is staged and no draft is entered (and expanding automatically on first stage, with a manual collapse toggle) keeps diffs readable without hiding commit state.

### Why positioned virtual rows and not flow stacking

Changed-file rows use their virtual offsets because variable-height flow rows
can drift from the computed total height before measurement. The offset is
`top` and not a transform: each transform is its own paint property node, and
with about 45 rows Chromium spent 8 to 10 ms per frame of a panel animation
assigning layers, 3 ms with `top` (2026-12-25). Row heights are remembered per
kind, so a remounted list restores its offset over real heights, and a focused
row stays mounted with the rows before and after it, so Tab reaches the next
file after the list was scrolled away. Blur comes before the neighbor has
focus, so the rows stay until focus has landed. A hidden panel reports a zero
height, which the virtualizer ignores, or every row would unmount on close. A
row that is mounted again keeps its known height without a read: the resize
observer reports every row it starts to observe before that frame paints
(`useChangeRowVirtualizer`). When a key press removes the focused row, by
staging the file or marking it reviewed under the unreviewed filter, focus
moves to the same control of the next file, or of the previous one at the end
of the list (`useFocusAfterRemovedRow`). The narrow list does the same. Its
focused row has more buttons than its neighbors, so the review and stage buttons
are found by name (`data-row-control`). A row draws its review button only once
it has focus or the pointer, so focus goes to the header first and on to the
button before the paint. The next row can be far away after a scroll, so the
list mounts it for the focus (`onNextRow`). It keeps the control because the next
Space on a review button must not stage a file. A press with the pointer moves
no focus, so a later Space does not act on a file nobody chose. Tree actions
replace statistics on hover to keep
row geometry stable; touch layouts show both because hover is unavailable.

The file tree of Commit, Branch, Pull requests and Last turn (`FileTree` in
`../diffView/DiffFileNavigation.tsx`) shares this window. It used to mount every
file and folder row, and the browser walked all of them on every toggle of the
panel: an 860-file commit was 1,022 rows and 17,000 elements.

### Why a commit's file list is read once

A commit cannot change, so `useGitComparison` keeps its list when the panel
opens again. Other comparisons are read again, and keep the shown array when
the answer is identical, so the tree is not rebuilt for nothing. A manual
refresh always reads.

### Why retained input focus and not immediate form collapse

The phone's commit form stays mounted while focused even after its draft clears,
so typing cannot remove the field and keyboard. Commit input sizing runs in the
layout phase against a reset baseline to avoid mount flicker.

### Why visible identity failures and not hidden menu choices

Binding failures sit beside the identity they affect. Ineligible identities stay
listed with their reason so an instance or transport mismatch has an explanation.
Identity and comparison menus scroll within their available popup height because
a low trigger and a growing list cannot assume space below the form.

### Why narrow rows take values and stable actions and not inline handlers

The body renders about five times per panel open or close (visibility, store
notifications, the status refresh), and with inline handlers, a fresh
`FileEntry` and fresh action nodes per row, every one of 60 rows rendered each
time: about 300 `MultiFileDiffEntry` renders per toggle with no DOM change.
Measured on the production build with 60 changed files beside a 120-turn chat
(2026-11-28, three alternating runs a side), the rows' memo took JavaScript per
open from 62 to 72 ms down to 50 to 56 ms and the click's task from about 31 to
26 ms.

### Why the commit box reads its own draft and not the panel

`useCommitBox` subscribed the panel that called it, `GitViewBody` or the phone's `MobileChangesPane`, to the draft store, so each key in the commit message rendered the whole panel. In the wide layout every changed-file and folder row of the tree rendered with it, because the panel hands the commit box to the changes body as a slot and `ChangesPanel` and its rows get new props on every render. The panels show nothing of the draft, and their handlers read it from the store when they run, so `CommitSection` subscribes itself (`useCommitDraft`). Memoizing `ChangesPanel` and its rows would have spared the rows and still rendered the panel body on every key. Measured on 2026-12-21, before and after back to back: on the diagnostic build a key rendered 1,014 components with 100 changed files and 3,663 with 500 in the wide layout, and 70 in the narrow one; it now renders 2 in each. On the production build with 500 changed files in the wide layout, the median input task of a key went from 39.9 to 7.2 ms and the median time to the next frame from 90.1 to 57.4 ms (90 keys a side).

### Why windowed narrow rows and not content-visibility

After an open or close animation, the zone card's `inert` and pointer flip
restyles the whole retained panel, and the accessibility tree serializes it.
With 60 changed files that was about 4,800 elements, over half of them the
shadow trees of the rows' icon `<use>` elements. `content-visibility: auto` on
the rows did not lower the restyled count (measured 2026-11-28), and dropping
`inert` would lose the accessibility hiding the layout module relies on.
Rendering offscreen rows as placeholders took the card from 1,835 to about
1,040 elements. The placeholder keeps the row's exact height, so nothing moves
when it swaps; `StackedDiffWindow`'s placeholder has its own height, which is
why the working list does not reuse it.

### Why far narrow rows leave the list

Placeholders still cost two to five elements a file, and the browser rebuilt
the accessibility tree over all of them on every toggle of the panel: 41 to 65
ms for 864 files with every diff collapsed (2026-12-25). `WindowedRows`
replaces each far run of up to 25 collapsed rows with one empty block of the
same height, in the working list and in the comparison accordion. Expanded,
focused and pressed rows, and rows whose entry holds a comment, an open editor
or expanded context, always stay, each with its neighbors for Tab. A
placeholder that takes focus becomes a full row and hands the focus to its
header. It notes the focus in the capture phase: on a real Tab press React can
commit before the bubble phase, and the placeholder is gone by then. Every jump
to a file expands it first, so its row is there to scroll to. End, Home and the
scrollbar can land in an empty block, and the intersection observer reports it
only after that frame has painted, so the list showed nothing for 3 to 5
frames. `useIntersectionRows` therefore checks the blocks on every scroll event
and mounts the visible ones before the paint. Chromium also paints each step of
a smooth scroll a frame before its scroll event, so `reportScrollBeforePaint`
sends that event in the painted frame, here and in `useChangeRowVirtualizer`.
Only the visible blocks are mounted there, and the observer adds their
neighbors. The rows start as placeholders with the file path, and the observer
turns them into full rows. Rows stay flat keyed siblings: wrapping them in
blocks would remount a row, and lose its comment, when a file added above moved
it to another block. The standalone `DiffView` keeps its light row per file,
because its scroll memory reads every row's position.

### Why the stage button ends the row and not starts it

Staging asks nothing, and the row start is where people reach for the expand
chevron. With the stage button first and the chevron 8px after it, a click
meant to open a diff staged the file instead (#7869). The sidebar tree had the
same trap at the other end: its stage lane faded in over the status letter,
inside the row's open-diff area, as the Files tree's hover menu does. A lane
that reserved its own width after the row button fixed that but left every
status letter standing a column away from the pane's end. The letter now sits
before the file icon, so no status a reader aims at is under the end lane, and
the lane fades in over the end of the name like the Files tree's menu. The
tree's lane ends with the review button: the reviewed check shown at rest has
to be exactly where that button appears, and only the row's end gives that
without an empty column beside the check.

### Why find keys per entry and not per path in working changes

Find keys its sources, viewers and reveals by a string, which the standalone
diff view sets to the file path. Working changes key by entry instead: keyed
by path, a partly staged file had one source, and text only its staged half
holds could not be found or revealed, and the same path in two repositories
would be one source. The key is the entry key, which ends in the path, so
translating to and from the entry's path stays a prefix operation, nested
repository rows included: a file inside such a row is the row's key followed
by the file's own path.

### Why an entry key carries the repository's length and not an escaped folder

A key has to end in the raw path, because find extends a row's key with the
path of a file inside it. That rules out encoding the whole entry as JSON.
Writing the folder's length before it lets the reader take exactly that many
characters, whatever they are. Escaping the folder instead would need its own
rule for every character a path can hold, and `encodeURIComponent` throws on
an unpaired surrogate, which a Windows folder name can contain.

### Why one reviewed-files hook for every repository and not a subscription per repository

`useDiffReviewedFiles` holds one directory, and a hook cannot be called once per
repository of a list that grows and shrinks. A component per repository can
hold the hook, but then the reviewed state lives below the body, and the
filter, the step to the next unreviewed file and the selection all need it for
the whole list at once. `useReviewedFilesLanes` (`hooks/useReviewedFiles.ts`)
therefore reads and reconciles any number of scopes in one subscription, with
the same fingerprint match and the same pruning as the single-directory hook,
and `useWorkingReviewedFiles` builds its lanes from the groups.

### Why a discard does not make its repository active

Every other action on a file says where the person is working: a file opened
is being read, a file staged or unstaged is being prepared for a commit there.
Throwing a file away is not a sign of wanting to commit there, and it used to
move the commit box, the pull request and Walkthrough to that repository. So a
discard of a file, a folder or a hunk acts in its repository and changes
nothing else; the question before it and the toast after it still name that
repository when several are listed. Stage and unstage keep making their
repository active.

### Why repository rows are rows of one list and not a list per repository

`ChangesPanel` owns its scroller, its row virtualizer from 100 rows and its
saved scroll offset. A panel per repository would either nest scrollers inside
the sidebar or lose all three, so a repository's row is an extra row of the
same list instead, placed before that repository's first section. The body
decides which rows exist and where; the panel only renders them. Mobile Changes
uses the same panel with its own 44px rows (`apps/MobileRepositoryRows.tsx`),
so the phone keeps one scroller too. A section carries its repository's
`diffStats` for the same reason it carries `reverting`: a row's line counts
belong to its repository, and two repositories can change the same path.

### Why a step answered after a server switch never settles and does not throw

`inVisit` in `gitActionRuntime.ts` answers a step that returns after its server visit ended with a promise that never settles, so nothing after that `await` runs. A thrown error would run the action's `catch` and `finally`, and those show errors, refresh and send restores on the server the window switched to. What stays undone is state of the Git view and the phone's Changes pane, which the switch remounts below the runtime epoch key of `SyncProvider`, and the Git store resets for the new server. The saved conflict record, owned with its dialog state by `hooks/useGitConflict.ts`, outlives that remount, so merge, continue and abort update it inside the guarded step. Its key names the server, the session and the repository: two servers can share session IDs and paths, and a late answer from one would otherwise overwrite or clear the other's record. A dialog reopened from a record closes once a status read after it shows no merge, rebase or conflicted file, because a late abort lands after the dialog reopened. A Git surface that stays mounted across a switch would need its steps to settle instead.
