# Session operations

`start(Input)` returns `.Done(Reply)` or `.Call { call, continuation }`. Complete each call once with `resume(continuation, reply)`. `Reply.body` is JSON except for empty successful write acknowledgements. Keep the continuation private to the request. Dropping it stops further calls. A dropped response to a mutation leaves its outcome unknown, so reread before retrying.

The adapter supplies `now` in Unix milliseconds, the verified directory, the target `id` and the authenticated calling session `caller` from `occaller`. `body` contains the JSON payload or control input. Do not copy the target to `caller`. Bind identity, machine, project and session to the request through completion. Resolve project scope before starting. Check authority, cancellation, directory and visibility for every target, including every batch member, again before writes. An ID in a call is data and must be encoded as a single path segment.

## Serialization and persistence

One host serializes mutations by runtime and session ID, across aliases and directories. Take the lock before the first read and keep it through commit and notification. All metadata writers must use this gate, including unread, links, work, permission changes and migrations. Archive, restore, move and conditional delete must also share it. A CAS compares the entire current metadata object. A second owner writing to OpenCode outside this gate can invalidate either a comparison or a deletion.

* `Read` returns a full session with `id`, `location.directory`, `time` and optional `metadata`. Apply legacy metadata and archive overlays, including explicit restoration. Refuse an incomplete archive overlay for deletion. Only map a confirmed `SessionNotFoundError` to 404. Pass transport errors separately, with sanitized error bodies.
* `Update` sends `{metadata}` to OpenCode in the verified directory. On success finish any prepared takeover, retire the migrated entry, then announce `openchamber:session-metadata` with `sessionID`, metadata and directory through the host event source. No notification on conflict or failed write.
* `Archive` sends `{archived}` for one ID. Stop shells after a successful archive, clear legacy overlays, and post the synthetic archive notification only when an overlay existed. Acknowledge after cleanup. The returned stamp is the caller's stamp, while OpenCode owns its actual archive time. The ordered `failedIds` belong to this response. The web service has no historical receipt store.
* `Remove` deletes only the checked target. Retire a legacy entry on confirmed removal. A failed operation is distinct from a missing session or one kept by the cutoff.

## Control reads

Use the unwrapped OpenCode record for `Read`, the unwrapped live `session.active` map for `active`, and the paged message envelope for `Messages`. `Status` expects `{active,waiting}`. `waiting` maps IDs to public waiting request arrays from the live permission, form and page sources. If `wait` was requested, the host enforces timeout and cancellation and returns the final live snapshot. `Messages` calls carry `limit` and optionally `order` or `cursor`. Return `{data,cursor?:{next}}`. Never infer status from the message history.

`List` expects `{data,active?,waiting?,chats?,leads?,reports?,parentID?}`. Collect the scoped pages in upstream order, with hidden and inaccessible records removed and overlays applied. A failure to read a page is an error. `chats` and `leads` map IDs to booleans. `reports` contains the public reports for `mine`, and `parentID` is the verified calling session's parent for `peers`. Omit `active` if unavailable. An empty map asserts that no session is active. For unscoped filtered searches across permitted directories pass `directory: ""`. Reject filters the host cannot supply.

`Work` takes `enabled`, `pinned_in_work`, `done_hint` from settings and `chat`, `pinned_tree` from the target directory. The web defaults for the first three are true, false and true. `in_work` and `listed_session` accept a full session. `listed_session` also takes the host's validated lead flag and emits the public projection without report or status. Hub status adds this projection in the adapter.

## Service calls

* `Create`, `Send` and `Fork` need the scoped dispatch service, including trust, selection, setup, inheritance, prompt queueing, restore and partial failure handling. Create uses `titleByUser: true`. Return the service receipt with `sessionId`, `directory`, `promptDispatched`, `dispatchedAsCommand`, and for existing sessions `action` and any `sourceSessionId`. Queue admission does not prove delivery.
* `Link` and `Unlink` request URL normalization only. Use the source-control and tracker registries to return `{entry,url,identifier,name}`. `entry` is the canonical link at the request time, or a lookup entry for unlink by URL. `url` is the lowercase absolute HTTP(S) URL without fragment or trailing slashes. For unlink by name omit `entry` and `url`. `name` preserves the input for diagnostics.
* `Extension` requires a validated guest operation. Check the installed extension ID, storage ID, frame and current grants. For frame requests verify the registered project, archived checkout mapping, pending moves and final location under the location gate. Return `{guestId,storageId,providerId,session,address,addresses}`. Supply a validated guest provider ID, the full session and canonical allowed URLs for the request and all stored entries in order, with null for invalid addresses. Reject missing proof. Never take this response from the requester.
