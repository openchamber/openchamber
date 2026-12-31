# Local worktree lifecycle

Register this folder as its own workspace member `octree`. Give it `.Env`,
`.Fs` and `allow_ffi: true`. It uses `ocrepo.Native` and the read-only
`ocworktrees` registry. The adapter passes the body and one `Operation`
to `apply`.

The host authorizes the canonical query checkout and any body `directory`
independently. Bind both with `ocrepo.bind` before waiting. Use the same
owner scope for the principal, profile, runtime and repository on admission
and dispatch. The host must authorize the entire repository, including Git
archive refs, and provide trusted administration files and configuration.
Archive refs are common to everyone with access to that repository.
`journal` is a private file per owner and common Git directory. Reserve its
`.pending` sibling. Never accept these paths, `generated` name suffixes,
checkout identities or provenance from the wire.

Hold the shared common-directory mutex and `ocrepo.Writes` tickets for
all affected checkouts. Protect candidate paths under the dedicated trusted
`worktree_root` from symlink substitution and concurrent creation. Require
exclusive control of topology and writers through archive and restore.
`release_allowed` requires this exclusion plus session holds, moves, service
disposal and cancellation of any running setup. Reauthorize at each effect.
Before removal, a detached HEAD runs `for-each-ref --contains HEAD` from the
other checkout and refuses if no ref keeps its commits.
For `deleteLocalBranch` the last command is `branch -D -- NAME`. A host may
serve it natively. A nonzero code reports a failed deletion after the
checkout is already gone.
Notify topology and status readers after reconciling actual changes, including
partial failures. Git's own unforced removal is the final clean-tree check.

For Control `work.name`, `name-owner` asks the host to recheck the session
directory, owner and live request before writing. It takes no Git arguments.
The host holds the common lock while libgit2 rechecks the linked checkout,
branch tip and title under config and ref locks. A generated branch needs
an exact marker, no configured tracking remote and no matching local remote
ref. No remote is queried. Worktree-specific config is unsupported.
Refs and config commit separately. If a write fails after commit starts,
inspect the actual branch and title before retrying.

`run` is synchronous. On cancellation stop and reap the process group, then
return `None`. Never let Git start background maintenance, fetch missing
objects, prompt, run hooks or access external filters. For `kind = git`,
pass `args` as argv and `input` as stdin in `root`. Capture bounded complete
stdout and exit code. For `temporary`, set `GIT_INDEX_FILE` to the same fresh
private temporary path throughout this request and delete it afterwards.
For `identity`, set both Git identities to OpenChamber and
`snapshot@openchamber.local`. For `setup`, the arguments are HEAD, the
requested start command and, for new checkouts, the start ref. The host
uses the start branch's upstream or the verified contributor source for
hydration. It verifies the checkout and runs approved setup only after
hydration succeeds. Code 0 means complete, 422 carries a public `errorCode`
and `hydration` result as JSON in `out`, and 501 means unsupported.
For `teardown`, run only an approved command.
An unavailable contributor store must block the operation. For `trust`,
the host must inspect again, check the exact digest, revision and HEAD and
execute via the audited managed checkout service. Return code 0 and an encoded
`ocrepo.Reply` or a refusal. `Inspection` contains display labels only.

The local creator returns the initial pending snapshot after completing its
synchronous setup attempt. A later Status reads the durable state. Unfinished
work after restart becomes `OUTCOME_UNKNOWN` and requires reconciliation.
Retry a failed local setup by checked removal and creation on the existing
branch. The journal is native only. It must not be shared with a web writer.
Archive refs use Git commits with the web subject and metadata. A second
parent retains staged bytes. Use fresh clean targets for restore. A failed
apply can leave changes on disk, so inspect before retry. A partial archive
retains the ref. Registry reads and Git writes do not form a transaction.

For `remote-check` and `remote-apply`, the native host requires an owner
request on the pinned primary checkout and the exact loopback Git URL
granted at launch. It verifies the local tracking ref through libgit2 and
skips tracking if the ref is missing. It never replaces a different remote
or tracking pair. After registration the host publishes config under
`config.lock` and updates the network owner's pin. A failed publication
leaves the registered checkout for inspection and skips setup.

The standalone server verifies the contributor head locally or fetches it
under the repository's network policy.
It builds a new local request from the verified provider response, defers
the ownership marker until provenance is durable and omits the setup command.
The lifecycle never accepts transfer completion from a caller.

Credentialed contributor transfers, LFS, custom create
commands, submodule archives, stale orphan cleanup and restoring the web
bootstrap database are outside local creation. Unsupported creation and
archives fail closed. Checked deletion does not force a clean submodule
checkout after Git refuses it.
