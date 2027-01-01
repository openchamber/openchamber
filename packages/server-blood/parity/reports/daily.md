# Daily checks for sessions, quota and opencode without Bun, Node or TypeScript

`packages/server-blood/parity/daily.sh <group>` for `sessions`, `quota` and `opencode` now runs a
Blood test in memory, on the recorded old answers:

```sh
packages/server-blood/parity/daily.sh sessions
packages/server-blood/parity/daily.sh quota
packages/server-blood/parity/daily.sh opencode
```

Each command builds and runs one `server/parity_<group>_tests.blood` through `dev.sh test -k "parity <group>"`.
No Bun, Node, TypeScript or old server is called by the daily check for these groups. The old scenes,
players and `.mjs` files are left in place for other groups; see [what can be removed](daily-removable.md).

| Group | Recorded old answers | Blood test | Focused checks |
|---|---|---|---:|
| sessions | `cases/sessions.jsonl` | `server/parity_sessions_tests.blood` | 19 |
| quota | `cases/quota.jsonl` | `server/parity_quota_tests.blood` | 5 |
| opencode | `cases/opencode.jsonl`, `cases/opencode-life.json` | `server/parity_opencode_tests.blood` | 18 |

Every deliberate fault of these groups in `parity/mutants.tsv` has a named check except the stale
`chat_list_machines` row, whose file `server/node_oauth.blood` is gone from this tree; the
`node_list_page` behavior it named is still checked by the opencode test. Per-scene maps and the reason
scenes with a real process, socket or PTY are not replayed in the in-memory front are in
[`sessions-daily.md`](sessions-daily.md), [`quota-daily.md`](quota-daily.md) and
[`opencode-daily.md`](opencode-daily.md).

## Clean runs after rebasing on `origin/bohdan/blood`

All three commands exited 0:

| Group | Result line | Time |
|---|---|---:|
| sessions | `ok listed=0 picked=20 executed=20 passed=20 failed=0 skipped=0 refused=0` | 92 s |
| quota | `ok listed=0 picked=6 executed=6 passed=6 failed=0 skipped=0 refused=0` | 39 s |
| opencode | `ok listed=0 picked=19 executed=19 passed=19 failed=0 skipped=0 refused=0` | 46 s |

The tests print their recorded-answer summary (`parity <group>: ... requests recorded ...`), which
`daily.sh` reads instead of `Nothing was compared`. Each group runs in a few minutes and uses its own
temporary profile and folders.

## Deliberate faults

Applied to a temporary copy with `mutants.tsv` and run through `parity/daily.sh`:

- 39 rows applied automatically: every corresponding focused test failed (`sessions` 17, `quota` 4,
  `opencode` 17; the moved-queue row was applied at its call site and its guard was checked separately
  below). The evidence tests stayed green.
- Three rows needed a manual check: `moved_queue_left_behind` and `dead_phone_kept` keep a source guard
  beside their behavior check because their mutations sit at a call site and in native push gating;
  `squad_worker_runs_free` occurs twice in its file, so its first occurrence was mutated. With those
  applied, `daily.sh sessions` and `daily.sh quota` failed on:
  - `parity sessions queue moves waiting messages to the new folder`
  - `parity sessions squad worker cannot use another tool`
  - `parity quota dead phone token is pruned only when the other service failed`
- `chat_list_machines` in `mutants.tsv` still names `server/node_oauth.blood`, which is not in this tree;
  no mutation can be applied from that row, so it is recorded as stale rather than silently skipped.
