# Git branch comparisons

`range_diff`, `range_files` and `range_versions` compare `base...head` from their merge base. `branch_base` finds the branch another one was started from. `commit_summaries` and `linked` answer the remaining small reads. All take the authorized canonical checkout root. The caller handles authentication, the directory check and HTTP. Run them on a worker. `server/git_range.blood` serves them as routes 83 to 88 and mirrors `git/range-routes.ts`.

With `worktree` set, the right side is the checkout instead of the head commit. `head` must then name the checked-out branch. Its name and commit are pinned before reading and compared again afterwards. When the branch or a file moves during the read, as it does while an agent works, `range_diff` and `range_files` start over up to three times before reporting it. The checkout is overlaid on a private copy of the index, and its blobs go to an in-memory object backend. Nothing is written to the repository, its index or a temporary directory. Never write that index to disk: its objects do not exist there.

A list needs to know only that a file differs. When a file is unreadable, above 50 MiB or past the 160 MiB total, the list uses a stand-in for its content, so rename detection can miss it. A patch never shows a stand-in and fails with `Budget` instead. The JSON response of a patch may contain up to 160 MiB. `range_versions` serves raw bytes up to 50 MiB per side.

Automatic short names, the newest of several merge bases, the indentation heuristic and `-dirty` submodules follow Git, because libgit2 has its own defaults for them. A file with the `lfs` filter is compared by the pointer that `git lfs clean` would store, without starting git-lfs. The pointer is used only when the Git configuration defines `filter.lfs`.

## Differences from the web service

- A missing `refs/remotes/...` ref is not fetched. The caller gets the web message that asks to fetch it.
- External filter, text conversion and diff drivers never run, so a file with a filter other than `lfs` is compared by its raw content.
- `submodule.<name>.ignore=all` hides uncommitted changes in a submodule, but not a different commit.
- An unmerged path appears once and is compared by its content on disk.
- A link into `.git` is refused. The web service follows it.
- SHA-256 repositories are not supported.

`Native` requires a libgit2 with threads. Each reader belongs to one request. Blood copies the output before another call resets it. No reader or borrowed buffer may cross threads.
