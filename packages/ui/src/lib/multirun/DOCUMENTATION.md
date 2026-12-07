# Multi-run membership, runs and fusion

A multi-run ("Run in parallel" in the UI) is one prompt, or several prompt
variants, sent to several models at once. Each lane is its own session, usually
in its own worktree. The UI treats the lanes as one run: one sidebar row, one
overview screen, one header tab.

## Authority

`identity.ts` owns the version-1 `session.metadata.openchamber.multirun` contract.
Each launch gets a UUID group identity; its prompt variants keep their `g1`,
`g2` names (`runGroup`, shown as A, B). Provider/model IDs and display labels
are data, not keys. Members carry a `run` or `fusion` role and their owning
`sessionID`. Optional fields: `title` (the run's display title) and
`autoFusion` (judge model plus the launching page id). Older markers lack them
and stay valid; a missing title falls back to the group slug.

OpenCode copies metadata when forking, sometimes without a `parentID`. A marker
belongs only to the matching session ID. A copied, pending, malformed or future
marker is ineligible and never falls back to a title. Metadata is not an access
grant; all reads, writes and deletions still go through the authenticated SDK
and OpenChamber server routes.

`createSession.ts` creates a pending marker with `sessionID: null`, then binds
the server-assigned ID with a second write. Callers register and dispatch only
after the returned metadata confirms binding. OpenCode 2.x accepts `metadata`
only at creation, so the binding write goes to OpenChamber's own metadata route
(`/api/openchamber/sessions/:id/metadata`, see `sync/session-archive-batch.ts`).
That route applies an RFC 7386 merge patch, so only the marker travels and
whatever another feature stored under `openchamber` in the meantime survives.
Renaming a run patches `multirun.title` alone on every member; a member whose
write fails keeps the old title and is reported.

The run's model and agent are set on the session at creation (`selection`),
because v2 pins a session to a model instead of taking one per prompt.

A run launched from a draft in an isolated space (`spaceDirectory`) creates every
session in that space's folder and binds it through the space's own route, since a
session in the project would run on the host. It gets no worktrees: the host refuses
worktree routes for a space. Added lanes and fusions follow their first session.
A launch from a space being made or stopped is refused.

A failed binding attempts to delete only that newly created session. Worktrees
are retained because setup may already have written files. A lane, added lane
or code fusion whose new worktree never populated has nothing in it; that
worktree and its branch are removed (`resolveCreatedWorktreeStartDirectory`)
and the lane counts as failed. Successful siblings
remain usable and creation reports the failed count. Runtime changes stop later
requests, registration and dispatch.

## Runs

`runs.ts` derives runs from active root sessions: `buildMultiRunIndex` groups
by identity key and keeps groups with at least two active members. Archived
sessions never form or join a run, so after "Keep" the survivor is an ordinary
session again without any stored "resolved" state. Parsed identities are cached
per session object (records are replaced on update), so the index can be
rebuilt on every session-list change. Lanes sort by variant then creation;
fusions come first.

### Why the index resolves the legacy scope lazily and keeps its last result

`RunAutoFusion` rebuilds the index on every streamed step of any session,
because each step changes the deferred spend and the live records. Resolving
every session's project scope (a worktree lookup and a path normalization) per
step cost more than the rest of the index together, and only a session whose
title names a run without membership metadata reads that scope.
`readMultiRunIdentityWith` therefore asks for the scope only in that case and
caches whether the identity read it. The index itself reads only the sessions
that carry an identity, so `buildMultiRunIndex` returns the index it built last
when those members are the same records with the same identities in the same
order.

Consumers: the sidebar row model and mobile sheet (see the sidebar
DOCUMENTATION), the overview (`useMultiRun`), the header title
(`useMultiRunTitle`) and the header tabs (`useMultiRunMemberIds`: the lanes of a
run share one tab, `useSessionTabsStore.ensureTab` reuses the slot). The last
two read the global cache through primitive selectors because they are always
mounted.

## Launching

The composer's parallel mode (`components/chat/composer/parallel/`) and the
overview's "Ask another model" launch lanes. A saved plan's "Run on several
models" opens that same composer (`openParallelComposer` with the plan's
project and worktrees on), with the plan's Implement prompt and instructions as
the typed text, so a plan's run is an ordinary run. Its first lane is linked to
the plan, and the plan's session item (`openSessionOrRun`) finds the run by the
linked lane's membership, archived or not: the overview while two lanes live,
the kept lane's chat after Keep, whichever lane was linked.
`useMultiRunStore.createMultiRun` creates the lanes and `dispatchRunPrompt`
sends each lane its prompt with the project's session knowledge. The Auto
routing model is never a lane. A lane's branch is `<title slug>/<model>`; when
local branches already use that title slug (the same plan or prompt run
again), the run takes `<slug>-2`, `<slug>-3` and so on, so a second run gets
worktrees of its own. Without that check every lane hit "branch exists" and the
launch failed with "Failed to create any sessions".
With `goal` set, `dispatchRunPrompt` writes the lane's own goal before its
prompt, the order of an ordinary send. A lane whose goal cannot be written is
not sent and shows as not started. A rejected prompt clears the goal again: with
no turn to audit the server would keep it active, and the lane would stay
working and hold auto-fusion. "Ask another model" adds plain lanes.
`runActions.askOtherModels` turns a chat into a run by writing membership onto
it and adding lanes that re-send its first prompt; it refuses any turn but the
first, because new lanes would start without the conversation that followed.
Launching is desktop, web and VS Code only; mobile shows runs but does not
launch them.

## Keep

Lane work is normally uncommitted: agents do not commit, so a lane's branch
still points at its start commit and `git worktree remove --force` would
destroy the work. `keep.keepRunMember` therefore, for every member other than
the kept one:

1. revalidates membership against the server record;
2. archives its chat;
3. archives its worktree the way the sidebar's "Archive worktree" does
   (`worktreeArchive.archiveWorktreeOfArchivedChats`): teardown, then a
   `refs/openchamber/archive/<id>` record listing the member and its
   subagents, the worktree folder removed and the branch kept. Unless another
   active chat still lives anywhere inside it; the worktree and branch then
   stay, and the toast names the run that stayed.

A runtime without worktree archives (VS Code) keeps the older path instead:
the worktree is snapshotted into `refs/openchamber/runs/<group>/<session>`
before step 2 (`snapshotGitWorktree`, see the git service DOCUMENTATION), and
step 3 removes the worktree and its local branch.

### Why Keep archives the worktree and not only a snapshot

The confirmation promises the other run's work stays recoverable. Restoring an
archived chat looks only for a worktree archive record that lists the chat
(`relocateRestoredSession`); a run snapshot has no reader in the app. With
only the snapshot, restoring the chat moved it into the project folder and the
branch and files were reachable only through git.

A member of a project opened on a folder of its repository runs in that folder
of its worktree (`<worktree>/ai`). `memberLocation.locateRunMember` finds the
checkout that holds the member's directory and never answers a checkout that
holds a registered project: git lists the primary checkout `repo` among the
worktrees of the project `repo/ai`, and removing it would remove the project.

### Why step 3 lists every session and not the worktree's directories

OpenCode lists sessions by exact directory. Asking only the worktree root and
the member's folder missed a chat moved into another folder of the worktree
(`<worktree>/src`), so Keep deleted the checkout under a live chat, and the chat
vanished from the sidebar with it. Step 3 lists every session right before each
removal, so a chat that moved in meanwhile still counts, and keeps a worktree
when a session lies inside it (`worktreeUse.sessionsInWorktree`, the prefix test
the rest of the app uses) whose parent chain reaches neither the member nor an
archived chat. Archiving leaves subagent sessions unarchived, so counting them
would keep every worktree whose lane ran a subagent. A listing
failure stops the removal.

A failed step stops cleanup for that member only and leaves its worktree in
place; the result reports it. The project root is never removed. Snapshot refs
stay until someone deletes them; cleaning them up is not implemented.

## Fusion

`fusion.startRunFusion` fuses the selected finished lanes, across variants.
Sources are revalidated and their latest replies read; a read failure stops the
fusion instead of silently dropping a source, an unanswered lane is left out,
and no answer at all is `NoFusionOutputsError`.

- **Answers mode** (a source shares a directory, or nothing changed): the
  fusion session runs in the project directory and receives the task prompts
  and final answers.
- **Code mode** (every source has a worktree and at least one changed files):
  every source is snapshotted, the fusion gets its own worktree (a fresh `<slug>/fusion-<suffix>` branch) at the lanes'
  starting commit, and receives a manifest: task, final
  answer, change counts and snapshot commit per lane. Diffs are inlined only
  when they fit a tenth of the judge's context window (`shouldInlineDiffs`);
  otherwise the judge reads them with git, as the editable magic prompt
  `session.fusion.codeInstructions` tells it.

Fusion results keep the group identity with role `fusion`, so they join the run
as its first card. `autoFusion.ts` starts the configured fusion exactly once, on
the page that launched the run (`RUN_LAUNCHER_ID`), when every lane was seen
running on this page and has since left the live busy set with an outcome,
with no running subagent below it and no active goal. An active goal idles
between turns with an outcome already recorded, so only its settling (complete,
blocked, paused, out of budget) ends the lane. The descendant check uses the same merged
session map as run membership, so it covers nested children across directories.
An idle lane with a running descendant must record a newer `time.idle` before
it can finish, so a gap between the child settling and the parent resuming
cannot start fusion with the earlier outcome. The completion timestamp also
covers a parent resumption that starts and finishes within one UI update.
The status reducer's synchronous transition subscription records a lane's wait
before the next event in a batch can settle its child. A busy transition clears
that wait for the resumed parent, even if its next completion shares the batch.
Persisted history never counts as finished; another client, or the launcher
after a reload, fuses from the overview instead.

### Why automatic fusion waits for descendants

A parent can report idle with an outcome while a background subagent still
runs, then resume to incorporate its result. Checking the parent's status
alone would send its preliminary answer to fusion. The shared live subagent
check keeps automatic fusion pending through that pause.

## Overview

`components/multirun/RunOverview.tsx` is a main-area surface
(`useUIStore.runOverviewKey`), closed by selecting any session. Cards are not
selectable: "Keep this" sits on each finished card of an isolated run, and
cards turn into checkboxes only while fusion sources are chosen. "Add a model"
sits in the header (per variant section when there are several). Each card can
also archive just that member, or leave the run: `runActions.detachFromRun`
deletes the membership marker with a `null` merge patch and renames the lane to
the run title, so it is an ordinary session in its own directory or worktree.
A run left with one active member stops being a run on its own.

Each card's state comes from `laneStatus.resolveLaneStatus`, over live and
recorded facts only: a pending permission or question (the global blocking
index) wins over busy, then the live busy set or an active goal, then OpenCode's recorded outcome
(`failed`, `interrupted` as stopped), a lane that never ended a turn, and a
normal end with or without answer text. A normal end is grey, never green: it
says the turn ended, not that the work is good; an unread dot marks replies
the user has not opened. A lane with a goal shows the sidebar's goal mark beside
its name, coloured by the goal's status, so a blocked goal reads as blocked on a
card whose turn ended normally. A failed card shows the error recorded on the newest
assistant message (`laneData.loadLaneLastTurn`) or says to open the chat. The
header counts lanes per state, and the bottom bar names lanes waiting for the
user, because they block the run and auto-fusion. Each variant's prompt is one
line until "Show all" expands it into a bounded scrollable block. Cards read each
member's latest reply and worktree changes once per finished turn
(`useLaneSummaries`); a read failure is shown as unavailable, never as an empty
reply or zero changes. Web, desktop and VS Code mount it over the chat; mobile
mounts it in `MobileApp` with its own back button and without "Add a model",
in one card column; while it is open the mobile header names the run and hides
the session metadata button.

## Mobile lists

`MobileSessionsSheet` builds its own lists instead of the sidebar row model, so
each one collapses runs itself: the grouped tree and Recent (`MobileRunRow`) and
the timeline (`TimelineEntry` of kind `run`, `MobileTimelineRows`) put one run
row at the first lane's position, with the lanes' combined activity. Search
results and the header switcher list lanes as sessions.

## Legacy sessions

Unmarked sessions use `title.ts` only for compatibility. Embedded model slashes,
prompt groups, duplicate indices and old empty-group segments are supported.
Legacy groups are scoped to their resolved project directory and become a run
only when two or more members parse into the same scope. Native and legacy
groups never join just because their labels match.

Old titles ending in `/2` or `/fusion` are inherently ambiguous. Preserve their
previous suffix interpretation; do not write guessed membership back to them.
Legacy names can still collide or lose recognition after renaming. Only new
ID-bound records provide exact membership.

## Invariants

- Fusion reads prompt overrides before creating worktrees so a failed read leaves no checkout behind. Each fusion has its own branch, and detaching also clears a legacy lane title so it cannot rejoin through title parsing.
- Lane prompt lookup walks beyond a fixed oldest page because plumbing records can fill it without a user message. Summary caches use runtime, session and latest idle time, and request identity rejects stale reads while busy lanes retain previous results.
- Lane creation never cleans up through a switched runtime, leaving an unbound marker ineligible. Membership serialization omits undefined optional values so the record remains plain JSON.
- The launcher ID is page-local and tolerates insecure contexts because module initialization must not fail when `randomUUID` is absent. Legacy title parsing caches include project scope because title-only membership depends on it.
