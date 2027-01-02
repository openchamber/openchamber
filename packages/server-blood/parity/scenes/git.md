# Scenes of Git

- `types.ts` is the format of these scenes.
- `random-names.ts` matches the two word lists both servers draw a worktree name from.
- `http-remote.ts` serves the bare repositories of the fixtures over smart HTTP on `127.0.0.1`. `/s/<fixture>/<repo>.git` is a repository of a fixture, a path starting with `/p/` is a path of the sandbox.
- Below `/auth/` it wants `parity:secret` or the token of the GitLab stand-in, and `/closed/` refuses every login. `/api/v4/user` answers like a GitLab that knows that one token.
- A fixture may ask for a delay, so that a scene can cancel a transfer while it still waits.
