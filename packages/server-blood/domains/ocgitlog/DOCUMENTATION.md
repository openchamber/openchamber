# Git history and commit details

The caller supplies the authorized canonical worktree root and, for requests
from a subdirectory, its canonical `directory`. Trust includes the shared Git
metadata for linked worktrees and local Git configuration. Use a worker with
isolated Git configuration. The calls are synchronous. Each opens a fresh
libgit2 reader and closes it before returning. The FFI cursors are internal
to the four domain functions.

`Native` can be provided to `http.WorkerHandler` with a threaded libgit2.
`open` refuses libraries without `GIT_FEATURE_THREADS`. Repository, revision
walk, current object, patch, output buffers and error codes stay on the
calling worker. Never export a cursor to another worker. Each successful
libgit2 initialization is paired with shutdown after freeing all handles.
The library synchronizes its process reference count. Keep the environment
and global library options stable while workers run. The only shared reader
address is an immutable failure sentinel. Blood traps on a null pointer
returned by an extern before the caller can check it.

Use `Dep { name: "ocgitlog", allow_ffi: true }`, `ffi: Ffi { symbols: [] }` and
`provide { ocgitlog.Native }`. The build needs libgit2 headers and `-lgit2`.
`log` returns the page, with `total` counting that page only. The UI grows
`maxCount` to load more. `all` ignores range and file, uses a topological
walk, and omits the body text. It reads detached HEADs from the shared Git
directory and its `worktrees` entries without opening sibling worktrees.
Only the current checkout contributes a HEAD label. UTC appears as `+0000`
in `all`. Regular history writes it as the installed Git does: `Z` since 2.45
(`zulu`), `+00:00` before. A comparison names only the changed files to
libgit2, which otherwise walks both trees in full. The branch list itself belongs to `ocgit`.
`commit_files` uses `Files.json()` to omit absent `previousPath`. Encode
`Log`, `Content` and `Diff` with `std.json.encode`.

The adapter owns the query checks in `git/routes.ts:1916-2005`, including
the 7 to 40 hex digits for `commit-file-diff`. Map `RevisionNotFound(to)` to
404 with code `revision_not_found` and message `Revision '<to>' not found`.
The other errors use 500: `InvalidHash` means `A commit hash is required`,
`InvalidPath` means `Invalid file path`, `PathNotFound(path)` means
`Path not found in working tree, index, or HEAD: <path>`. `Read` and `Limit`
use the route fallback. Like the web reader, treat blobs above 20 MiB for
text and 50 MiB for media as a failed read of that side. The adapter needs
to budget the full response separately.

Git and libgit2 may differ in rename scoring, patch formatting, equal-time
ordering, and complex path simplification across merges. The reader expects
SHA-1 repositories and decodes text as UTF-8. It does not evaluate mailmaps or external diff
drivers. History skips merge stats. Details compare against the first parent.
When an absent path contains brackets, Git 2.55 can interpret it as a glob
and return the current HEAD's commit message for that side. Read literal tree
entries and keep missing sides empty as documented by the web service.
