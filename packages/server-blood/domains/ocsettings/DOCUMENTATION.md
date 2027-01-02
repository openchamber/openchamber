# Isolated settings reader

Use one `ocsettings.Reader.new(directory)` per private profile and serialize
`reader.read(ocsettings.Options { surface: "web" })` calls. The dependency
needs `caps: [.Fs]`. Only `Snapshot.json` is the display response. Each
source has a separate status and last accepted document. Missing, blank,
invalid and unavailable files retain their own previous document. Until the
first valid v1 preferences document arrives the instance supplies legacy
profile values. An empty valid profile hides those values.

Base reads apply migrations in memory. A named surface reopens the stored
view after the TypeScript migration step. When either source is unreadable,
the migration cannot be published, so surface responses keep explicit
values and omit migration-only defaults. Normal response defaults still apply.

The launcher and caller own directory identity, trusted ancestors, permissions,
authorization and isolation from the project tree. Use an absolute POSIX path.
The reader opens each final component with `O_NOFOLLOW` and accepts only regular
files up to 16 MiB with at most 1024 nested JSON containers including the root.
The iterative document parser accepts unknown values beyond the generic
decoder's 128-container limit. No environment lookup or fallback to a user profile occurs.
Supply isolated `home` and `cwd` for lexical path expansion. The reader does
not probe project directories, infer projects from `lastDirectory`, or
resolve path aliases. It migrates values in memory only. Blank files stay
in place, so there is no `settingsFilesSetAside` notification.

`overview` and `outbound_proxy` come from the caller. The server sets `overview`
from `OPENCHAMBER_OVERVIEW_ENABLED` at launch. The proxy flag reports support
on GET, and the response keeps it false on mobile and VS Code while all surfaces
may save `outboundProxyUrl`. This projection targets the web test instance.
Desktop environment fields, policy overrides, credential management,
watching, preference seeding and general settings saves belong outside this reader. The
hostname parser follows WHATWG URL normalization; proxy addresses support
ASCII origins. Display settings never grant access.

After `read`, `reader.relay()` returns the relay choice, which the display
response omits, and the public half of a signing key left in `settings.json`.

A stored goal budget between 0 and 1 comes from an older VS Code extension.
The file stays valid, responses omit the value and a save ignores such an
update. A stored 0 or negative budget still makes the file invalid.

## Settings requests

Pass the parsed body through `usable_update(update, registered)` before any
other check of its fields. As on web, it leaves out unknown fields, device
settings and invalid values, so one bad field does not cost the user the rest
of the request. A repeated key keeps its last value. `save_failure` names the
inputs that make web throw after validation, so the route answers 500 without
writing. A new persisted setting has to be added to the profile or instance
list, otherwise the request succeeds without saving it.

## Legacy session mode writes

Use the same profile mutex as `occomposer.visibility` for every reader and
writer. The host provides `std.sys.Host` and `std.os.Libc` with
`ffi: Ffi { symbols: [] }`. Read `reader.permission_source(dev, inode)` using
the trusted profile identity. On `.None` stop. An absent file or policy yields
`.Some(.Null)`. Pass `.Some(expected)`'s value to `ocpermissions.Stored.load`.
Never use `Snapshot.json`: display filtering drops individual empty IDs, but
the runtime rejects the whole session map for an empty ID. Both skip `__proto__`.
Pass `reader.permission_patch(dev, inode, expected, pending, safety)`
that same identity and value, the exact `Stored.pending()`
string and the same verified safety switch. Never pass an HTTP request body.
The host verifies the active owner and routing state before committing.
Call `forget` only after a successful metadata migration or an authoritative
not-found. Only `true` permits `stored.persisted()`. On `false`, reload the
source and retry the operation against current state. A failed directory
sync or final verification can follow a successful rename.

The write takes the web `settings.json.lock` exclusively. Its owner also holds
`flock` on that file, so a file without an owner is removed at the next write.
`lock_settle` in `server/` removes those of a dead old server at start. Read and rename
use a pinned private POSIX directory and no-follow opens. A fresh read keeps
unrelated changes, including opaque JSON escapes and numbers. Only the policy
value changes. The replacement preserves uid, gid and mode bits, refusing
unsupported ownership, multiple hard links and special mode bits. POSIX ACLs
and extended attributes are outside this isolated profile contract. All
writers must cooperate: a process bypassing the mutex and lock can still
race the final comparison and rename. An interrupted writer may leave a
lock or temporary file in the disposable profile.

When changing the registry, check the scope, validation and response against
`packages/web/server/lib/settings`. Keep the projection explicit, including
nested records. Only presence flags represent the password and tunnel token.

Only the live owner of the managed tool host can save `agentControlToolEnabled`.
The server sets `Options.local_control` after checking the request. The value
is a boolean on this instance and never travels with synced preferences.
