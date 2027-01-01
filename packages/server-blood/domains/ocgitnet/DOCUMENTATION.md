# Git network helpers

`ocgitnet` holds the small pure parts the Git network addresses share. The
operations themselves (planning, execution, records and audit) live in
`server/net_*.blood`.

- `auxiliary(ctx, route, body, run)` answers the routes that are not an
  operation: branch push counts, refreshes, contributor destinations, SSH
  inventory and repository credentials. `Context.candidates` contains only
  ready managed bindings with both live fingerprints and verified provider
  classifications. Set `provenance` to `.None` when it could not be read.
  `Resolve` returns private helper JSON, which must never be cached or logged.
- `Hydrated` describes one submodule or LFS download. `hydration_status`,
  `hydration_error` and `hydration_json` turn a list of them into the public
  answer. Endpoints in it are display addresses, never paths or credentials.
- `valid_id` accepts the characters an operation or credential ID may have.
