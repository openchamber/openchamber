# Session index

## Ownership

The index holds one compact entry for every session OpenCode has, archived and
hidden ones included: id, parent, link kind (`metadata.openchamber.kind`),
directory, title, the creation, update, idle and archive times, the pin (time and
list), whether the session is in work or hidden, its model
(`provider/model#variant`) and its own permission mode
(`metadata.permissions.mode`). Eligible leads also have their directory
in a lead-only lookup. The index never
holds a session record. It owns the answers that need the complete set and
nothing else: every child's parent today, and what the main process used to
walk the whole list for (the hidden-session registry, message search's root
sessions, the chat-folder cleanup's inventory, the lead sleep scheduler
on connect and the permission modes an app older than the server reads,
`../permission-auto-accept/legacy-clients.ts`).

Publish the lead lookup before notifying listeners: the first lead after an
empty snapshot starts live recovery inside that notification. The index
passes hidden review candidates to the lead service as each page arrives;
the service checks the current record again before cleanup.

`index.ts` keeps the entries; `runtime.ts` connects it to OpenCode and the global
event stream and hands its answers to the consumers; `routes.ts` serves them to
clients (`GET /api/openchamber/session-index/children`, capability
`api.session-index.v1` in `/api/version`): `{ children: { [childId]:
{ parentID, directory, kind, archived } } }` for every visible child, or 503 `{ state }` when
the index is not ready. It answers once the pending by-id refreshes have
settled, so a session created just before the read is in the answer and the
client does not prune a record it already holds. The client derives chevrons, child counts and the parent
chain from it without holding the children's records. Directory bootstrap uses
the directory to resolve only the active children in its own scope (`packages/ui/src/sync`,
*Child sessions on demand*).

## Invariants

- `ready` means a complete walk of `GET /api/session` finished, every session an
  event named during the walk or while those were read was read again by id and
  laid over the walk's result (at most five rounds; a session that keeps changing
  past that leaves the index `stale`), and no stretch of the global stream was
  missed since. Consumers that compare against the set (message search, the
  chat-folder cleanup) take it through `whenSettled()`, which also drains the
  re-reads still pending and answers false, sending them to their own walk, when
  that takes more than ten seconds. A dropped stream
  or a failed by-id read makes the index `stale`; a failed walk leaves it `stale`
  too, including the first one, so `whenReady()` answers false instead of waiting.
  Only before the first walk (`empty`) and during a walk does it wait. Each
  connect of the stream walks the list again. A failed build or a by-id refresh
  failure while connected schedules another walk with backoff (1, 2, 4, 10, then
  every 30 seconds) so the index does not stay `stale` indefinitely. A disconnect
  or a restart cancels that retry.
- Every walk and every by-id read belongs to a generation; a reconnect starts a
  new one, and a walk or read from an older generation never commits. A by-id read has a
  15-second deadline, so a hung read cannot hold back the next generation.
- A consumer that needs the complete set asks `whenReady()` and falls back to its
  own read when the answer is false. A route answers 503 with the state instead of
  a partial answer: an unknown count is never zero.
- Times and flags come from OpenCode's records, never from event payloads. Once
  the walk is over, only events that change an indexed field mark a session
  (creation, fork, rename, metadata, move, agent or model selection, archive and
  restore, idle, the end of a turn, and revert). A running agent's steps, tools
  and usage do not trigger reads. While the index builds, every non-streaming
  session event marks the row: changing `time.updated` can move a session above
  the pagination cursor. Marked sessions
  are read again by id (`GET /api/session/:id`), at most six at a time, 250 ms
  after the first mark; a reconnect stops an older generation before its next read.
- Local `ownWork` creation puts OpenCode's returned record in the index before
  the first prompt. A board read in the same script can see the assignment
  without waiting for the event batch. A newer entry or deletion wins. The
  stream still refreshes the row, including during a list rebuild.
- `session.deleted` removes the entry and leaves a tombstone until the next walk,
  so neither the walk's page nor a by-id read already in flight brings it back; a
  `session.created` for the same id (an import keeps the id) lifts it. Creation and
  deletion also move a per-id version, so a read started before either never
  writes its answer.
  A by-id read that answers 404 removes the entry too.
- Archive state is the record's, with the legacy archive store laid over it the
  way the session list does (`applyOwnedArchiveState`). The overlay is read again
  for every batch of by-id reads, and OpenChamber's own archive and restore mark
  the session (`noteArchiveChange`), because removing a legacy entry raises no
  OpenCode event.
- Hidden sessions: the hub drops their events before any server subscriber sees
  them, so the index learns hidden ids from the records it reads (each entry, as
  the pages arrive) and the route also leaves out every id the hidden-session
  registry knows, which covers a session hidden after the walk.
- The activity time is `idle || updated || created`, the sidebar's ordering
  baseline (`getSessionActivityTime` in `packages/ui/src/sync/session-ordering.ts`).
- `subscribe` tells listeners that the listed fields of a ready index changed:
  the title, directory, archive time, hidden flag or the pin (`pin`: its time
  and list). It fires once when a walk completes and then for each entry a
  by-id read changed or removed; a walk in progress fires nothing per entry. The
  account-sync folders adapter listens, so a renamed, pinned or unpinned session
  reaches the other machines of the account (`../session-folders/DOCUMENTATION.md`,
  `machineSessions`).

## Decisions

### Why usage has a separate listener

Overview needs a worker's latest usage, idle boundary and squad membership
even when none of the listed fields changed. `onUsage` invalidates only
those projections. Publishing a general list change on every step would
wake unrelated consumers such as folder sync.

### Why the sleep scheduler uses the index

OpenCode's session list cannot filter by the lead mark. The index maintains
the visible, unarchived roots with a valid mark as it builds and refreshes the
main session inventory. The scheduler waits for the current index to settle,
then reads just these leads, ordered by `time.updated` and session ID
descending, as in OpenCode. An unavailable or stale index sends it to the
native root list. Archive filtering still happens locally because the legacy
overlay can restore a session whose OpenCode record is archived. An incomplete
list fails the read so the scheduler can retry.

### Why entries and not records

The main process already re-serializes the whole list for every client page, and
holding 5,652 records in it would move the window's memory into the main process
instead of saving it. An entry is about a tenth of a record; a client asks for
records by id or by page.

### Why marked sessions are read again instead of patched from events

Event payloads carry partial fields and their own clock (`created` of the event),
while the client orders by the record's `time.idle`/`time.updated`. Reading the
record by id keeps the index equal to what a client would list, at the cost of one
primary-key read per changed session.

### Why `currentWalkLink` can answer nothing

Activity checks walk parent links to decide whether a session's work is over, so
a stale link could end a wait early. The index answers only while it is ready
and the session's record has no pending or running re-read. Otherwise the caller
reads the record from OpenCode.

### Why the chat-folder cleanup uses the index only to seed

On connect with no deletion pending, its inventory comes from the index. Any read
that decides whether a deleted session's folder is still referenced walks the
list: a by-id re-read can trail a move by its 250 ms debounce, and an inventory
that still shows a moved session in the old folder would keep or drop a folder on
a stale answer.
