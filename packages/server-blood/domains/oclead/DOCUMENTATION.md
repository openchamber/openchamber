# Lead

`oclead.apply(db, scope, action, input, io)` takes an `ocorchestrator.Db`,
`oclead.Scope`, action string, JSON object and synchronous
`oclead.Request -> oclead.Reply` host callback. It returns `Reply { status:
u16, body: std.json.Value }`, needs `ocorchestrator.Native` and fails with
`ocorchestrator.Error`. Use `Dep` with `allow_ffi: true` for `oclead`,
`ocorchestrator` and `ocwatch`, plus `ocdispatch`. Link SQLite with JSON
functions and ICU per `ocorchestrator`. Keep a serialized connection per
service in the same private profile. Drop a failed connection before retry.
Never turn a failed operation into an empty success.

## Authority

Use `oclead.read(db, scope, action, input, record, snapshot)` for pinned
session reads. Supply the verified session reply and, for `lead.team`,
the owner-scoped inventory. This path accepts only team and decision
pages. Reject mutation fields before calling the journal: a decision can
be saved without a host write. Revalidate the session and roster before
returning a result. A pinned read conveys no authority for brief, digest,
handover or compaction.

The managed Core supplies the calling session for `lead.board`. Resolve items
only against its roster, its squads in the current directory and its workflow
runs. A judgment covers the observed result timestamp. A later attempt on
the same id reappears. Never bulk-mark a partial board or settle a pending
squad answer or acceptance with a mark. `lead.boardView` and `lead.readReview`
are human reads of a verified lead. Resolve review citations from their saved
snapshot first and scope every journal fallback to that same lead. When a
child stopped without a report, only quote its last assistant text if the
latest user message in the newest 100 records matches the assignment ID.
An excerpt never supplies a state or counts as a report.

For a verified Lead, show each squad once. A squad id opens the consolidated
result, while `squad_id/key` selects a member's attempts. A finish wake uses
`squad_id#batch`, so a later request can finish independently. `lead.wake`
checks the active batch or running child and updates Watch in one transaction.
Each create or enqueue call owns one finish wake. Ignore `wakeOnDone` on
individual tasks. A retry preserves the first verdict for that batch. Only
session assignments can fill a group saved by an older version. Removing
a member reduces the expected total and can release an already finished group.
Muted assignments still record reports. A decision or a missing result can
wake the Lead immediately, and the final stop covers otherwise quiet work.
An archived session, a worker and a pinned panel read cannot change a wake.

A digest question without options asks for a fact. A choice has two to five
distinct labels. A recommended option becomes the card's recommended label.
When the caller omits the ID, hash the question fields and compare open
cards by content before choosing a free suffix. Replaying a request keeps
the original revision even if another card took its generated ID. Options may
arrive as JSON text. `occaller` names the exact place of an unknown field. A
value of the wrong shape gets the shape of the whole list instead.

`lead.digest` takes questions and suggestions. Overview writes its own summary,
so `news` in a call is ignored with a note that points to `lead.publish`. A
call with nothing else writes nothing. Saved news and tracks stay readable:
the next write turns old line digests into cards and tracks and carries saved
news over unchanged. Neither appears in a digest read or in the note after a
sleep, where the lead could take them for current work. Text is refused at one
and a half times its limit, an option effect at twice. Closing an ID that is
already gone succeeds, so a retry cannot lose the rest of its call.

In `lead.team` a wait lasts while something in `on` still runs. A wait on
nothing lasts until its check-in. Age and estimates are facts to show, never a
state. `on` leaves out file paths, and `lastOutputAt` is the newest output of
all its items.

For blocked tasks, the latest report distinguishes a question from a
failure. Both can store text in `question`. Use the Squad queue's
dependency rules to tell planned tasks from ready ones. In `boardView`,
`asking` counts workflow runs waiting for a decision, even when their
cards are hidden. `asks` lists session requests separately.

Build `Scope` after authentication and caller, machine, project and session
authorization. Never deserialize it from the caller. `authorized` covers the
specific operation, including agent tool permissions and the callback's
local plugin authorization. `now` is Unix milliseconds and `nonce` a fresh
UUID for each decision. Keep untrusted arguments in `input`.

* `caller: "session"` takes `session` from the verified plugin call and
  `anchor` from its assistant message ID. Actions are `lead.brief`,
  `lead.digest`, `lead.team`, `lead.board`, `lead.wake`, `lead.decisions` and `lead.publish`.
* `caller: "user"` with a verified Lead `session` reads `lead.boardView`,
  `lead.readReview`, `lead.overview` or `lead.poolDetails`. `lead.refreshOverview`
  uses the same owner check and only the configured Small Model. Recheck ownership
  and the dispatch checkpoint before returning concurrent panel reads.

The recap cursor includes the full work facts before excerpting, open question
revisions, published Chat IDs, decision sequence and locale. A repeated wait
does not count as progress. A missing source blocks generation but leaves the
last successful recap and its timestamp visible. Claim the attempt in SQLite
before calling Core and match its timestamp on completion. Never hold the
dispatch writer while waiting for the model. A failed discovery retries after
30 seconds, a request after 15 minutes. A different configured choice can
retry sooner. Copy a saved recap to the same Lead generation only.
* `caller: "user"` with empty `session` takes `lead.handover`. Authorize
  both targets. Serialize adoption, permission changes and metadata for
  that child. A handover is local to one trusted machine.
* `caller: "callback"` takes `lead-review` and `lead-compaction`, which web
  serves as POST `/api/openchamber/agent-tool/lead-review` and
  `.../lead-compaction`. The managed plugin asks for a compaction note over
  its private channel instead (`server/lead_sleep.blood`), with the same
  `{summary}` answer.
  Enforce the 32 KiB and 16 KiB JSON limits respectively. For review send
  bare 401 or 403 on refusal, otherwise send JSON. Compaction returns JSON.
  Never expose internal callback state or its setters as routes.

On action errors use `status` and the message in `body` for the caller's
error envelope. Keep the agent-tool schema checks, including nested fields,
before admission. Preserve Code Mode errors and the user's access rules.

## Host requests

`Request { op, session, data }` carries the target ID separately. Return
status 200 with the requested JSON on success, including `null` for void.
Return a non-200 status and message on failure. Throwing away a failed read
can authorize a stale write. Revalidate authorization and cancellation at
each I/O boundary. Hold locks or use compare-and-swap from read to write,
including the owner and mark during publication. Coalesce another idle
during reconciliation into a follow-up. Stop on disconnect.

* `session` reads `{id, metadata, directory, title, permissions, parentID?,
  revert?}` from SESSION. `metadata` applies a JSON merge patch, including
  null deletion, and returns `{changed}`. `permissions` replaces the array.
  `messages` takes the supplied descending or cursor request and returns
  `{data, cursor?: {next}}`. `busy` returns live status as a boolean.
  `synthetic` admits the supplied note once, under its `id` when it has one.
  A failed link restores the
  original permissions. A refused wake removes the matching link first.
  After successful wake, report `noteFailed` and `registrationFailed` to
  host diagnostics. Do not retry the handover to repair delivery.
* `dispatch` reads the trusted SEND checkpoint under the runtime/project
  journal lock. Supply `ocdispatch.Journal.new()` encoded as JSON only on
  confirmed absence. `saveDispatch` atomically persists `data.journal`
  and schedules reconciliation of the follower. `afterIdleId` belongs to
  the adopted session. An empty history gives `afterIdleId: null`. If the
  read failed, registration omits `afterIdleId` and uses `dispatchedAt`.
  For adopted followers call `oclead.read_turn(mut live, records, complete, entry.saved_turn)`
  instead of `live.read` before `journal.tick`. Supply the persisted cursor
  in `live.previous` and newest-first records. The private `@lead-by-time:`
  cursor selects the newest idle since handover. Before the first ack,
  retry only the saved idle, even if a newer one has arrived. A report
  must match the preceding idle and fall between handover and the selected
  idle. After ack the idle ID replaces the time cursor. Never send that cursor to
  the message API as a record ID.
* `brief` returns `{file, body}` with a string or `null` for ENOENT. Resolve
  only validated session IDs matching `[A-Za-z0-9_-]{4,128}` below the
  private `leads/` directory. `lead.brief` returns the file path and length
  in code points. Edit `<id>.md` directly. `entry` takes `{brief, decisions}`
  and synchronizes them as the `openchamber.lead-brief` and
  `openchamber.lead-decisions` entries. An empty text removes its entry.
  `forgetEntry` is asked for a session that is no lead. A failed refresh or a
  brief without a goal yields no summary.
  Even when the decision index is unreadable, retire a matching sleep
  request so a later callback cannot reuse it with a different brief.
  Serialize per session. Archive retains these files. Deletion cleanup
  belongs to the host. `event` broadcasts `data` after a committed change.
* `inventory` supplies an owner-scoped `{owner, workers, waits, squads,
  poolIds, complete, snapshot}`. Include the lead and only its descendants,
  including archived workers for totals. Rows carry `id, parentID, kind,
  title, tokens, cost, model, idle, archived, machine, delegated` as
  applicable. Supply observed `known, held, live, job, step` from the
  roster, with timestamps for the last three only when available. `waits`
  carries current dispatch entries, `squads` the owner's open status rows,
  `poolIds` all owned pool IDs. Keep `complete` and live `snapshot` distinct.
  Use the worker inventory for total usage and show lead usage separately.
* `review` returns `null` or the private live review state bound to the
  callback ID. Initialize it with `sessionID, owner, deadline, aborted,
  calls, reads, spent, goal, since, until, through, reports, starts, squads,
  decisions, ids`. Fix the report sequence ceiling and time interval at
  launch. Use only supplied evidence and its IDs. Start with zero calls and
  reads, the UTF-16 prompt size as spent and a three-minute deadline.
  `saveReview` commits the replacement state under the same lease and
  checks for cancellation. Only a verified submission sets `result`.
  Retire the lease on exit or restart. The host owns private agent
  permission isolation, prompt creation, cancellation and cleanup.
* `sleep` returns the pending runtime-issued `{sessionID, at, inputID,
  digest?, running}` or `null`. `running` is the currently running
  compaction input ID from a fresh read. `consumeSleep` removes only the
  matching input. `children` lists unarchived ownWork children with
  `id, title, status`. The host owns quiet scheduling and archive checks. It
  keeps `sleep_digest(lead)` as the digest, without answered cards.

## Recovery

`lead.publish` checks the current turn through `messages` and `inbox`.
Direct user turns already appear in Chat. Explicit `text` also checks
`queued` for user input that arrived since the wake. Both host operations
return arrays. Return unseen input to the lead once per turn before saving
its reply. Store each reply and its `reply:` ticket in one transaction.
The host merges `leadPublished` and `leadReplies` into the existing session
metadata. After acknowledgement, `published` carries the completed assistant
message for live readers. Page readers attach replies to their calling step
after shell projection and keep the original upstream cursor. Direct readers
use the metadata copy until the corresponding message arrives.

Use `oclead.owners(db)` on startup and reconnect. Call
`oclead.reconcile(db, owner, io)` there and on idle or session error.
Replay saved replies first. One descending walk handles the owner's
remaining tickets from calls without text. Only immediate
successful final text qualifies. A missing idle or failed history read
retains the ticket. A changed mark cancels publication. Merge the answer
marker before deleting a ticket. Lost acknowledgements may repeat a merge
of the same key. Publication sends no inbox message.

`lead.digest` stages every question card it opens or changes in the same
table, with a `["card",messageID,revision]` anchor. Rows without that shape
keep their meaning, and an older server drops a card row as an unknown step.
When a background turn succeeds and nothing from it reached Chat,
`reminder.blood` queues one reminder through `synthetic` if the turn left an
open card or a cancelled `lead.publish` without text. A turn the user started
or joined, an interrupted turn, the turn of a reminder, an answered card, a
reverted session and a session that stopped being that lead get none. One
reminder covers every missed turn. Its ID comes from the newest one's idle
record, so the host must pass `id` and `delivery` on and treat Core's 409 for
that ID as sent. The rows go only after the host accepts the reminder, so a
failed send repeats the same message on the next pass. A row staged during the
history read leaves the decision to the next pass. Notification settings play
no part here: the reminder goes to the lead, not to the user.
Reconciliation skips an archived lead, so the host calls
`oclead.forget_cards(db, owner)` for it. Restoring the lead then brings no
reminder about old cards.

For a verified saved SEND post to a lead, use
`oclead.report(db, watchDb, ctx, post, wake, io)` in place of direct
`ocwatch.accept`. Validate the live parent-child relationship first.
The original message ID deduplicates the fact before Watch chooses delivery.
Use Watch's returned `Admission` to decide SEND acknowledgement. A failed
Watch write leaves the fact and the pending SEND post for retry.
