# Git repository scope and identity

Use `Dep { name: "ocrepo", allow_ffi: true }`, `ffi: Ffi { symbols: [] }`
and `provide { ocrepo.Native }`. The package needs `ocknowledge` for ECMAScript
whitespace, POSIX and thread-enabled libgit2. Each request owns its handles.
The package starts no process and contacts no remote.

## Mutation ownership

Authorize the caller and canonical directory before binding a checkout. The
host must trust the Git administration paths, their pointers, configuration
and includes. `bind(root)` accepts only a checkout root. It captures the
filesystem identity of the root, Git directory and common directory.
Failure is ambiguous. Use `Context.checkout = .None` only for confirmed
non-repositories on Validate and Canonicalize. A lookup failure needs an
error. Pass the original Checkout through the queue and call `current` again
at the write boundary. A pathname alone cannot identify a queued target.
These checks assume exclusive control over topology during the final write.

Serialize `Writes` per `git_dir` across consumers. Call `enqueue` at admission
and `begin(ticket, freshly_authorized_root)` before writing. Wait retries the
same ticket. Reject cannot write. Only Run carries the authorized checkout.
Cancel a waiting ticket on revocation. A running ticket cannot be cancelled
by the queue. Its owner must interrupt the process group, reap it, reconcile
any partial change and call `finish` on success or failure. For
`afterIndexWrites=1` capture `barrier()` on arrival and take the snapshot
once `visible(fence)` is true. Later tickets do not extend that wait.
Keep the queue until every waiter has left. Use a separate shared lock per
`common_dir` for refs and local configuration across linked checkouts.

## Request contract

`apply(context, operation)` returns a JSON body and status for the ten REPO
operations. The adapter owns service-user authorization, request decoding,
directory access, backfill before List, no-store on List and notifications
after durable profile changes. A Git identity grants no service permissions.
Supply canonical paths, including Validate's root, resolved independently
of checkout authorization. `worktree_root` is the project setting or the
host's data-directory fallback by project ID. Empty means unavailable.
`global_config` is the resolved global Git config file. A missing file has
no identity. Global reads and explicit local reads ignore included keys.
libgit2 still parses included files and malformed configuration can fail.
Local changes use a config transaction. Selecting global clears the five
local identity and signing keys. No selection writes the global file.

`project_id(checkout)` rechecks the binding and reads the common directory's
`opencode` file. A missing or blank value selects the least reachable root
commit ID across refs and worktree heads, stopping at shallow boundaries.
This lookup never populates the cache. Treat `.None` as unavailable, including
an empty history, stale binding, unreadable history or unsafe path component.
The cache must be a regular UTF-8 file of at most 64 KiB. Shallow metadata
is limited to 16 MiB and SHA-1 IDs.

Use existing trusted private profile directories. Set `legacy_dir` to empty
when absent. The store uses the web lock filename and a 2 second wait,
validates up to 256 profiles and 16 MiB, preserves private fields on update,
and replaces the file with mode 0600. A failed directory sync can follow
rename. Reread before retrying. Stale lock recovery recognizes the web
owner record and released marker. A stale reclaim guard requires manual
cleanup after stopping writers. Keep the profile directory stable throughout
the operation. The host owns change subscriptions and sync.
