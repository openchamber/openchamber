# kit: keep what a running call reported when a page read is behind

## Title

kit: a page read must not take back a running call's progress

## Body

`session.tool.progress` reaches the stream only: the stored message of a running call has no metadata until the call ends. A page read that lands after the progress event replaced the call with that emptier copy, and a page read before the call started set it back to pending. A client then lost the ID of the shell it waits for, so it could not offer to stop it.

`Transcript::merge_from` now keeps the metadata a running call has reported when the fetched running copy has none, and keeps a running call over a pending copy. OpenChamber's React app merges the same way (`mergeMaterializedPart` in `packages/ui/src/sync/materialization.ts`).

`a_page_read_keeps_what_a_running_command_reported` in `ext/openchamber-native/src/sync/live.rs` covers it.
