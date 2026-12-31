# Git index writes

`apply(checkout, directory, op, body, run)` returns `ocrepo.Reply`. Map the
five POST operations to `Stage`, `Unstage`, `ApplyHunk`, `Revert`, `Commit`.
Pass the decoded JSON body and canonical authorized directory. Grant
`allow_ffi: true` for `ocgitindex` and `ocrepo`, declare `ffi: Ffi { symbols: [] }`
and provide `ocrepo.Native`. Include `ocknowledge` for `ocrepo`.

## Host contract

Authorize the entire checkout, including its configuration, filters, hooks,
signing programs, Git directories and linked pointers. A subdirectory is
a path hint, never a permission boundary. Git names use POSIX relative UTF-8
paths. Root-relative matches take precedence. Keep topology stable and
exclude external writers during an operation. Bind at admission, enqueue on
the shared `ocrepo.Writes` for `git_dir` and use the checkout from `Run`
after fresh authorization. Serialize commits with ref changes on `common_dir`.
For `afterIndexWrites=1` capture `barrier()` at read admission and wait for
`visible(fence)` before reading status. Invalidate cached status even on
failure. Release a queued ticket with `cancel`; call `finish` on a running
ticket only after all processes exit and the resulting state is known.

The synchronous callback receives `Command {root,args,input,temporary}`.
Use an authorized Git executable, cwd `root`, the exact argv without a shell,
and UTF-8 stdin including NULs. Preserve output bytes, trailing newlines and
exit status in `Output {code,out,err}`. Use the user's approved Git environment,
English diagnostics, no inherited Git pathspec, index, config injection or
repository overrides, no detached maintenance, no network or lazy fetch.
Bound and redact output before exposing errors. Require complete UTF-8 for
machine-readable results. Return `.None` on revocation, interruption, truncated
output or process failure. Stop and reap the process group first. Reconcile
HEAD, the index and the worktree on interruption before reporting or retrying.
The host owns timeouts, process lifecycle, HTTP and change notifications.

For `temporary` commands set `GIT_INDEX_FILE` to the same initially absent
path in a fresh private directory for this call only. Remove that directory
including any lock on every exit. Ordinary commands operate on the checkout
index. A commit with `files` and an explicit `stageFiles` array first stages
only the requested subset. It then builds a temporary index from HEAD and
replaces selected entries using NUL-delimited Git records. A failed hook
can leave requested additions staged. Unrelated entries never need restoring.
Unmerged selections are rejected before staging. Hooks that rewrite the index
and concurrent outside writers require separate reconciliation. Keep this
mode off for repositories where these assumptions do not hold.

On Linux without `/usr/bin/git`, the server also accepts a narrow local
commit through libgit2. It requires an existing branch, the repository's
own identity, no global configuration or project environment overrides,
and no commit hooks, signing configuration, conflicts or operation in
progress. With `files`, it stages changed working copies by literal name,
including untracked files and deletions. An explicit `stageFiles` array
limits this step to the listed selections. An empty array keeps the
checkout index byte-for-byte intact. The commit combines HEAD with the
selected index entries. A later failure can leave requested files staged.
`addAll`, directory selections and external clean filters are unsupported.
The server selects the engine before the first identity
lookup and never retries a failed command with another engine.

`ApplyHunk` compares the complete header and exactly one hunk against fresh
Git output before `apply --check` and `apply`. A different diff algorithm,
driver or path quoting can cause a stale rejection. Never fall back to adding
the file. The discard action only touches the working copy. A failed multi-step
revert can leave the file unstaged. The adapter does not recursively remove
files as a fallback for failed Git cleanup.
