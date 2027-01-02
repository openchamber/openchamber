# Source control and trackers: old server at ee5b826bb2 against `blood`

GitHub, GitLab, Gitea, Forgejo, Gerrit, Git hosts and trackers of extensions, Linear, the shared addresses, chats and worktrees from a real pull request, and watching of pull requests. One stand-in plays every service. No real account or public service was used.

| Run | Compared | Left |
|---|---|---|
| GitHub, every scene | 1856 scenes | 0 |
| GitLab, every scene | 687 scenes | 0 |
| Gitea and Forgejo, every scene | 1724 scenes | 0 |
| Gerrit, every scene | 467 scenes | 0 |
| Linear, shared addresses | 299 and 199 scenes | 0 |
| Git hosts and trackers of extensions | 51 and 40 scenes | 0 |
| GitHub Enterprise: sign-in, lists, a comment, a merge | 10 scenes | 0 |
| A start with a saved watch and with accounts that have no Git profile | 2 scenes | 0 |
| Followed merges, worktrees of pull requests, watches | 17, 32 and 26 scenes | 0 |
| `daily.sh scm` at `8f0e2dfb38` | 6843 requests in 1613 scenes, 4 servers side by side, 6 minutes on a busy machine | 0, no accepted differences |
| Attached files | 26 scenes | 0 |
| The Source board after a turn | 9 scenes | 0 |
| The scenes added and changed since | 953 requests in 131 scenes | 0 |

Compared for every scene: status, headers and body, files on disk with their modes, requests to the service with their headers and bodies, calls to OpenCode and, where the scene says so, notifications. Roles: the owner's session, a phone, another machine and nobody.

When a service breaks in the middle of reads sent at the same time, how many of the other reads still go out is a race on both servers. Only such reads are let through, never a write.

Watches cover pull requests that leave the merge queue and merge requests of GitLab. A workflow that waits on a pull request goes through the same watch; `chat/scenes/workflows/runs.ts` plays it.

Three things the scenes hid at first, and what was behind them:

- The scenes of extensions compared two refusals, because neither server had taken the extension into use. With the permission given, Git hosts of extensions answered nothing in Blood. Now they do, and eight smaller differences are gone.
- The log of requests was emptied when a scene changed the answers of the service, so a broken write was compared by its answer only. All scenes of the five services were played again with the whole log. That found a PUT which became a GET after a redirect.
- The stand ran with a closed mask. With the usual one the records of Git work turned out to be readable for other users of the machine. They are closed now.

Files attached in GitHub and GitLab pass through as they come, whole, in part or broken off. Six files of 100 MB at once take the server from 136 MB to 250 MB at most, and it is back at about 150 MB afterwards. Held in memory, as before, they took 6.4 GB and left 3.6 GB behind. The old scene of a GitHub attachment was refused by both servers and proved nothing; `scenes/scm-uploads.ts` replaces it.

The Source board hears of a finished turn in a project and in a project kept for another computer alike. A turn without a folder is announced by neither server.

GitHub Enterprise was compared last. Every question to GraphQL went to `/apigraphql` there, so its merges were refused and lists came without their details. It is `/api/graphql` now.

The full runs of the five services, Linear and the shared addresses were repeated after the last fixes of the server. The runs of followed merges, worktrees and watches are older; the daily check plays recorded scenes of each again.

Deliberate faults (`mutants.tsv`, all in one build): a refused account that stays in use, a closed pull request nobody is told about, an extension that may write during a read, a file of tokens others can read, a wrong kind of authorization for Gitea and a wrong ending of a watch. The daily check catches all six.

## Not compared

- While watching: thirty minutes without an answer, and the delay before the worktree of a merged pull request is put away.
- A pull request worktree picked up again after a failure.
- `readChangeRequestHead`, `resolveChangeRequestSource` and `liveSummaries` of a Git host from an extension.
- `GET /api/integration/{}/connect/oauth/capabilities` is a mistake of the list: the source line serves `/api/source-control/<service>/capabilities`, which is compared.

## Known differences

- A service address with letters outside ASCII is not converted.
- A pull request number that is not a number asks the service for `pulls/0`, the old server for `pulls/x`. Both answers are errors.
- `expectedHeadSha: null` is a 409 instead of the text of a crash.
- A broken `tracker-accounts.json.v1.json` is emptied, not removed.

## Addresses

| Address | Requests | Result | Note |
|---|---|---|---|
| `DELETE /api/github/auth` | 1 | same |  |
| `GET /api/github/auth/accounts` | 4 | same |  |
| `POST /api/github/auth/activate` | 2 | same |  |
| `POST /api/github/auth/cli` | 2 | same |  |
| `POST /api/github/auth/complete` | 2 | same |  |
| `POST /api/github/auth/gh-cli` | 2 | same |  |
| `POST /api/github/auth/ssh-url` | 2 | same |  |
| `POST /api/github/auth/start` | 2 | same |  |
| `GET /api/github/auth/status` | 1 | same |  |
| `POST /api/github/auth/token` | 2 | same |  |
| `GET /api/github/issues/comments` | 1 | same |  |
| `GET /api/github/issues/get` | 1 | same |  |
| `GET /api/github/issues/list` | 1 | same |  |
| `GET /api/github/me` | 1 | same |  |
| `POST /api/github/pr/create` | 2 | same |  |
| `POST /api/github/pr/merge` | 2 | same |  |
| `POST /api/github/pr/ready` | 2 | same |  |
| `GET /api/github/pr/status` | 1 | same |  |
| `POST /api/github/pr/update` | 2 | same |  |
| `GET /api/github/pulls/context` | 1 | same |  |
| `GET /api/github/pulls/list` | 1 | same |  |
| `GET /api/github/repo/branches` | 1 | same |  |
| `GET /api/github/repo/upstream` | 1 | same |  |
| `DELETE /api/linear/auth` | 4 | same |  |
| `POST /api/linear/auth/activate` | 4 | same |  |
| `POST /api/linear/auth/start` | 13 | same |  |
| `GET /api/linear/auth/status` | 48 | same |  |
| `GET /api/linear/issues/get` | 23 | same |  |
| `GET /api/linear/issues/list` | 59 | same |  |
| `GET /api/linear/issues/states` | 30 | same |  |
| `POST /api/linear/issues/update` | 34 | same |  |
| `GET /api/linear/mapping` | 20 | same |  |
| `PUT /api/linear/mapping` | 19 | same |  |
| `GET /api/linear/preferences` | 3 | same |  |
| `PUT /api/linear/preferences` | 41 | same |  |
| `POST /api/linear/session-status` | 27 | same |  |
| `GET /api/pr-watch` | 23 | same |  |
| `DELETE /api/pr-watch/sessions/{}` | 18 | same |  |
| `GET /api/source-control/binding` | 78 | same |  |
| `POST /api/source-control/binding/auxiliary` | 12 | same |  |
| `POST /api/source-control/binding/provider` | 78 | same |  |
| `POST /api/source-control/binding/reset` | 5 | same |  |
| `POST /api/source-control/binding/transport` | 35 | same |  |
| `POST /api/source-control/binding/transport/remove` | 15 | same |  |
| `DELETE /api/source-control/forgejo/auth` | 6 | same |  |
| `GET /api/source-control/forgejo/auth/accounts` | 32 | same |  |
| `POST /api/source-control/forgejo/auth/activate` | 8 | same |  |
| `POST /api/source-control/forgejo/auth/cli` | 2 | same |  |
| `POST /api/source-control/forgejo/auth/complete` | 4 | same |  |
| `POST /api/source-control/forgejo/auth/ssh-url` | 10 | same |  |
| `POST /api/source-control/forgejo/auth/start` | 1 | same |  |
| `GET /api/source-control/forgejo/auth/status` | 30 | same |  |
| `POST /api/source-control/forgejo/auth/token` | 32 | same |  |
| `GET /api/source-control/forgejo/capabilities` | 24 | same |  |
| `POST /api/source-control/forgejo/discussions/answer` | 2 | same |  |
| `POST /api/source-control/forgejo/discussions/comment` | 6 | same |  |
| `POST /api/source-control/forgejo/discussions/comment/delete` | 2 | same |  |
| `POST /api/source-control/forgejo/discussions/comment/update` | 2 | same |  |
| `POST /api/source-control/forgejo/discussions/labels` | 2 | same |  |
| `POST /api/source-control/forgejo/discussions/state` | 2 | same |  |
| `POST /api/source-control/forgejo/discussions/update` | 2 | same |  |
| `POST /api/source-control/forgejo/issues/assignees` | 8 | same |  |
| `POST /api/source-control/forgejo/issues/comment` | 8 | same |  |
| `POST /api/source-control/forgejo/issues/comment/delete` | 4 | same |  |
| `POST /api/source-control/forgejo/issues/comment/update` | 8 | same |  |
| `GET /api/source-control/forgejo/issues/comments` | 2 | same |  |
| `GET /api/source-control/forgejo/issues/get` | 6 | same |  |
| `POST /api/source-control/forgejo/issues/labels` | 8 | same |  |
| `GET /api/source-control/forgejo/issues/list` | 4 | same |  |
| `POST /api/source-control/forgejo/issues/state` | 8 | same |  |
| `POST /api/source-control/forgejo/issues/update` | 4 | same |  |
| `GET /api/source-control/forgejo/me` | 1 | same |  |
| `POST /api/source-control/forgejo/pr/base` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/comment` | 25 | same |  |
| `POST /api/source-control/forgejo/pr/comment/delete` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/comment/update` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/create` | 19 | same |  |
| `POST /api/source-control/forgejo/pr/draft` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/labels` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/merge` | 24 | same |  |
| `POST /api/source-control/forgejo/pr/ready` | 8 | same |  |
| `POST /api/source-control/forgejo/pr/rebase` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/review` | 20 | same |  |
| `POST /api/source-control/forgejo/pr/review/comment` | 12 | same |  |
| `POST /api/source-control/forgejo/pr/review/comment/delete` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/review/comment/update` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/review/discard` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/review/dismiss` | 8 | same |  |
| `GET /api/source-control/forgejo/pr/review/state` | 2 | same |  |
| `POST /api/source-control/forgejo/pr/reviewers` | 12 | same |  |
| `POST /api/source-control/forgejo/pr/state` | 4 | same |  |
| `GET /api/source-control/forgejo/pr/status` | 6 | same |  |
| `POST /api/source-control/forgejo/pr/thread/reply` | 2 | same |  |
| `POST /api/source-control/forgejo/pr/thread/resolve` | 2 | same |  |
| `POST /api/source-control/forgejo/pr/thread/start` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/update` | 4 | same |  |
| `POST /api/source-control/forgejo/pr/update-branch` | 4 | same |  |
| `GET /api/source-control/forgejo/pulls/context` | 24 | same |  |
| `GET /api/source-control/forgejo/pulls/list` | 50 | same |  |
| `GET /api/source-control/forgejo/references` | 2 | same |  |
| `POST /api/source-control/forgejo/references/across` | 13 | same |  |
| `GET /api/source-control/forgejo/references/detail` | 2 | same |  |
| `GET /api/source-control/forgejo/references/labels` | 2 | same |  |
| `GET /api/source-control/forgejo/references/reviewers` | 6 | same |  |
| `GET /api/source-control/forgejo/references/status` | 2 | same |  |
| `GET /api/source-control/forgejo/repo/branches` | 4 | same |  |
| `GET /api/source-control/forgejo/repo/upstream` | 4 | same |  |
| `GET /api/source-control/forgejo/uploads/{}/{}` | 2 | same |  |
| `DELETE /api/source-control/gerrit/auth` | 6 | same |  |
| `GET /api/source-control/gerrit/auth/accounts` | 32 | same |  |
| `POST /api/source-control/gerrit/auth/activate` | 8 | same |  |
| `POST /api/source-control/gerrit/auth/cli` | 3 | same |  |
| `POST /api/source-control/gerrit/auth/complete` | 5 | same |  |
| `POST /api/source-control/gerrit/auth/ssh-url` | 10 | same |  |
| `POST /api/source-control/gerrit/auth/start` | 2 | same |  |
| `GET /api/source-control/gerrit/auth/status` | 30 | same |  |
| `POST /api/source-control/gerrit/auth/token` | 32 | same |  |
| `GET /api/source-control/gerrit/capabilities` | 24 | same |  |
| `POST /api/source-control/gerrit/discussions/answer` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/comment` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/comment/delete` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/comment/update` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/labels` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/state` | 1 | same |  |
| `POST /api/source-control/gerrit/discussions/update` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/assignees` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/comment` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/comment/delete` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/comment/update` | 1 | same |  |
| `GET /api/source-control/gerrit/issues/comments` | 1 | same |  |
| `GET /api/source-control/gerrit/issues/get` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/labels` | 1 | same |  |
| `GET /api/source-control/gerrit/issues/list` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/state` | 1 | same |  |
| `POST /api/source-control/gerrit/issues/update` | 1 | same |  |
| `GET /api/source-control/gerrit/me` | 2 | same |  |
| `POST /api/source-control/gerrit/pr/base` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/comment` | 63 | same |  |
| `POST /api/source-control/gerrit/pr/comment/delete` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/comment/update` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/create` | 4 | same |  |
| `POST /api/source-control/gerrit/pr/draft` | 38 | same |  |
| `POST /api/source-control/gerrit/pr/labels` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/merge` | 62 | same |  |
| `POST /api/source-control/gerrit/pr/ready` | 38 | same |  |
| `POST /api/source-control/gerrit/pr/rebase` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/review` | 58 | same |  |
| `POST /api/source-control/gerrit/pr/review/comment` | 46 | same |  |
| `POST /api/source-control/gerrit/pr/review/comment/delete` | 38 | same |  |
| `POST /api/source-control/gerrit/pr/review/comment/update` | 38 | same |  |
| `POST /api/source-control/gerrit/pr/review/discard` | 4 | same |  |
| `POST /api/source-control/gerrit/pr/review/dismiss` | 1 | same |  |
| `GET /api/source-control/gerrit/pr/review/state` | 28 | same |  |
| `POST /api/source-control/gerrit/pr/reviewers` | 76 | same |  |
| `POST /api/source-control/gerrit/pr/state` | 72 | same |  |
| `GET /api/source-control/gerrit/pr/status` | 66 | same |  |
| `POST /api/source-control/gerrit/pr/thread/reply` | 12 | same |  |
| `POST /api/source-control/gerrit/pr/thread/resolve` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/thread/start` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/update` | 1 | same |  |
| `POST /api/source-control/gerrit/pr/update-branch` | 1 | same |  |
| `GET /api/source-control/gerrit/pulls/context` | 182 | same |  |
| `GET /api/source-control/gerrit/pulls/list` | 60 | same |  |
| `GET /api/source-control/gerrit/references` | 1 | same |  |
| `POST /api/source-control/gerrit/references/across` | 1 | same |  |
| `GET /api/source-control/gerrit/references/detail` | 1 | same |  |
| `GET /api/source-control/gerrit/references/labels` | 1 | same |  |
| `GET /api/source-control/gerrit/references/reviewers` | 10 | same |  |
| `GET /api/source-control/gerrit/references/status` | 1 | same |  |
| `GET /api/source-control/gerrit/repo/branches` | 30 | same |  |
| `GET /api/source-control/gerrit/repo/upstream` | 4 | same |  |
| `GET /api/source-control/gerrit/uploads/{}/{}` | 1 | same |  |
| `DELETE /api/source-control/gitea/auth` | 6 | same |  |
| `GET /api/source-control/gitea/auth/accounts` | 32 | same |  |
| `POST /api/source-control/gitea/auth/activate` | 8 | same |  |
| `POST /api/source-control/gitea/auth/cli` | 2 | same |  |
| `POST /api/source-control/gitea/auth/complete` | 4 | same |  |
| `POST /api/source-control/gitea/auth/ssh-url` | 10 | same |  |
| `POST /api/source-control/gitea/auth/start` | 1 | same |  |
| `GET /api/source-control/gitea/auth/status` | 30 | same |  |
| `POST /api/source-control/gitea/auth/token` | 32 | same |  |
| `GET /api/source-control/gitea/capabilities` | 24 | same |  |
| `POST /api/source-control/gitea/discussions/answer` | 2 | same |  |
| `POST /api/source-control/gitea/discussions/comment` | 6 | same |  |
| `POST /api/source-control/gitea/discussions/comment/delete` | 2 | same |  |
| `POST /api/source-control/gitea/discussions/comment/update` | 2 | same |  |
| `POST /api/source-control/gitea/discussions/labels` | 2 | same |  |
| `POST /api/source-control/gitea/discussions/state` | 2 | same |  |
| `POST /api/source-control/gitea/discussions/update` | 2 | same |  |
| `POST /api/source-control/gitea/issues/assignees` | 188 | same |  |
| `POST /api/source-control/gitea/issues/comment` | 8 | same |  |
| `POST /api/source-control/gitea/issues/comment/delete` | 94 | same |  |
| `POST /api/source-control/gitea/issues/comment/update` | 98 | same |  |
| `GET /api/source-control/gitea/issues/comments` | 32 | same |  |
| `GET /api/source-control/gitea/issues/get` | 66 | same |  |
| `POST /api/source-control/gitea/issues/labels` | 8 | same |  |
| `GET /api/source-control/gitea/issues/list` | 14 | same |  |
| `POST /api/source-control/gitea/issues/state` | 8 | same |  |
| `POST /api/source-control/gitea/issues/update` | 184 | same |  |
| `GET /api/source-control/gitea/me` | 1 | same |  |
| `POST /api/source-control/gitea/pr/base` | 154 | same |  |
| `POST /api/source-control/gitea/pr/comment` | 85 | same |  |
| `POST /api/source-control/gitea/pr/comment/delete` | 4 | same |  |
| `POST /api/source-control/gitea/pr/comment/update` | 4 | same |  |
| `POST /api/source-control/gitea/pr/create` | 379 | same |  |
| `POST /api/source-control/gitea/pr/draft` | 94 | same |  |
| `POST /api/source-control/gitea/pr/labels` | 94 | same |  |
| `POST /api/source-control/gitea/pr/merge` | 114 | same |  |
| `POST /api/source-control/gitea/pr/ready` | 68 | same |  |
| `POST /api/source-control/gitea/pr/rebase` | 4 | same |  |
| `POST /api/source-control/gitea/pr/review` | 470 | same |  |
| `POST /api/source-control/gitea/pr/review/comment` | 42 | same |  |
| `POST /api/source-control/gitea/pr/review/comment/delete` | 64 | same |  |
| `POST /api/source-control/gitea/pr/review/comment/update` | 64 | same |  |
| `POST /api/source-control/gitea/pr/review/discard` | 64 | same |  |
| `POST /api/source-control/gitea/pr/review/dismiss` | 98 | same |  |
| `GET /api/source-control/gitea/pr/review/state` | 152 | same |  |
| `POST /api/source-control/gitea/pr/reviewers` | 102 | same |  |
| `POST /api/source-control/gitea/pr/state` | 154 | same |  |
| `GET /api/source-control/gitea/pr/status` | 66 | same |  |
| `POST /api/source-control/gitea/pr/thread/reply` | 2 | same |  |
| `POST /api/source-control/gitea/pr/thread/resolve` | 2 | same |  |
| `POST /api/source-control/gitea/pr/thread/start` | 4 | same |  |
| `POST /api/source-control/gitea/pr/update` | 184 | same |  |
| `POST /api/source-control/gitea/pr/update-branch` | 34 | same |  |
| `GET /api/source-control/gitea/pulls/context` | 184 | same |  |
| `GET /api/source-control/gitea/pulls/list` | 150 | same |  |
| `GET /api/source-control/gitea/references` | 2 | same |  |
| `POST /api/source-control/gitea/references/across` | 13 | same |  |
| `GET /api/source-control/gitea/references/detail` | 2 | same |  |
| `GET /api/source-control/gitea/references/labels` | 12 | same |  |
| `GET /api/source-control/gitea/references/reviewers` | 26 | same |  |
| `GET /api/source-control/gitea/references/status` | 2 | same |  |
| `GET /api/source-control/gitea/repo/branches` | 14 | same |  |
| `GET /api/source-control/gitea/repo/upstream` | 44 | same |  |
| `GET /api/source-control/gitea/uploads/{}/{}` | 2 | same |  |
| `DELETE /api/source-control/github/auth` | 6 | same |  |
| `GET /api/source-control/github/auth/accounts` | 32 | same |  |
| `POST /api/source-control/github/auth/activate` | 8 | same |  |
| `POST /api/source-control/github/auth/cli` | 2 | same |  |
| `POST /api/source-control/github/auth/complete` | 4 | same |  |
| `POST /api/source-control/github/auth/gh-cli` | 1 | same |  |
| `POST /api/source-control/github/auth/ssh-url` | 10 | same |  |
| `POST /api/source-control/github/auth/start` | 1 | same |  |
| `GET /api/source-control/github/auth/status` | 31 | same |  |
| `POST /api/source-control/github/auth/token` | 33 | same |  |
| `GET /api/source-control/github/capabilities` | 24 | same |  |
| `POST /api/source-control/github/discussions/answer` | 86 | same |  |
| `POST /api/source-control/github/discussions/comment` | 125 | same |  |
| `POST /api/source-control/github/discussions/comment/delete` | 43 | same |  |
| `POST /api/source-control/github/discussions/comment/update` | 43 | same |  |
| `POST /api/source-control/github/discussions/labels` | 125 | same |  |
| `POST /api/source-control/github/discussions/state` | 51 | same |  |
| `POST /api/source-control/github/discussions/update` | 47 | same |  |
| `POST /api/source-control/github/issues/assignees` | 98 | same |  |
| `POST /api/source-control/github/issues/comment` | 12 | same |  |
| `POST /api/source-control/github/issues/comment/delete` | 94 | same |  |
| `POST /api/source-control/github/issues/comment/update` | 98 | same |  |
| `GET /api/source-control/github/issues/comments` | 22 | same |  |
| `GET /api/source-control/github/issues/get` | 39 | same |  |
| `POST /api/source-control/github/issues/labels` | 257 | same |  |
| `GET /api/source-control/github/issues/list` | 34 | same |  |
| `POST /api/source-control/github/issues/state` | 102 | same |  |
| `POST /api/source-control/github/issues/update` | 124 | same |  |
| `GET /api/source-control/github/me` | 1 | same |  |
| `POST /api/source-control/github/pr/base` | 94 | same |  |
| `POST /api/source-control/github/pr/comment` | 85 | same |  |
| `POST /api/source-control/github/pr/comment/delete` | 4 | same |  |
| `POST /api/source-control/github/pr/comment/update` | 4 | same |  |
| `POST /api/source-control/github/pr/create` | 237 | same |  |
| `POST /api/source-control/github/pr/draft` | 43 | same |  |
| `POST /api/source-control/github/pr/labels` | 64 | same |  |
| `POST /api/source-control/github/pr/merge` | 466 | same |  |
| `POST /api/source-control/github/pr/ready` | 77 | same |  |
| `POST /api/source-control/github/pr/rebase` | 43 | same |  |
| `POST /api/source-control/github/pr/review` | 132 | same |  |
| `POST /api/source-control/github/pr/review/comment` | 168 | same |  |
| `POST /api/source-control/github/pr/review/comment/delete` | 43 | same |  |
| `POST /api/source-control/github/pr/review/comment/update` | 82 | same |  |
| `POST /api/source-control/github/pr/review/discard` | 43 | same |  |
| `POST /api/source-control/github/pr/review/dismiss` | 68 | same |  |
| `GET /api/source-control/github/pr/review/state` | 15 | same |  |
| `POST /api/source-control/github/pr/reviewers` | 98 | same |  |
| `POST /api/source-control/github/pr/state` | 94 | same |  |
| `GET /api/source-control/github/pr/status` | 126 | same |  |
| `POST /api/source-control/github/pr/thread/reply` | 82 | same |  |
| `POST /api/source-control/github/pr/thread/resolve` | 86 | same |  |
| `POST /api/source-control/github/pr/thread/start` | 4 | same |  |
| `POST /api/source-control/github/pr/update` | 124 | same |  |
| `POST /api/source-control/github/pr/update-branch` | 34 | same |  |
| `GET /api/source-control/github/pulls/context` | 180 | same |  |
| `GET /api/source-control/github/pulls/list` | 100 | same |  |
| `GET /api/source-control/github/references` | 50 | same |  |
| `POST /api/source-control/github/references/across` | 13 | same |  |
| `GET /api/source-control/github/references/detail` | 114 | same |  |
| `GET /api/source-control/github/references/labels` | 32 | same |  |
| `GET /api/source-control/github/references/reviewers` | 16 | same |  |
| `GET /api/source-control/github/references/status` | 32 | same |  |
| `GET /api/source-control/github/repo/branches` | 14 | same |  |
| `GET /api/source-control/github/repo/upstream` | 54 | same |  |
| `GET /api/source-control/github/uploads/{}/{}` | 2 | same |  |
| `DELETE /api/source-control/gitlab/auth` | 6 | same |  |
| `GET /api/source-control/gitlab/auth/accounts` | 32 | same |  |
| `POST /api/source-control/gitlab/auth/activate` | 8 | same |  |
| `POST /api/source-control/gitlab/auth/cli` | 2 | same |  |
| `POST /api/source-control/gitlab/auth/complete` | 4 | same |  |
| `POST /api/source-control/gitlab/auth/ssh-url` | 10 | same |  |
| `POST /api/source-control/gitlab/auth/start` | 1 | same |  |
| `GET /api/source-control/gitlab/auth/status` | 30 | same |  |
| `POST /api/source-control/gitlab/auth/token` | 32 | same |  |
| `GET /api/source-control/gitlab/capabilities` | 24 | same |  |
| `POST /api/source-control/gitlab/discussions/answer` | 2 | same |  |
| `POST /api/source-control/gitlab/discussions/comment` | 6 | same |  |
| `POST /api/source-control/gitlab/discussions/comment/delete` | 2 | same |  |
| `POST /api/source-control/gitlab/discussions/comment/update` | 6 | same |  |
| `POST /api/source-control/gitlab/discussions/labels` | 2 | same |  |
| `POST /api/source-control/gitlab/discussions/state` | 2 | same |  |
| `POST /api/source-control/gitlab/discussions/update` | 2 | same |  |
| `POST /api/source-control/gitlab/issues/assignees` | 8 | same |  |
| `POST /api/source-control/gitlab/issues/comment` | 34 | same |  |
| `POST /api/source-control/gitlab/issues/comment/delete` | 34 | same |  |
| `POST /api/source-control/gitlab/issues/comment/update` | 64 | same |  |
| `GET /api/source-control/gitlab/issues/comments` | 2 | same |  |
| `GET /api/source-control/gitlab/issues/get` | 24 | same |  |
| `POST /api/source-control/gitlab/issues/labels` | 4 | same |  |
| `GET /api/source-control/gitlab/issues/list` | 16 | same |  |
| `POST /api/source-control/gitlab/issues/state` | 8 | same |  |
| `POST /api/source-control/gitlab/issues/update` | 34 | same |  |
| `GET /api/source-control/gitlab/me` | 3 | same |  |
| `POST /api/source-control/gitlab/pr/base` | 4 | same |  |
| `POST /api/source-control/gitlab/pr/comment` | 59 | same |  |
| `POST /api/source-control/gitlab/pr/comment/delete` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/comment/update` | 68 | same |  |
| `POST /api/source-control/gitlab/pr/create` | 83 | same |  |
| `POST /api/source-control/gitlab/pr/draft` | 4 | same |  |
| `POST /api/source-control/gitlab/pr/labels` | 4 | same |  |
| `POST /api/source-control/gitlab/pr/merge` | 54 | same |  |
| `POST /api/source-control/gitlab/pr/ready` | 64 | same |  |
| `POST /api/source-control/gitlab/pr/rebase` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/review` | 131 | same |  |
| `POST /api/source-control/gitlab/pr/review/comment` | 46 | same |  |
| `POST /api/source-control/gitlab/pr/review/comment/delete` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/review/comment/update` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/review/discard` | 4 | same |  |
| `POST /api/source-control/gitlab/pr/review/dismiss` | 42 | same |  |
| `GET /api/source-control/gitlab/pr/review/state` | 24 | same |  |
| `POST /api/source-control/gitlab/pr/reviewers` | 12 | same |  |
| `POST /api/source-control/gitlab/pr/state` | 8 | same |  |
| `GET /api/source-control/gitlab/pr/status` | 26 | same |  |
| `POST /api/source-control/gitlab/pr/thread/reply` | 36 | same |  |
| `POST /api/source-control/gitlab/pr/thread/resolve` | 100 | same |  |
| `POST /api/source-control/gitlab/pr/thread/start` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/update` | 34 | same |  |
| `POST /api/source-control/gitlab/pr/update-branch` | 4 | same |  |
| `GET /api/source-control/gitlab/pulls/context` | 178 | same |  |
| `GET /api/source-control/gitlab/pulls/list` | 62 | same |  |
| `GET /api/source-control/gitlab/references` | 2 | same |  |
| `POST /api/source-control/gitlab/references/across` | 4 | same |  |
| `GET /api/source-control/gitlab/references/detail` | 2 | same |  |
| `GET /api/source-control/gitlab/references/labels` | 12 | same |  |
| `GET /api/source-control/gitlab/references/reviewers` | 16 | same |  |
| `GET /api/source-control/gitlab/references/status` | 2 | same |  |
| `GET /api/source-control/gitlab/repo/branches` | 14 | same |  |
| `GET /api/source-control/gitlab/repo/upstream` | 24 | same |  |
| `GET /api/source-control/gitlab/uploads/{}/{}` | 12 | same |  |
| `GET /api/source-control/instances` | 100 | same |  |
| `POST /api/source-control/instances/aliases` | 63 | same |  |
| `GET /api/source-control/providers` | 21 | same |  |
| `GET /api/source-control/repository-context` | 4852 | same |  |
| `DELETE /api/tracker/{}/auth` | 5 | same |  |
| `POST /api/tracker/{}/auth/activate` | 7 | same |  |
| `POST /api/tracker/{}/auth/cancel` | 2 | same |  |
| `PUT /api/tracker/{}/auth/oauth-client` | 2 | same |  |
| `POST /api/tracker/{}/auth/start` | 8 | same |  |
| `GET /api/tracker/{}/auth/status` | 51 | same |  |
| `POST /api/tracker/{}/auth/token` | 38 | same |  |
| `POST /api/tracker/{}/comments` | 6 | same |  |
| `GET /api/tracker/{}/filters` | 8 | same |  |
| `GET /api/tracker/{}/items/get` | 32 | same |  |
| `GET /api/tracker/{}/items/list` | 97 | same |  |
| `POST /api/tracker/{}/items/update` | 22 | same |  |
| `GET /api/tracker/{}/mapping` | 25 | same |  |
| `PUT /api/tracker/{}/mapping` | 22 | same |  |
| `GET /api/tracker/{}/oauth/callback` | 3 | same |  |
| `GET /api/tracker/{}/preferences` | 10 | same |  |
| `PUT /api/tracker/{}/preferences` | 4 | same |  |
| `POST /api/tracker/{}/session-status` | 28 | same |  |
| `GET /api/tracker/{}/states` | 35 | same |  |
| `GET /api/tracker/providers` | 17 | same |  |
| `GET /linear/oauth/callback` | 6 | same |  |
