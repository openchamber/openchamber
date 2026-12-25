# kit: keep how a run ended

Not for upstream: the kit's own apps draw nothing from it.

The kit turns the server's idle message, and the `session.execution.*` event before it, into a bare `NoticeKind::Idle`. The chat needs the outcome and the error: a failed or stopped run can leave its last step open, and a run that failed before its first step has no other place for its error.

`record_turn_end` keeps `{ role: "idle", outcome, error, created }` under the idle marker's id, next to the records of synthetic messages, and `synthetic_record` reads it. `src/sync/live.rs` closes the open step with it, and `src/chat/turn-failure.ts` shows it.
