# Session folders

`ocfolders` owns the local `sessions-directories.json` changes from
`packages/web/server/lib/session-folders`. Give it a verified private data
directory, a server timestamp in milliseconds and one serialized writer per
directory. It requests `std.sys.Fs`. It reads the file again before each
mutation and replaces it with `std.sys.write_text`. The final path must be
a regular file if present. The caller controls the ancestors and the write
queue, including the account adapter's retained scopes.

`parse` validates the entire change envelope before `apply`. The eight
operations are create, rename, delete, assign, unassign, forget-sessions,
forget-scopes and import. Scope keys and members are opaque, including
archive scopes and `worktree:` ids. Resolve permissions, paths and identity
before calling. `Snapshot.json` contains the local fields. `exists` and
`changed` are separate. Announce `updatedAt` after a successful change.
Account-bound machine reports, draft target resolution, notifications and
HTTP belong to the caller. Legacy machine reports in files are discarded.

The folder array gives the order. A membership move keeps the order of
unaffected members, and an already settled assignment keeps its position.
`from` protects each member independently. A missing parent on create puts
the new folder at the root. Import breaks a cycle at its first pending
folder. No PATCH operation reparents existing folders or reorders them.
Keep `folderOrder` for scopes whose folder id sequence did not change.
Deleting a subtree records its ids and the members that left their scope.
Explicit create and assign can restore them immediately. Device imports
must respect the 30-day removal records.

`read` requires a positive revision. `apply` can advance a missing revision
but refuses malformed data. Only `merge` accepts a validated legacy whole
copy to repair a malformed file. As in the original writer, legacy merges
preserve the incoming parent even if that copy already contains a cycle.
The pretty incoming legacy body and the compact changed PATCH result each
have a 4 MiB limit. Limit raw request bytes before parsing.

The native JSON reader accepts up to 128 nested containers including the
root. It rejects lone UTF-16 surrogate escapes, including in extension
fields, to avoid changing ids or data during a rewrite. A syntactically valid
file exceeding these limits also blocks legacy repair. Name matching uses
Blood's Unicode lowercase tables plus dotted I and contextual final sigma.
Sigma context handles common punctuation and combining marks U+0300 through
U+036F. Rare case-ignorable characters outside that set can differ from JS.
