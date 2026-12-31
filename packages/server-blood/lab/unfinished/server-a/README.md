# Unfinished server work: chat, automations, models, Git, spaces

The patches add files only and are not part of the build. Apply them from the
repository root with `git apply`. Neither passes `blood check` with its feature
today.

## source-control-activity.patch

A test for the event `openchamber:source-control.activity`. Windows use it to
reread pull requests and branches after an agent finished a turn.

- Missing: the server never sends the event.
- Next: send it once per finished turn from `events_late` in
  `server/events.blood`, only for folders in `project_roots`, only to live
  windows and without any text from the turn. Then run the test.

## ocextmanifest.patch

Validation of an extension's `package.json` in Blood: the public shape,
formats, rules between contributions and icon packs.

- Missing: it never compiled. The first check reports about 12 errors, mostly
  `std.json.Value.get` without `??`, `std.buf` against `Vec`, and `.len` without
  parentheses. More can follow. Nothing imports the domain.
- Next: fix the types, run its tests, then call it from the install path in
  `server/guest_packages.blood`. Compare each rule with the SDK schemas.

## space-probes

Scripts that start an installed npm package in a container with the limits of
an isolated space. They need Docker, and `tools.sh` needs the network.

- `inner.sh PACKAGE_TREE`: the package inside the limits.
- `relax.sh PACKAGE_TREE`: removes one limit at a time.
- `trace.sh PACKAGE_TREE`: the output of the OpenCode child.
- `TOOLS=... PACKAGE=... tools.sh`: builds a tools tree first.

Isolated spaces work only with `OPENCHAMBER_LOCAL_SPACES` set by hand. No
launcher sets it. What turning it on for everyone still needs:

1. `server/access.blood` reads one switch for the whole server. `docker-place`
   and Git writes were written to exclude each other. Check that first.
2. `server/place.go` needs `OPENCHAMBER_SPACE_OWNER` and `OPENCHAMBER_SPACE_TOOLS`,
   and both must stay the same for an existing space.
3. `place.go` keeps one record in `place.json`, so a second space is refused.
   `place_request` accepts only the launch project and an allowlist without domains.
4. `git_current` needs a pin that `git_grant` in `server/git_live.blood` issues only
   with `GIT_CONFIG_NOSYSTEM=1` and `HOME` inside the profile or project.
5. `checkout_allowed` in `server/project_checkout.blood` refuses while any
   `LOCAL_SPACES` mode is on.

These points were read in the code before the last Git changes. They were not
proved with a running container. The server's own behavior inside a space is
finished: `server/space_inside.blood`.

## Traps

- `check` misses ownership errors that `codegen` finds. A set is ready after
  `check`, `lint` and `codegen`, each with and without the account.
- Any `warning` in `lint server` stops packaging. `advice` does not.
- `distribution/route-ids.mjs` needs a literal number in each `b.add` call. A
  constant there stops code generation.
- `priv fn Type.name(...)` is visible as a method only in its own file. Use a
  plain `priv fn name(mut x: Type, ...)` when tests or other files call it.
- A forked lane cannot use the process environment. The error is
  `worker_violation` at the outermost call in `main.blood`, far from the cause.
  Pass `std.sys.Env.Fixed(so_cli_env())` into the fork.
- `provide { http.ClientFetch(...) }` is not allowed in a closure. Put it in a
  named function and call that.
- `std.json.Value.get` fails with `NotFound`, while `get_view` returns an option.
- A folder inside the profile fails `valid_profile`. Worktrees pass only through
  `checkout_pin` or `git_primary`. Forgetting this turns every Git write in a
  worktree into 403.
- `http.BodyPlan` alone never lifts the 1 MiB default. Use `large_body(limit)`.
- A route handler that is written but never registered compiles. Look for
  `*_routes(mut b: http.RouterBuilder)` functions without a caller.
- A setting missing from `instance_option` in `ocsettings` is refused, and the
  whole save fails with it.

## Local voices on a Mac

The voices are finished and were tried on Linux with ONNX. On Apple silicon
Qwen and Holos should run through MLX and Supertonic through ONNX. Nobody has
run that yet. With `OPENCHAMBER_LOCAL_DICTATION=native` and a private profile:

1. `GET /api/dictation/status` lists Kokoro, Supertonic, Qwen and Holos.
2. Install each with `POST /api/dictation/models/{id}/download`. Supertonic
   needs `{"acceptedLicense":"OpenRAIL-M-2022-08-18"}` in the body.
3. Speak with `POST /api/dictation/tts/speak`. Expect 24000 Hz from Qwen and
   Holos and 44100 Hz from Supertonic.
4. Check that the bundled Python starts without a Gatekeeper dialog, that the
   engine folder still passes verification after speaking and a server restart,
   and that an interrupted request ends its process.
