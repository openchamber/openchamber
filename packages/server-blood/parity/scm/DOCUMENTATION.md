# Scenes of source control and trackers

`scm/build.ts` makes repositories, saved accounts and requests, `scm/guest.ts` an extension, `scm/sweep.ts` the same questions for every service. The scenes are in `scenes/scm-*.ts` and `scenes/pulls.ts`. What they proved is in `reports/scm.md`.

## Why the scenes are as they are

- Every scene has its own account and project, because a server remembers what it learned in the last one. Linear scenes have a workspace each for the same reason, watched pull requests a number each.
- A refused token ends the account, so every broken answer has a scene with its own account.
- A write meets a broken answer once and then a service that works, so the check after a lost answer has something to find.
- Gitea and Forgejo speak one language. The broken answers are tried on one of them.
- `scm-daily.ts` plays every scene that is not a broken answer, and every twelfth of those. All of them take half an hour and go through the same few rules.
- `scm-watch-daily.ts` has a stand of its own, because waiting on a pull request needs a server that runs its own OpenCode. Each change takes the 34 seconds until the next read, so it has only the scenes that differ most.
- `scm-start.ts` shows what a server does with what the one before it left. It needs `--managed --seed=scenes/scm-start.ts`, and its scenes follow from each other.
- `pulls.ts` needs `--seed=scenes/pulls.ts`, because a server looks for the repository only when it starts. Both servers then name the same repository and the requests carry a fixed `repositoryId`. It compares the notices. How a merge is asked for is compared in `scm-follow.ts`.
- `scm-activity.ts` uses a fixed moment long ago, so that a recording and a later run name the same time. The announcement comes three seconds after the turn.
- A worktree is filled after its answer, so those scenes wait until its state is no longer `pending`. A fixed wait fell short on a busy machine.

## Habits of the old server that shape a scene

- It takes the service of an extension into use when the permission is given by a request. A file that says so is not enough. Switching the extension off ends its service, so the next scene starts one with its own answers.
- It keeps settings and followed merges in memory. Scenes change settings by a request and end with nothing followed.
- It lists the addresses of a new extension account a moment after the sign-in, so those scenes wait.

## What is left out of the comparison

- Reads of the chats of `scm-ext-trackers.ts`: both servers look at them for a while after they ended.
- Followed merges in `scm-github.ts`: the old server goes on with them in later scenes. `scm-follow.ts` compares them alone.
- An empty list of secrets of an extension says the same as no file.
- The repository identity holds the inode and birth time of each server's own `.git` folder.
