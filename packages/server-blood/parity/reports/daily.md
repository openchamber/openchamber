# Additional focused Blood tests for sessions, quota and opencode

`packages/server-blood/parity/daily.sh sessions`, `quota` and `opencode` still play the recorded
scenes of the old server with the TypeScript player, as before. The player is not part of the
product and does not block removing `packages/web`; it will be replaced separately.

The three Blood files below are **additional focused tests**. They do not replay the recorded
scenes, do not read the cases files as evidence and do not replace the daily check:

| Group | Recorded scenes (still played by `daily.sh`) | Additional Blood test | Focused checks |
|---|---|---|---:|
| sessions | `cases/sessions.jsonl` (292 scenes) | `server/parity_sessions_tests.blood` | 19 |
| quota | `cases/quota.jsonl` (765 scenes) | `server/parity_quota_tests.blood` | 5 |
| opencode | `cases/opencode.jsonl`, `cases/opencode-life.json` | `server/parity_opencode_tests.blood` | 18 |

Each focused check names one deliberate fault of its group in `parity/mutants.tsv`, except the
stale `chat_list_machines` row, whose file `server/node_oauth.blood` is gone from this tree; the
`node_list_page` behavior it named is still checked by the opencode test. The tables of scenes and
additional Blood checks are in [`sessions-daily.md`](sessions-daily.md),
[`quota-daily.md`](quota-daily.md) and [`opencode-daily.md`](opencode-daily.md).

## Focused test runs

Each file was run directly with `dev.sh test` after removing the evidence tests and the source-text
check:

| Group | Result line |
|---|---|
| sessions | `ok listed=0 picked=19 executed=19 passed=19 failed=0 skipped=0 refused=0` |
| quota | `ok listed=0 picked=5 executed=5 passed=5 failed=0 skipped=0 refused=0` |
| opencode | `ok listed=0 picked=18 executed=18 passed=18 failed=0 skipped=0 refused=0` |

## Deliberate faults

Applied to a temporary copy with `mutants.tsv` and run against the focused test files:

- 39 rows applied automatically: every corresponding focused test failed. The three rows that needed
  a manual mutation (`moved_queue_left_behind`, `dead_phone_kept` and `squad_worker_runs_free`) also
  failed their focused tests when mutated. `dead_phone_kept` no longer has a source-text guard; it
  keeps only the `push_prune` behavior check.
- `chat_list_machines` in `mutants.tsv` still names `server/node_oauth.blood`, which is not in this
  tree; no mutation can be applied from that row.
