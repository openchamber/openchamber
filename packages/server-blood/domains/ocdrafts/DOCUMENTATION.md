# New session drafts

`Store` owns local saves, reads and discards for `session-drafts.json` version 1
and uploaded bytes in `session-drafts/<draft id>/<attachment id>`. The editor
and drafts inside existing sessions belong to the client. A path attachment
is metadata. Reading a blob never opens that path.

Use one serialized owner per existing, private, case-sensitive data directory.
The host verifies its ancestors and excludes concurrent filesystem writers,
including account sync. Give each isolated runtime its own directory. `Profile`
matches the full-access TypeScript routes. `Project` requires an authorized
exact directory and nullable project id, including on replacement and discard.
Draft ids are unique across the profile. A later save replaces the full draft,
preserves creation time and moves it to the end. There is no client revision.
`Limit` rejects a new id at 200. Malformed snapshots block mutations.
Inputs must fit `std.json.Value`'s nesting limit and use Unicode scalar
strings. A lone escaped UTF-16 surrogate blocks the write because decoding
it to U+FFFD would change the next snapshot, even for an unrelated draft.

The host bounds the request at 40 MiB, passes the current time in milliseconds
and announces successful saves and effective discards. For list responses pass
the folder resolver result to `Draft.public_value`, otherwise pass `.None`.
After `Pending`, coalesce one account pull per draft and retry against disk.
Treat a second `Pending` as missing. Serve blobs with private, no-store caching
and validate the MIME value before using it as a header.

The account adapter owns remote revisions, imports, detached cleanup and
recovery of its own staged removals. Saves retain detached metadata.
`attachmentNotes` adds or updates notes about files too large to upload with
the draft and `removedAttachmentNotes` lists the ids a client removed. A save
that names neither keeps the stored notes, so an older client cannot clear
them. The newest 20 notes stay.
New bytes omit the optional stamp, which the TypeScript sync scan initializes
on its next read. The store prepares every upload before writes and restores
previous bytes on a failed commit. `Rollback` requires inspecting the profile
before retrying. Each host write replaces one file atomically. A process crash
between a byte replacement and metadata commit can leave a mixed snapshot.
