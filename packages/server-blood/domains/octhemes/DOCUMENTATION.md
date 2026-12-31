# Custom themes

`Store.new(profile)` takes the existing private, canonical, absolute OpenChamber
data directory. Use one store under one lock per profile. The host provides
`std.os.Libc` and `Dep { name: "octhemes", allow_ffi: true }`. The host also owns
authorization, directory watching and change notifications. Keep this route on
the host. Package archives, catalog requests, sync and binary asset delivery
have separate contracts.

Package export strips private metadata from JPEG, PNG and WebP backgrounds
before writing the ZIP. Keep colour profiles, animation and the display
orientation, rebuilding that tag alone. Fail export on an unreadable picture.
Local previews and sync still read the original file. Gallery preview and
submission run in the browser, which reads the current enterprise policy
before creating an encrypted handoff. Local export remains available.

The host transport checks every package download hop before connecting.
Allow HTTPS on openchamber.dev and only published install or download
package paths on api.openchamber.dev. Draft and handoff URLs are private.
The Open VSX catalog has its own allowlist.

`list()` and `save(body)` return JSON-encodable envelopes for GET and POST
`/api/config/themes`. Pass the entire parsed POST body. `delete(id)` matches the
metadata ID, never a request path. Both bool results mean success, with `true`
indicating removal. POST maps Invalid, Size, Conflict and Io to 400 `invalid`,
413 `size`, 409 `conflict` and 500 `save`. DELETE uses the same statuses with
`delete`. A failed directory listing returns Io. Missing themes yield an empty
list. Signal changes after save and successful removal.

`theme-runtime.ts` accepts hand-authored CSS and extra properties on disk.
The import path strips unknown fields and hashes the validated palette in Zod
property order before filtering empty tags and defaulting blank versions. The
formatted file including its final newline must fit 512 KiB. A retry succeeds
only for byte-identical contents. Files are staged exclusively with mode 0600,
synced and linked without replacement. A sync failure can follow publication
or removal. Reread before retrying. A crash can leave a hidden staging file.
If both links survive, reads recognize the same local inode under both names.

The last valid version is scoped to a filename in memory. An invalid edit can
fall back only after a successful listing. A missing file drops its cache entry.
An oversized file can retain its cached asset references but is never a
deletion target. Deletion rejects duplicate IDs and scans lowercase `.json`
suffixes as in the web runtime. The list also accepts uppercase suffixes and
keeps the first valid duplicate in directory order. Asset revisions always
come from local metadata. With a read failure, deletion of a separate matched
theme skips asset cleanup to avoid losing a shared file.

Every directory component and file open refuses symbolic links. External hard
links are excluded. Unlike the web runtime, a symbolic link to JSON cannot
contribute a theme, and slash, backslash, NUL or dot-path deletion IDs fail
validation. This assumes a private POSIX profile with no concurrent writer
replacing a file between its inspection and unlink. Blood requires UTF-8 names
and uses its standard JSON parser depth and Unicode handling. The content ID
assumes a parsed JSON object with unique keys, as produced by the web client.
