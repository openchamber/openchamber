# Quiet compaction

Keep one `Quiet` per upstream runtime. Serialize transitions and supply ordered live
events once, after hidden-session checks and before fan-out. Discard old readers
when switching runtimes. `reset` handles a stream gap within the same runtime.
Like `web/server/lib/event-stream/quiet-compaction.ts`, it keeps confirmed turns
and inbox IDs so a terminal after reconnect can settle the turn. Inbox IDs must
be unique across that runtime.

On `POST /api/session/:sessionID/compact`, call `begin` before forwarding. For
each returned read, fetch session time with a 5 second timeout and the unread
baseline in parallel. Call `mark` once with both results, or `.None` on failure.
Missing idle on a valid time object means read. A failed read cannot mark the
session viewed. Use nonnegative integer milliseconds. A start, deletion or
disconnect invalidates an outstanding read. Forward even if marking was skipped,
unless the request was destroyed. Call `close` on response close, or with
`finished=false` on abort. As in the web handler, pending is per session:
another compact refreshes the mark, and any failed close for that ID cancels
it. A close cannot cancel an execution already observed.

Apply `filter_active` to successful JSON after hidden IDs have been removed.
Pending expires on access after 30000 ms. A confirmed quiet turn lasts until
ordinary work, deletion, a terminal or a new execution. Publish `busy` before
forwarding the original event if `forward` is true. On `settled`, warn for
`failed`, schedule `session.view` if `view_idle` is present and release the
queue immediately even if the view write fails. The caller reports read and
write errors.
