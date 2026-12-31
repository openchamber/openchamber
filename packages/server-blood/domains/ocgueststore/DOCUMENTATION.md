# Extension instance storage

The host authenticates the UI owner and limits the JSON body to 80 KiB for
`POST /api/guests/:id/storage`. Pass the original body to `apply`, with a
live SDK-validated `ocguest.Guest` and its enabled flag. Read those under the
same profile and extension lock as install, approval changes, disable and
uninstall. Hold it through the reply. Never accept grants from the body.
Use one writer per private, stable, canonical profile directory containing
`extensions.json`. Neither frame tickets nor guest asset tokens authorize
storage.

Only `guest-storage/<id>.json` belongs to this package. The `.pending`
sibling is disposable under the lock. A commit writes a fresh private file
and renames it after validation. On failure, inspect the current namespace
before retrying. Reads never repair corrupt files. Replace preserves data.
After successful unregister and service stop call `remove` only when
`preserveStorageId` is false. Surface a false result and retry cleanup before
reusing the ID. The host separately removes service data and plugin options.
Device storage belongs to the client. Storage operations publish no events.

The route follows the SDK schema's 128 code point key limit. JS key sorting
uses UTF-16. Unpaired surrogates and JSON exceeding the Blood decoder depth
limit fail closed to avoid rewriting distinct keys or losing values.
