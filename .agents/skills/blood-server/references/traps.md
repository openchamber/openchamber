# Traps in the Blood server source

Read when a build or test fails for a reason the code does not show.

## Language and build

- `priv fn Type.name(...)` is a method only in its own file. Use a plain `priv fn name(mut x: Type, ...)` when tests or other files call it.
- `provide { http.ClientFetch(...) }` is not allowed in a closure. Put it in a named function and call that.
- `std.json.Value.get` fails with `NotFound`, `get_view` returns an option.
- A forked lane cannot use the process environment. The error is `worker_violation` at the outermost call in `main.blood`, far from the cause. Pass `std.sys.Env.Fixed(so_cli_env())` into the fork.
- `route-ids.mjs` needs a literal number in each `b.add` call. A constant stops code generation.
- Any `warning` from `lint server` stops packaging, `advice` does not.

## Requests

- `http.BodyPlan` alone never lifts the 1 MiB default. Use `large_body(limit)`.
- A handler that is never registered compiles. Look for `*_routes(mut b: http.RouterBuilder)` functions without a caller.
- A setting missing from `instance_option` in `ocsettings` is refused, and the whole save fails with it.
- A folder inside the profile fails `valid_profile`. Worktrees pass only through `checkout_pin` or `git_primary`. Forgetting this turns every Git write in a worktree into 403.

## Starting a server by hand

`lab/stand.mjs` does all of this. When you start one yourself:

- Without `OPENCHAMBER_LOCAL_PERSISTENT=1` the profile is disposable and must be below the temporary folder. With it the profile must not be there. A refusal exits with 78.
- A lasting profile takes the interface only from `dist` beside `libexec`. Without an interface the password sign-in answers 403.
- `OPENCHAMBER_LOCAL_UI_PASSWORD` and `OPENCHAMBER_LOCAL_TOKEN` need at least 32 characters.
- `git diff` hides files that Git does not track yet. Compare new files by content.
