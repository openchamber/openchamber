# Session work ("In work")

## Purpose

Keeps the sessions the user is working in in one block at the top of the
sidebar until they mark them done. Sending a message puts a session in work;
the user alone closes it. While a session is in work and the done hint is on,
Jev says after a turn whether the work looks done; Jev never decides what goes
in. Independently of work, the
same call says whether the turn handed over changes worth a look (the
composer then offers an AI review or a walkthrough). The same turn-end Jev call tells session assist whether the
Small Model is worth waking.

Opt-in notification events also consume the same check. They ask for the
measured looks-done signs or the existing `waits_reader` sign even with
composer assistance off. They can classify a managed Chat without placing it
In work. Only the hint settings write the two hints. A yes to `waits_reader` is
kept with the session whatever asked it (`turnSigns` under "State").
If a notification is the only reason to classify, Jev receives the reply
without fenced code, and no prompt, attachment or conversation history.
For an explicit lead publication, the check reads the marked text and time
from session metadata and verifies that its calling step belongs to the
latest successful execution. This works even when only a background wake
preceded the call. Both the verdict and the waiting sign name the visible
reply. A private continuation cannot replace its text.

## Files

- `questions.ts` — the turn-end Jev questions (measured wording, see
  "Measurement"), the thresholds, and the decisions taken from the answers.
- `state.ts` — `metadata.openchamber.work` and the merge patches that change
  it. Every patch is decided against the record at write time.
- `settings.ts` — the two In work settings, read the same way by this runtime
  and the agent tool.
- `membership.ts` — which sessions can be in work and which ones the block
  shows.
- `runtime.ts` — `createSessionWorkRuntime`: `processPayload` (a sent message,
  a turn start, a finished compaction, a turn end, archive, or deletion),
  `processWirePayload` (a failed compaction and a committed revert, which the
  translation drops; the runtime subscribes to the hub for them), `evaluateTurnEnd` (called by session assist),
  `renewWaitingSign` (also called when a quiet compaction ends), `stop`.

## State

`metadata.openchamber.work`:

- `state`: `open` | `done`
- `openedAt`, `openedBy` (`auto` for a sent message, `user` for Track; `jev`
  on records from when Jev decided)
- `doneAt` once the user closed it
- `suggestDoneAt` while Jev thinks the last turn closed the work out

`metadata.openchamber.reviewOffer`: `{ at }` while Jev thinks the last turn
handed over changes the user could look over. It lives outside `work` so it
needs neither the In work block nor a session in work.

`metadata.openchamber.turnSigns`: `{ forMessageID, at, waits_reader: true }`
while the last reply, `forMessageID`, seems to wait for the user
(`waits_reader` at 0.5 or more). A missing record means unknown, never no. The
UI reads it through `isWaitingOnYou` for the sidebar section state and the
Overview row. A turn start does not delete it. Done does, and so does a
committed revert that removed or answered its reply; a fork drops it, and a move to another machine leaves an expired
one behind. It adds no question and no classifier call: the sign is kept only
when the check asks `waits_reader` anyway, for the next-step suggestion, a
notification or a looks-done hint.

`metadata.openchamber.pinned` is the UI's pin record
(`packages/ui/src/lib/sessionPins.ts`); this module only parses it.

The UI parser is `packages/ui/src/lib/sessionWorkMetadata.ts`; the user's own
Track / Done go through the generic metadata route
(`setSessionWorkState` in `packages/ui/src/sync/session-actions.ts`), which
also exists in VS Code. An agent does the same on the user's word with the
`openchamber` tool's `session.markDone` / `session.track`, which write
`userStatePatch` (`../openchamber-control/DOCUMENTATION.md`).

`membership.ts` holds which sessions this feature serves (`canBeInWork`) and
which ones the sidebar block shows (`isInWork`, `isDoneSuggested`), for this
runtime and for the agent tool's `session.list`.

## TypeScript boundaries

`state.ts` owns the parsed work record and metadata merge-patch types. Metadata
uses OpenCode's `SessionMetadata` contract; fields remain untrusted until Zod
parses them. Missing or malformed work reads as `null`; patch fields set to `null`
remove metadata keys, while omitted fields leave them alone.

`membership.ts` imports path resolution, Zod, the state readers and
`sessionParentId`. Its session contract includes the legacy `directory` fallback
as well as `location.directory`, optional metadata and optional archive/idle
times. Absent sessions fail membership; an absent directory matches no Chat
root. Chat roots default to an empty list.

`questions.ts` imports Zod and owns the turn-end request contract. The answer
type comes from `createJevClient` in `../routing/jev.js`. Answer fields are
external Jev values parsed individually as numeric scores.
Missing or malformed scores keep assist allowed and prevent a done hint.
Question wording and thresholds remain unchanged.

`../settings/settings-files.d.ts` exposes the merged settings as unchecked JSON.
The runtime keeps comparing `sessionWorkEnabled` to `false` and
`sessionReviewOfferEnabled` to `true` without treating file values as booleans.

`runtime.ts` owns its injected settings, metadata callbacks, event directory
envelope and turn-end input contracts. Event discriminators, session ids, user
roles and timestamps remain parsed by Zod. The directory comes from the internal
event hub or its directory hint; the SDK session read also retains the legacy
optional `directory` fallback. SDK reads, Jev answers, metadata writes, archive
state and background activity remain separate failure boundaries.

`loadAssistContext` returns `AssistContext` from
`../session-assist/contracts.ts`. Its existing completion and assistant-id
checks establish that `turns.at(-1)` exists and has an assistant. Earlier turns
retain nullable assistants and snapshot file sets. The final-turn overload
describes only the checked last entry; other indices remain optional.

The bounded maps check iterator completion before eviction, so their values
need no assertions. A missing timer is passed to `clearTimeout` as `undefined`;
both it and the stored `null` mean no timer. Background jobs retain the array
check because unavailable jobs must remain distinct from a successful empty
list. Open retries still inspect the tagged rejection separately from Errors
used for warning text.

## Invariants

- A sent message only opens. This runtime never writes `done`; only the user
  closes, in the app or through an agent they asked.
- A message reopens a closed session only when it was sent after the user
  closed it (`openPatch` compares the message's `time.created` with `doneAt`).
- Track (`userStatePatch` with `open`) and Done drop Jev's hint; Done keeps
  `openedAt` and `openedBy`. The UI writes the same record
  (`withSessionWorkState` in packages/ui).
- Writes go through `updateSessionMetadata`, which decides the patch inside the
  store's per-session write queue, so a user's Done written a moment earlier
  is seen and kept.
- A turn-end check is bound to its turn: every turn start and new user
  message advances a per-session counter, and a hint is written only if
  the counter is unchanged when the write runs (decided inside the store's
  queue). A late Jev answer about a turn the user already moved past writes
  nothing. Counter values come from one process-wide counter, so they never
  repeat; an evicted session reads 0, which no check captures after a turn
  start, and its late answer is dropped.
- The review offer is written as soon as Jev answers. Looks done waits until
  the user stayed quiet for 10 minutes after the turn; any new turn or message
  in that time cancels it, and when it lands it replaces the review offer.
  The wait lives in this process only: a server restart drops the pending
  hint, and that turn gets none. The done hint setting
  (`sessionDoneHintEnabled`) leaves the end-of-work question unasked and the
  hint unwritten; a hint still pending when the setting turns off is dropped
  before it writes.
- A hint is current while its time `>= session.time.idle` (the assist's
  freshness rule). This runtime also deletes a hint it wrote when the next
  turn starts; the rule covers hints written by another process. It remembers
  those sessions in memory (`suggested`), so retiring a hint costs no metadata
  reads.
- The waiting sign counts while `at` is not older than `session.time.idle` nor
  than `session.time.busy`, the session is not reverted, no goal is `active`,
  and the work is not `done` with `doneAt >= at`. The UI also leaves out a
  session that is running.
- Unless `sessionWorkIncludesPinned` is on, a pinned session is never in work, whether the session is pinned
  (`openchamber.pinned`, checked by `openPatch` against the record at write
  time) or its worktree is (`branch.<name>.openchamberPinned`,
  `isWorktreeDirectoryPinned` in `../git/service.js`, read before the write).
  A sent message opens neither and the agent tool's `session.track` refuses
  both; `isInWork` leaves out a session pinned itself (a worktree's pin needs
  git, and such a session is closed by the UI the moment it opens). The UI closes the work of a session when it
  pins it, and the sidebar closes what an older build left open
  (`useClosePinnedWork`); Done stays allowed for that. With the setting on, a
  pin changes nothing here: messages and Track open pinned sessions, and
  nothing closes them but the user.
- Only top-level, unarchived project sessions that are not review sessions,
  `/btw` side questions or scheduled task runs (`openchamber.kind` `review` /
  `btw` / `scheduled`) open or are asked about for a hint. A run's marker is set when
  the scheduled-tasks runtime creates the session; a user fork drops it
  (`fork-inheritance.js`, `sessionForkInheritance.ts`), so the fork counts. Managed Chats (under the
  `chatRoots` the server passes in) are plain conversations and never in work.
- A known subsession costs nothing: `../session-lineage.js` remembers which
  sessions have a parent (from `session.created` events and from any record
  read anyway), and a known one is skipped before any read or Jev call.
  A session an agent runs for its own work (`session.create` with `ownWork`)
  is a subsession by its metadata link, so it never opens on its own: its
  work is its parent's, and it leaves In work with it. When the user takes it
  over, the link goes and the lineage forgets it, so its next message opens
  it like any root.
- Every failure (no classification provider, Jev error or timeout, an
  unreadable session) leaves state unchanged and returns an unknown gate, so
  session assist runs exactly as it did without Jev. A failed Jev call still
  rules out a next-step suggestion when background work was already known.

## When a session opens

A user message was sent (`message.updated`, role user, from the hub's
translation of `session.inbox.enqueued`), with the feature on: a session not
already in work and eligible opens. A message with only files or attached
context counts too; its text is empty. So does a shell command the user ran
from the composer (`session.shell.started`; OpenCode records it as a shell
message and a synthetic result, never as a user message, and only the user
starts one). Each message id is handled once; a session
already in work reads nothing from OpenCode. No Jev: until 2026-10, Jev judged
whether a message started work, and every session now counts instead.

The open a message owes stays pending in this runtime until it is settled:
the session opened or was already open, the user closed it after the message,
it can never be in work, OpenCode no longer has it, or In work is off. A failed
metadata read, session read or write is tried again after 2s, 10s and 60s,
then given up with a warning. A session archived when the message arrived
waits for OpenCode's `session.unarchived` and is tried again then; a prompt,
command or skill the user sends to an archived session makes OpenChamber
restore it right after the send, so this is the usual order there. A shell
command does not restore it (OpenCode stopped unarchiving on input in 2.4.4),
so its open waits until the user restores the session. A restore that lands while a try already read the session as
archived triggers the next try at once; a session OpenCode no longer has
(`SessionNotFoundError`) is not retried. One open is pending per session, the
newest message's, and a retry never moves the turn counter: the message id is
taken once, and only taking it starts a turn. Recovery is local because
nothing delivers the same message again: the hub hands each event to a server
subscriber once and does not retry a subscriber that failed.

## When Jev is asked

- A turn ended: session assist calls `evaluateTurnEnd` before it arms its quiet
  window. One call carries only the questions that apply: the four looks-done
  signs while in work, `review_ready` while the review offer is on, `recap` and
  the three next-step signs for the assist fields the user has on. No applicable
  question, no call.
- Before Jev, two facts from OpenCode: the files its snapshots saw change
  during the turn's steps, and the background work still running for the
  session (`../opencode/session-activity.js`). A turn with snapshots and no
  changed file gets no `review_ready` question and no review offer; changed
  files alone do not offer a review, because the folder is shared and another
  session's edits show up in them too, so Jev still reads whether the agent
  says it changed the project. Without snapshots Jev decides alone, as before.
- While the agent waits on its own background work (a subagent, an image, a
  working child session, or a shell command it started in this turn that has
  run under 30 minutes, the goal loop's wait) it goes on by itself: no
  looks-done hint and no next-step suggestion. An older shell is a server left
  running and does not count. When OpenCode cannot tell, the signs decide alone.
- Looks done = `report`, and not `agent_continues`, `waits_reader` or
  `offers_agent`, each at 0.5; a sign Jev did not answer means no hint. The
  ready replies are worth waking the Small Model when any of `agent_continues`,
  `waits_reader` or `offers_agent` holds; an unanswered sign leaves them allowed.
- Jev reads the request's first 1500 characters, the answer's first and last
  500 (what changed sits early, the outcome late), and three earlier turns cut
  as routing cuts them.

## A reply that asks while other work is still running

What the user sees when a reply waits for them and something of the session is
still going:

- A subagent, a background image, a working child session, or a shell command
  started in this turn and running under 30 minutes: no sign is written. If
  that work ends without waking the session, or the turn it wakes does not ask
  again, there is no sign.
- A `wait.start` alarm, timer or script, a pull request wait, or an older shell (a dev
  server): the sign is written, and the sidebar and Overview keep the session
  under running until that ends. A turn it starts makes the sign stale.
- A scheduled prompt that has not fired yet is none of these: the sign shows
  until its turn starts.

## Why the waiting sign is not written while the agent waits on its own work

The agent goes on by itself, which is why the "Waiting on you" notification
stays quiet too. Storing the sign anyway and filtering it in every reader was
rejected: the readers cannot tell work the agent waits on from a server left
running.

## Why only a yes is stored

A turn that does not wait then costs no metadata write. A stored no would tell
no reader anything, since none acts on "does not wait".

## Why no turn deletes the waiting sign

Deleting it at a turn's start needed this process to remember what it wrote, so
a server restart could leave a sign that came back after the user had answered.
The times decide instead, the same on every reload. `time.busy` is there because
a turn cut by a restart never moves `time.idle`.

OpenCode sets those times back in two cases, where an expired sign would count
again. A committed revert deletes the sign when its reply is no longer the
newest content, and keeps it when the user took the answer back, since the
question is open again. The commit also counts as a turn start here, so a
classifier answer about the reverted reply is not written afterwards; a write
already under way at that moment checks the history once it lands. This needs the server to hear the commit and read the
history; a commit it misses leaves the sign. A move to another machine imports
`time.busy` no later than `time.idle`, so `rewriteExport`
(`../machine-work/move-session.ts`) leaves out a sign that no longer counts by
the source's times.

## Why a compaction renews the waiting sign

A turn that only compacts moves `time.idle` without a new reply, often hours
after the question was asked, and it does so however it ends: completed,
failed, interrupted by the user or with a turn error. The sign is then written
again with a new time, with no classifier call, when the reply it names is still
the newest content: the newest record besides transparent ones, compactions and
the `idle` record that closes a compaction's turn. A committed revert uses the
same test. Both look at the last 20 records only. The renewal writes only while
the stored sign is still the one it read, so a sign removed by Done or a revert
meanwhile stays removed. A compaction whose turn end was missed is forgotten at
the next turn start, on archive or deletion, and past 500 sessions. A visible compaction is seen as `session.compacted` or
`session.compaction.failed`, then `session.idle` or `session.error`; a quiet one
never reports its turn's end, so its `onSettled` calls `renewWaitingSign`.

## Why Done removes the sign on the server

A cleared mark must not come back, also when the user tracks the session again,
so Done deletes the sign instead of only outdating it. The metadata write queue
does it (`settleWorkClose`, called by `setSessionMetadata`), because a sign can
be stored just before Done arrives without the client having shown it. The same
step replaces `doneAt` with this server's time. Comparing the browser's time
with `at` was rejected: a slow browser clock left the sign standing.

A Done pressed while the classifier is still answering keeps the sign from
being written: the work's `doneAt` differs from the one read when the check
started, and work that was open then and open now under another `openedAt` was
closed and tracked again in between. A `doneAt` not older than the reply covers a Done pressed before that
read. A sign written after Done is a new question, also in a session that stays
out of In work, such as a pinned one.

## Measurement

The looks-done and next-step signs were measured on 881 turns of 100 recent
sessions, 95 of them closed by the user with Done, which marks the closing
turn, in a private measurement lab outside this repository, with blind hand
judgments of the disagreements. With the
10-minute pause, looks done stood on the closing turn in 54 of the 95 sessions
and showed 34 times while the user went on working; the earlier single
question (`wrap_up >= 0.8`, "does this turn close out the work") gave 36 and
16. On 19 hand-judged disagreements it was right 13 times (the old question
11), and the next-step sign pair was right on 17 of 24 where the old
`next_step` question was right on 5: that question also said yes when the
agent only waited for its own background work. A sign "mentions things not
done" fired on most final answers, which nearly always carry side notes, and
"suggests optional steps for the reader" split the models (kappa 0.20); both
were dropped.
`review_ready >= 0.7` was set on the 156 sessions and checked on the 190,
against whether the turn ran an edit tool (Jev sees no tools): with looks
done winning it hinted after 271 of 362 edit turns and after 14 of 823 turns
without edits. Two other wordings (handed over as done; no criteria) hinted
4-7x more on turns without edits; most false hints were cleanups outside the
code (deleted builds), and most misses said "did not change the app" after
scratch edits. `recap` is skipped only below 0.3, when Jev is nearly sure
there is nothing to remind.
`recap` stayed high (0.86–0.96) after a closing "thanks"/"commit" that followed
real work, because it reads the same three turns the recap does. Do not change
the wording or thresholds without re-running this measurement. Keep the
criteria general common sense about coding-agent work, never phrased after one
user's habits.

### What counts as done

The boundary to use when labelling turns, judging a looks-done hint, or
rewording the signs. A commit, push, merge or "thanks" closes the work only
when nothing more is planned in the conversation. The work is not done when
the same request says more comes next ("after that", "then we continue",
"now I need…"); when the step is interim (a commit to keep the branch clean,
a sync to test); when the agent's answer names what is left (unchecked parts,
open questions, next steps); or when the thanks is for undoing a trial or
experiment. Models asked "is this done" call such turns done at every
thinking level, so judge them against this boundary, not a model's verdict.

### Why looks done waits 10 minutes and not shows at once

In a long session almost every turn finishes something, so a closing-looking
turn is often a subtask the user moves past within minutes, and nothing in the
agent's message tells it from the last one. The pause is that signal: on the
95 sessions above, the signs shown at once would stand on 150-210 turns the
user went on from; after 10 quiet minutes, 34. 20 minutes would cut that to
about 25 for 3 fewer timely hints; 10 was chosen so the hint does not feel
late. The review offer does not wait, because it is useful while the user
looks at the changes.

### Why plain signs of the message and not one question about the turn

A question such as "does this turn close out the work" makes the model weigh
the request against the answer, and it latched onto words like "commit" or
"thanks" instead. Signs of one text are what a small model recognises
consistently: Jev and another model agree on them far more (kappa 0.52-0.74
against 0.34-0.70), so the same signs can train a local model later. The code
combines them, so changing what the hint means changes code, not wording. The
signs read `answer` alone; the request and earlier turns stay in the state only
for `review_ready` and `recap`.

### Why the directory travels in an encoded header and not the URL

OpenCode v2 scopes requests by the `x-opencode-directory` header rather than
the URL, and rejects non-ASCII header values, so the runtime sends
`encodeURIComponent(directory)`.

## Settings

- `sessionWorkEnabled`: the block, the actions, and opening on a sent
  message, default on.
- `sessionReviewOfferEnabled`: the review offer, default off (Settings → Chat →
  Session Assistance); not offered in VS Code, inert without a classification
  provider, independent of In work.

- `sessionWorkIncludesPinned`: whether pinned sessions and worktrees can be in
  work, default off ("Also in work" on Pinned in Customize sections). One value
  for every surface, because the state it rules is shared: a device with its
  own value would close what another opened. The settings response always
  carries it, so a client switching instances does not keep the last one's.

All are read at every use. A session in work also stays under its project
group and folders: In work is an extra view of it, not a move.

## Runtime parity

- Web, desktop, hosted mobile, Capacitor: all of it; the server opens
  sessions and owns Jev.
- VS Code: no OpenChamber server, so sessions do not open on their own and
  there is no done hint and no review offer. The block and Track / Done work
  through the extension's metadata bridge, the deleted-folder answer included.

## Tests

`state.test.js` (patches, reopen rule, hint lifecycle), `runtime.test.js`
(open on a sent message without Jev, the reopen rule, one handling per
message, ineligible sessions, an open recovered after a failed read or write
and after a restore, the retry bound, a retry that keeps the turn's hint, the combined turn-end
call, the review offer with and without In work and looks done winning over
it, a late answer after the next turn started, the waiting sign's write,
renewal after a compaction and removal after a committed revert, never closing,
failure as unknown), plus the gate cases in
`../session-assist/runtime.test.js`, and `updateSessionMetadata` in
`../openchamber-sessions/session-metadata-store.test.js`.
