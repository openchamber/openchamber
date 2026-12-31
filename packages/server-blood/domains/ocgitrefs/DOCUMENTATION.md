# Local Git writes and conflict recovery

Use `Dep { name: "ocgitrefs", allow_ffi: true, caps: [.Fs] }`, the same
`ocrepo` dependency as INDEX, `ffi: Ffi { symbols: [] }` and
`provide { std.sys.Host, ocrepo.Native, ocgitrefs.Locks }`. Include
`transaction.c` and link libgit2.

## Host contract

`directory(op, query, body)` returns an untrusted path. Resolve access and
the canonical checkout separately. Supply the verified `Context.checkout`
and canonical `Context.directory`. Integration requests use canonical paths
in the body too. Hold the common-directory mutex and `ocrepo.Writes` tickets
for every involved checkout through `apply(ctx, op, body, run)` and final
reconciliation. Follow the barrier and cancellation rules in `ocrepo`.
The host must control topology, Git administration files and config during
the operation. Reject untrusted repositories, includes, filters and hooks.

`run` synchronously runs Git in `Command.root`, with `args` as argv and
`input` as stdin. For a nonempty `author` set GIT_AUTHOR_NAME,
GIT_AUTHOR_EMAIL and GIT_AUTHOR_DATE from the three entries for that command.
Pass full stdout and stderr including newlines, and the actual exit code.
Use bounded capture, an isolated environment, GIT_NO_REPLACE_OBJECTS=1,
GIT_EDITOR=: and no prompts, network, automatic maintenance or detached
processes. Return `.None` on interruption, truncation or spawn failure.
Stop and reap before returning. A failure can follow a successful mutation.
Read actual state before any retry. The host owns notifications including
topology, branch rewrite and status refresh. Supply `now_iso` for the
default stash label. Pop and Drop hold a libgit2 ref transaction across
the list recheck and optional apply. A failed apply preserves the stash.

## Integration lifetime

Use a private `journal` file per owner and common Git directory. Reserve
its `.pending` sibling. Never accept this path or a stored record from
the client. Run needs a fresh absolute `scratch` path in an exclusively
owned directory. Keep it private until a conflict is returned. Resume
with a verified `temporary` checkout from the host registry and supply
`destination` when another checkout holds the target branch. A revision
and path from the request select a record. Only the server record supplies
commits or a target. `release_allowed` requires an exclusive session hold
and completed moves out of the scratch directory. Supply `sessions_moved`
and `sessions_directory` from those moves. Reconcile held sessions and
worktree registration in the host, including after process interruption.
Use the returned `state.revision` on every retry. A held checkout reports
`state.finish` with the saved outcome and moved count. A stale request
returns `changed` and cannot release it. An empty pick during a new Run
removes the private clean checkout without opening a conflict.
When an interrupted pick moved HEAD before its checkpoint, preserve the
checkout for manual reconciliation. Never retry by deleting the journal.

This local implementation allows one integration at a time per journal,
uses full commit IDs from Plan, and does not import web integration records.
An unresolved remote checkout requires NET to fetch first. Continue without
the matching active merge or rebase returns 409. Successful conflict-free
integration removes its private scratch checkout. On errors, check for a
retained journal or orphaned scratch before scheduling more work. Rename
and journal writes assume a local filesystem. Atomic rename protects
against process interruption, not disk failure or power loss.
