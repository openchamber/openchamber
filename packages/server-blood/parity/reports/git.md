# git: old server at ee5b826bb2 against `blood`

| Run | Compared | Left |
|---|---|---|
| `scenes/run.ts`, all scenes | 1701 requests at all 101 addresses: status, headers, body, repository, state files, events, calls to OpenCode | 0 |
| `daily.sh git` on the merged branch | 3262 requests, 3402 comparisons, 8 shares at once, about 2 minutes | 0, no accepted differences |
| `daily.sh git` on a second machine with Git 2.55 | 3175 requests, 3299 comparisons | 0. The 26 scenes of `cases/git.version.txt` repeat Git's own words and are left out there |

Old against old showed no difference in the scenes. The full run was made before the last merge with the shared branch. Each scene has its own repository and local remotes, nothing was asked outside the machine.

Broken requests (`--derived`): the scenes that differed were fixed or played again. What still differs there is only random: the old server invents a worktree name when a request has none, and both servers keep their records under that name.

Roles: the owner's session, nobody, a paired device and another machine.

Deliberate faults: the daily check caught lost deleted lines, deletion of an unmerged branch, a lost stash index and a forgotten subfolder. The fifth fault of `mutants.tsv`, `git_relative_folder_refused`, is the difference the check itself found before it was fixed.

| Address | Requests | Result | Note |
|---|---|---|---|
| `POST /api/git/apply-hunk` | 14 | same |  |
| `GET /api/git/blame` | 17 | same |  |
| `GET /api/git/branch-base` | 7 | same |  |
| `POST /api/git/branch-push-status` | 9 | same |  |
| `DELETE /api/git/branches` | 16 | same |  |
| `GET /api/git/branches` | 28 | same |  |
| `POST /api/git/branches` | 15 | same |  |
| `PUT /api/git/branches/rename` | 13 | same |  |
| `POST /api/git/canonicalize-worktree-state` | 8 | same |  |
| `POST /api/git/change-id` | 9 | same |  |
| `GET /api/git/check` | 5 | same |  |
| `POST /api/git/checkout` | 13 | same |  |
| `POST /api/git/checkout-commit` | 6 | same |  |
| `POST /api/git/cherry-pick` | 6 | same |  |
| `POST /api/git/commit` | 22 | same |  |
| `GET /api/git/commit-diff` | 1 | same |  |
| `GET /api/git/commit-file-diff` | 4 | same |  |
| `GET /api/git/commit-files` | 3 | same |  |
| `POST /api/git/commit-summaries` | 4 | same |  |
| `GET /api/git/conflict-details` | 19 | same |  |
| `GET /api/git/contributor-destinations` | 6 | same |  |
| `POST /api/git/contributor-destinations` | 15 | same |  |
| `GET /api/git/current-identity` | 15 | same |  |
| `GET /api/git/diff` | 36 | same |  |
| `POST /api/git/diffs` | 8 | same |  |
| `POST /api/git/fetch` | 3 | same | the old server only refuses here too |
| `GET /api/git/file-diff` | 22 | same |  |
| `GET /api/git/global-identity` | 2 | same |  |
| `GET /api/git/has-local-identity` | 13 | same |  |
| `GET /api/git/identities` | 4 | same |  |
| `POST /api/git/identities` | 11 | same |  |
| `DELETE /api/git/identities/{}` | 2 | same |  |
| `PUT /api/git/identities/{}` | 4 | same |  |
| `POST /api/git/integrate/abort` | 4 | same |  |
| `POST /api/git/integrate/cherry-pick-status` | 4 | same |  |
| `POST /api/git/integrate/conflict-details` | 4 | same |  |
| `POST /api/git/integrate/conflicts` | 7 | same |  |
| `POST /api/git/integrate/continue` | 6 | same |  |
| `POST /api/git/integrate/plan` | 9 | same |  |
| `POST /api/git/integrate/run` | 13 | same |  |
| `GET /api/git/log` | 43 | same |  |
| `POST /api/git/managed-ssh-credentials` | 23 | same |  |
| `POST /api/git/merge` | 7 | same |  |
| `POST /api/git/merge/abort` | 3 | same |  |
| `POST /api/git/merge/continue` | 4 | same |  |
| `POST /api/git/network-operations` | 192 | same |  |
| `GET /api/git/network-operations/{}` | 91 | same |  |
| `POST /api/git/network-operations/{}/cancel` | 18 | same |  |
| `POST /api/git/network-operations/{}/execute` | 120 | same |  |
| `GET /api/git/primary-root` | 10 | same |  |
| `POST /api/git/project-worktrees` | 12 | same |  |
| `POST /api/git/projects` | 7 | same |  |
| `POST /api/git/pull` | 3 | same | the old server only refuses here too |
| `POST /api/git/push` | 4 | same | the old server only refuses here too |
| `GET /api/git/range-diff` | 7 | same |  |
| `GET /api/git/range-file-versions` | 11 | same |  |
| `GET /api/git/range-files` | 11 | same |  |
| `POST /api/git/rebase` | 7 | same |  |
| `POST /api/git/rebase/abort` | 3 | same |  |
| `POST /api/git/rebase/continue` | 4 | same |  |
| `POST /api/git/refresh-remote-ref` | 23 | same |  |
| `DELETE /api/git/remote-branches` | 3 | same | the old server only refuses here too |
| `GET /api/git/remote-url` | 5 | same |  |
| `DELETE /api/git/remotes` | 7 | same |  |
| `GET /api/git/remotes` | 9 | same |  |
| `POST /api/git/repository-credential` | 8 | same |  |
| `POST /api/git/reset-to-commit` | 11 | same |  |
| `POST /api/git/revert` | 20 | same |  |
| `POST /api/git/revert-commit` | 6 | same |  |
| `POST /api/git/set-identity` | 7 | same |  |
| `POST /api/git/stage` | 14 | same |  |
| `POST /api/git/stash` | 10 | same |  |
| `POST /api/git/stash/apply` | 7 | same |  |
| `POST /api/git/stash/drop` | 8 | same |  |
| `POST /api/git/stash/pop` | 10 | same |  |
| `GET /api/git/stashes` | 20 | same |  |
| `POST /api/git/stashes/file-counts` | 3 | same |  |
| `GET /api/git/status` | 102 | same |  |
| `POST /api/git/status/batch` | 3 | same |  |
| `GET /api/git/toplevel` | 10 | same |  |
| `POST /api/git/unstage` | 11 | same |  |
| `POST /api/git/validate-directory` | 6 | same |  |
| `GET /api/git/worktree-type` | 12 | same |  |
| `DELETE /api/git/worktrees` | 7 | same |  |
| `GET /api/git/worktrees` | 34 | same |  |
| `POST /api/git/worktrees` | 39 | same |  |
| `DELETE /api/git/worktrees/archives` | 7 | same |  |
| `GET /api/git/worktrees/archives` | 7 | same |  |
| `POST /api/git/worktrees/archives` | 15 | same |  |
| `POST /api/git/worktrees/archives/restore` | 2 | same |  |
| `GET /api/git/worktrees/bootstrap-status` | 172 | same |  |
| `DELETE /api/git/worktrees/checked` | 18 | same |  |
| `GET /api/git/worktrees/checkout-trust` | 4 | same |  |
| `POST /api/git/worktrees/checkout-trust` | 7 | same |  |
| `PUT /api/git/worktrees/pin` | 9 | same |  |
| `POST /api/git/worktrees/preview` | 7 | same |  |
| `POST /api/git/worktrees/snapshot` | 5 | same |  |
| `GET /api/git/worktrees/submodule-work` | 10 | same |  |
| `POST /api/git/worktrees/teardown` | 6 | same |  |
| `PUT /api/git/worktrees/title` | 13 | same |  |
| `POST /api/git/worktrees/validate` | 37 | same |  |

## Only in the live run

The daily check plays requests one by one, in memory and without OpenCode or an HTTP remote. Left to the live scenes: clones, fetches and pushes over HTTP, keys of a device or another machine, event streams, `PATCH` on Git addresses, which goes on to OpenCode, and the release of chats after an integration.

## Not compared

- The transfer of LFS files: `git-lfs` is not on the machine.
- A worktree made from a real pull request, and any real server on the network.
- Some limits of blame on size and encoding.
- Sessions, schedules and previews in worktrees of a bare repository or of one with a separate Git folder.

## Small things left

- A key written on the line of its section header (`[remote "origin"] url = …`) is written twice by libgit2 when an identity is set or cleared. Git itself never writes a file that way.
- Messages about a damaged index, the worktree list of a folder that is itself a `.git` folder, `commit-files?hash=HEAD` in a bare repository and `primary-root` of a folder inside `.git` can differ.
- Importing an SSH key with a passphrase needs OpenCode, which keeps the phrase. In the first second after a start, before OpenCode answers, both servers have nowhere to put it and ours answers 500. The app then says "Something went wrong with SSH keys. Try again." and the same import passes once OpenCode runs (run on 2027-01-01 with OpenCode 2.7.0). The server log names the reason.
