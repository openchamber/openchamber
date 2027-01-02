# Git scenes

- `types.ts` is the format of these scenes.
- `random-names.ts` matches the two word lists both servers draw a worktree name from.
- `http-remote.ts` serves the bare repositories of the fixtures over smart HTTP on `127.0.0.1`. `/s/<fixture>/<repo>.git` is a repository of a fixture, a path starting with `/p/` is a path of the sandbox.
- Below `/auth/` it wants `parity:secret` or the token of the GitLab stand-in, and `/closed/` refuses every login. `/api/v4/user` answers like a GitLab that knows that one token.
- A fixture may ask for a delay, so that a scene can cancel a transfer while it still waits.
- Git may refuse a push before it has read all of it. The server answers with what Git said and keeps running.

`git-*.ts` name what is played, in alphabetical order, and the ids of derived requests count in that order. Their parts live in `git/`, where a new file changes nothing until one of them joins it.

## Folders

The projects here are not the top of an ordinary checkout: a folder inside one, a submodule, a worktree of a bare repository, a checkout its group may write to and one whose settings include another file.

## Write

The fixtures give fixed commit and stash hashes, so the scenes name them.

`git -c user.name=Parity` in a submodule or another new checkout keeps commit hashes the same for every user and machine.

Two integrations would be listed in the order of their random folder names, so a scene never lists both and removes one before it continues the other.

## Network

The person's own Git settings and remotes must work, not only the plain ones of the canon.

For a saved login the local remote plays a GitLab that knows one token. Signing in and binding belong to another group of addresses, so the scene writes those files as the old server leaves them.

A checkout of someone else's branch is known as such from the record made when its pull request was opened, so the scene writes that record.

## Worktrees

Files that the setup left out arrive later through the repair button, or the person brings a missing one back in a terminal.

The scenes that ask OpenCode whether the project has commands left to run are played live only.

A checkout whose clone left file contents on the server gets those of the new folder.

## History

`read_log_folder_beside_files` adds a folder next to files whose names start the same. libgit2 loses such a folder when the server asks it for changed folders instead of files.
`write_commit_hook_output` has a hook that prints 200 KB of random bytes and another that leaves a program holding the output open. A limit on the output or a wait for its end fails the commit.
