# Local session move

Use `Dep { name: "ocmove", allow_ffi: true, caps: [.Env,.Fs,.Random] }` with
`ocrepo.Native` and the `octree` workspace member under `ocworktrees/lifecycle`.
Pass the fresh result of `occaller.admit` to `ocmove.apply(scope,call,run)`
and format the outcome with `occaller.finish`. Keep the control service's
folder and task naming wrappers. The input directory never selects the source.

The host verifies target ownership independently of caller identity, including
explicit session IDs. Bind `Scope.owner` to the principal, runtime, profile
and repository in the primary `tree` context. Set `session` to the permitted
target, `source` to the original bound checkout, `directory` to the original
canonical session directory. Keep that binding for recovery even after the
live location changes. Select `default_ref` like the web mover using local
branches and remote defaults. Pass verified skipped setup labels as `skipped`.
Reject unsupported setup, hydration, remote or contributor requirements before
entry. No command permission follows from a move.

Serialize the entire call with SESSION's location and metadata writers,
TREE's topology and checkout gates and all affected files. No concurrent
external writers or symlink changes may be possible. Recheck authority,
bindings, cancellation and ownership before each effect. Protect a private
`journal` file and its `.pending` sibling per operation. They contain file
contents. Bind retries to the original request and source. Block overlapping
moves while a record is incomplete. Keep completed receipts until retries
are retired. The host owns retention, notifications and startup reconciliation.
Never pass private context, journal names or callback output from a client.

`run` takes `octree.Command` and returns `Option<octree.Output>`. Use the
TREE contract for `git` and `setup`. Supply a fresh private temporary index
per invocation, preserve NUL and UTF-8 bytes exactly and reject truncated
output. Only allow a trusted local foreground Git runner without filters,
hooks, helpers, lazy fetch or background maintenance. Additional calls:

* `read [id]` returns code 200 and a full authorized SESSION read.
* `directory [sourceDirectory,sourceRoot]` at the new root returns code 0
  and the web `resolveStartDirectory` JSON after containment checks.
* `file [relativePath]` returns code 0 only for authorized regular files or
  absence under the root. Reject symlinks in any component, nested repositories,
  unsafe modes, non-round-tripping Git attributes, ignored files on disk and
  files exceeding local limits. Check source and destination independently.
* `carry [relativePath]` applies the patch in `input` at `root`. A second
  argument `--reverse` removes it from the source. The host builds the Git
  command and picks the permissions. Plain `git` calls only ever check patches.
* `carried [relativePath]` returns code 0 and an identity for the copy at the
  target, including device, inode and mode. Refuse links and unsafe modes.
* `relocate [id,expectedDirectory,newDirectory]` compares and moves under
  the session lock, preserving other fields. Code 200 acknowledges commit.
  A lost reply requires rereading the location before retry.

The destination stays registered on conflict. No source file is removed
before the session write and readback. A failed write may leave copies in
the target. Retrying verifies every patch and finishes cleanup only for
unchanged files. A third location, changed checkout or divergent patch
requires inspection. No generated name suffixes are used.
The journal handles process restart, without a power loss guarantee.

On POSIX the managed agent creates the worktree without a checkout and
populates its index before checking out files. The Git children that write
metadata add `0022` to the inherited umask. The checkout child inherits the
original mask so regular files and executables keep their usual modes.
An existing group or world writable carry path fails the ownership check.
That includes tracked files checked out under a mask that permits such writes.
MOVE never repairs them.

The child that applies a carry patch also adds `0022` and withholds every
group and other permission the source lacks. Git therefore creates the copy
with its final mode, before writing any content. A source with mode 0600 stays
0600 under every mask, and execute bits survive for the owner. A stricter
inherited mask still applies. No file is changed with chmod and the server's
own mask stays as it was. The Control route keeps the process mask.

The copy phase records progress in a private `.copies` sibling of the journal.
It names the claim, how many copies were started and the identity of each
finished one. A retry continues only when finished copies still match. The one
copy started without an identity is accepted if its patch matches and, for the
managed agent, its mode is no wider than the source. Any other file already
present, even with equal contents, is a conflict. The sibling is removed once
the journal reaches `relocate`.

The managed agent writes a private `.agent` sibling before asking Core to
relocate. It binds the caller, session creation and parent, claim, exact
relocate journal digest, carry destination fingerprint and sidebar plan.
After managed readiness the host holds the result and repository locks,
checks the actual Core location and inbox and calls `ocmove.recover` only
with that authenticated record. Recovery validates both checkouts and all
patches before cleanup. It cannot create, copy or relocate. The host checks
authority again at each reverse and before committing the recovered receipt
and `done` together. Only `done` can authorize later readers. Remove the
sibling after completion, including the sidebar update. A missing proof,
pending write or changed checkout requires inspection.

Before TREE creates anything, MOVE records the preview, owner, session,
source and a fresh random claim in the private journal. A successful TREE
setup callback seals that claim, the linked admin path and HEAD in
`openchamber-move` inside the verified linked Git admin directory before
TREE reports ready. Keep that directory trusted through recovery, including
the marker. It follows the lifetime of the worktree registration and must
never be copied to another registration. After a process interruption a
matching intent, marker, checkout and ready status permit resumption.
An identical path, branch and HEAD alone cannot prove ownership. Missing
or ambiguous evidence refuses the move. An interruption within TREE before
setup completes is subject to TREE's unknown-outcome policy. No setup is
replayed on an existing checkout.

Local POSIX UTF-8, ordinary unstaged tracked changes and untracked files
only. Each selected file needs the same base entry in both checkouts. No
three-way merge, staged changes, transfers across roots, external commands
or remote provisioning. Up to 256 carry entries and 8 MiB of patches.
Use the existing web handler before admission for unsupported projects.
