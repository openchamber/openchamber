# Extension registry

On Linux the ordinary host installs a self-contained panel and service from a
local directory, ZIP or HTTPS Git repository. The server stages `package.json`,
`index.html`, `service.mjs` and panel assets (JS, CSS, PNG, SVG, HTML and JSON)
into a fresh private directory. The owner checkpoint records the digest of
the validated installation and its sorted asset inventory. A restarted
server can restore consent only for those same bytes. An update checks the
source again, retains storage and folders and requires fresh approval. Keep
the old directory until the new checkpoint is durable. A lost acknowledgement
is not permission to delete the new one. The reviewed release catalog uses its
own pins and never falls back to the ordinary installer.

Run `bash integration/guest-launch/live.sh /absolute/path/to/server` from
`packages/server-blood` with the ordinary Linux build. The test serves a Git
repository over HTTPS in a private network, forces a failed registry rename
and restarts the server between installation, replacement and removal.
To exercise both catalogs, build with `bash integration/guest-launch/with-builtins.sh`
and pass `--builtins` after the resulting server path to `live.sh`. The private
mount namespace supplies a bundled panel. Its settings and storage identity
must survive updates and removal of the user-installed package.

Keep one `Registry.new()` per profile and restart it empty. Its bounded in-memory frame tickets are separate from persisted capability approvals and short-lived `ocaccess` URL tokens. Disabling an extension stops its service but leaves static files and frame minting available, as in the web host.

The host authenticates the owner before reading the registry. Use `Authority.Ui` for ordinary authorized API calls. Only `.File` also accepts `.Scoped(id)` after `ocaccess` verifies the guest URL token. Only `.GrantedFile` accepts a frame ticket without UI auth. Resolve that ticket with `resolve(grant, now)` before loading the guest. Never take the guest ID from the asset path on that route. Use host milliseconds throughout. For `.Frame` pass a fresh base64url string from 24 secure random bytes in `grant`, or `inline_frame` when both host and client opt in. Never persist or log `grant`.

Call `plan(request, guest)` under the registry lock. Populate `Guest` from a live SDK-validated installation, including `storageId` as `storage`, `hasGuestFrame`, Git origin availability, live grants, blocked capabilities and the current sorted URL schemes. Do not construct it from the request body. For `.Notify` verify a valid storage UUID and current installation membership under the write lock. `None` means a confirmed missing guest. A failed catalog read must return 500.

* Return `.Err(reply)` immediately. `.Frame` and `.Pending` have final JSON in `Command.body`. Set `Cache-Control: no-store` on frame answers.
* For `.Pending`, `.Keep`, `.Enabled`, `.Notify` and `.Folders` supply `settings` as a JSON projection of `disabledGuests`, `pendingSyncRemovals`, `guestFolders`, `notifyEnabledGuests` and `storageIds` from the same locked `extensions.json` snapshot. Supply an absolute POSIX home. Merge the returned top-level dictionary replacements atomically for writes, preserve unrelated keys and reread the public row. Pause stops the service. Folder rules only affect display.
* `.File` and `.GrantedFile` need the decoded relative path. Resolve it inside the current package and call `asset(cmd, current, canonical_root, canonical_file)` before serving a regular file. Reject `None` with 404. Use a root-confined read of that same file. Follow the SDK `guestFramePolicy` with `sandbox allow-scripts`, scoped package URL and only granted origins. Apply the web document style and HTML token transforms, SVG theme, `nosniff`, no-store and null-origin CORS. A frame ticket never becomes a query token.
* For other operations the command carries the requested SDK input. Use the existing package installer, Git update cache and checkout transaction, uninstall, capability approval and catalog adapters. They own archive extraction, manifest checks, host policy, scope and digest persistence, token cleanup and rollback. Validate full SDK schemas and recheck identity, grants and scope inside each commit. Upload bytes travel separately. Enforce the configured limit before and during reads. `octets` means the upload content type was accepted. Supply the parsed upload options as JSON, including `replace` and optional `folders`. Other JSON bodies are limited to 16 KiB.
* `finish(cmd, outcome)` turns a host result into a JSON reply and event. Pass public projections only. Use `Rejected` for safe web errors and `Failed` for unavailable operations. Only publish events after durable success. `Package` also invalidates the package revision, `Removed` includes cleanup, `Activated` and `Deactivated` notify role listeners. Each nonquiet event announces `openchamber:guests-changed`. Reload the catalog after a missed announcement.
