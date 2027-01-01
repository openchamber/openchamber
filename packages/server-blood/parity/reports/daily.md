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

Every deliberate fault of these three groups in `parity/mutants.tsv` has a named check. Per-scene maps and
the reason scenes with a real process, socket or PTY are not replayed in the in-memory front are in
[`sessions-daily.md`](sessions-daily.md), [`quota-daily.md`](quota-daily.md) and
[`opencode-daily.md`](opencode-daily.md).

## Proof runs

To fill after the runs below finish.

## Deliberate faults

To fill after the mutated runs below finish.
