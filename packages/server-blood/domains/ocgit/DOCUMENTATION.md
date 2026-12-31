# Git reads

The HTTP worker authenticates the request and passes the authorized, canonical
worktree root to `status`, `check`, `toplevel` and `branches`. For a subdirectory
the caller supplies the nearest authorized worktree and passes the canonical
directory as the second argument of `toplevel`. A non-repository uses its own
directory as the root. A linked checkout keeps its index, HEAD and operation
files in `git_dir` and shares objects, configuration and branch refs through
`common_dir`. The caller must trust the checkout and its Git metadata, including
these pointers. This is not a filesystem sandbox.

`parse_batch` checks the 200-entry limit before trimming and deduplicating
directories. On failure return `invalid_batch()`. Authorize each resulting
directory independently. `batch_entry` echoes the key and reads only the
canonical path in `Access.Root`. Pass `Access.Denied` with the caller's error
and optional code to emit a failure without filesystem access. Each result
includes its final newline. The HTTP owner streams `application/x-ndjson`
with `Cache-Control: no-store, no-transform` and `X-Accel-Buffering: no`,
handles disconnects and backpressure, observes topology and waits for pending
index writes when requested.

`branches` uses cached refs. For `remote=live`, the caller supplies
`branches_live` with a map of configured remote names to short branch names
in lookup completion order.
Use `None` for unreachable remotes to retain cached branches. The live list
changes `all` only. Fetching and caching remote heads belong to the network
owner. Branch labels use local `core.abbrev` or seven hex digits by default.
Longer unique abbreviations, custom sorting, unusual commit subjects and
detached names derived from tags or reflogs may differ from Git.

The read is synchronous with no shared state, subprocesses or index writes.
`pkg/git` combines entries by path, so `git rm --cached` needs a separate staged
deletion in front of the untracked entry. Exact blob moves carry `previousPath`.
The light response omits `diffStats` and unpublished-branch inference. Full reads
compare HEAD to index and index to disk separately. A failed index read returns
`GIT_REPOSITORY_UNREADABLE`, never a clean status. So does a folder without a
working tree: a bare clone, a project whose `.git` is bare, or a `.git` folder.
`check` still answers that it is a repository, and its linked worktrees read
normally.

The reader supports ordinary local branch configuration. It does not evaluate
config includes, custom refspecs, clean filters or Git's similarity heuristics
for edited renames. Dirty submodule detection and complex stacked-branch base
selection can differ from Git. The library rejects split and sparse indexes.
The 1000-file directory cutoff limits the response after the library's scan.
Concurrent external writes may change the index between status and stats reads.
