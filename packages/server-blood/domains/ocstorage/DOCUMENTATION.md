# Legacy session metadata

`sessions-metadata.json` holds sessions waiting for migration. The contract comes
from `packages/web/server/lib/openchamber-sessions/session-metadata-store.ts`.
OpenCode owns current metadata. The caller handles patching, takeover callbacks,
OpenCode writes and any in-memory cache.

Use `Dep { name: "ocstorage", caps: [.Fs], allow_ffi: true }` and provide
`std.sys.Host`. Only the permission and symlink tests use `std.os.Libc`.
Pass an existing trusted private data directory. Serialize all mutations for
that directory under one owner, including across sessions. A concurrent writer
can replace a snapshot between read and rename.

`read` distinguishes missing, present (including `{}`), and corrupt data.
I/O failures propagate. The last path component must be a regular file.
IDs follow ECMAScript trim and `Object.entries` order before filtering for
object records. `Snapshot.entries` maps IDs to `Metadata`. Its `json` field
holds the validated object source, including escaped unpaired UTF-16 code
units that `std.json.Value` would replace. `std.json.encode(snapshot.entries)`
embeds these objects directly. An unpaired surrogate in a session ID cannot
be represented as a Blood string. This raises `IoError.Invalid` before any
write or quarantine to avoid merging distinct IDs. The file reader uses an
iterative JSON parser with the input length as the depth bound. For records
beyond the default 128 containers, the encoder validates with the same parser
to avoid emitting `null` for a valid object. Use `read` for these files, as
generic `std.json.decode` still has its own depth limit.

Inspect unexpected parse failures before calling `quarantine`,
which rechecks the file and moves it to `.corrupt-<milliseconds>` without
reusing an existing backup name. Reads alone never move data.

Call `forget` after the authoritative write succeeds. It rereads the file
and returns false for an absent ID. The last record moves with the original
file to `.migrated`. For remaining records the host `Fs.write` stages a sibling,
syncs and renames it, preserving existing permission bits. New files default to
0600 subject to umask. A failure before rename leaves the original intact.
After any error reread before retrying, since a sync error can follow rename.
Retry local cleanup separately from the already completed upstream write.
