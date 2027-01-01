# Old parity player files that can go after the other groups move

The three groups moved here keep their old scenes and cases for now because other groups still share the same
player and stand-ins. Nothing below was deleted.

## sessions, quota and opencode only

- **sessions scenes:** `parity/chat/scenes/actions.ts`, `agent.ts`, `classifier.ts`, `control.ts`, `events.ts`,
  `knowledge.ts`, `queue.ts`, `sessions.ts`, `stores.ts`, `trees.ts`. `parity/chat/opencode.ts`,
  `parity/chat/play.ts`, `parity/chat/timeline.ts`, `parity/chat/clock.c` and `parity/chat/run.ts` can go once
  `knowledge`, `leads` and `load` have their own checks too; `parity/chat.sh` is shared with them.
- **quota scenes:** `parity/scenes/roles.ts`, `notices.ts`, `usage.ts`, `logins.ts`, `resets.ts`, `saved.ts`,
  `providers.ts`, `providers.json`. `parity/scenes/keys.ts`, `names.ts`, `updates.ts`, `walks.ts`,
  `random-names.ts` are also quota-only once daily no longer asks for them. `parity/scenes/record.ts`,
  `run.ts`, `types.ts`, `fixtures.sh`, `snapshot.sh`, `unseal.ts`, `parity/scenes.ts`, `parity/stand.ts`,
  `parity/stub.ts`, `parity/world.ts`, `parity/world.mjs` stay for `scm`, `speech`, `machines`, `account`,
  `extensions` and the search until those move.
- **opencode scenes:** the whole `parity/opencode/` folder (`run.ts`, `life.ts`, `report.ts`, `scenes.ts`,
  `folders.ts`, `entities.ts`, `plugins.ts`, `skills.ts`, `providers.ts`, `trust.ts`, `wire.ts`,
  `classifier.ts`, `program.mjs`, `starts.ts`). `parity/cases/opencode.jsonl` and
  `parity/cases/opencode-life.json` are now only read by the old player, so they can be removed with it after
  the Blood checks are accepted.

## Shared files to remove only after every group has moved

`parity/compare.ts`, `parity/record.ts`, `parity/model.ts`, `parity/groups/`, `parity/mutants.tsv`,
`parity/mutate.ts`, `parity/cover.mjs`, `parity/old-hook.mjs`, `parity/stand.ts`, `parity/stands.ts`,
`parity/stub.ts`, `parity/world.ts`, `parity/world.mjs`, `parity/unseal.ts`, `parity/fixtures.ts`,
`parity/prepare.ts`, `parity/values.ts`, `parity/harvest.ts`, `parity/hunt.ts`, `parity/accept.ts`,
`parity/report.ts`, `parity/parity.tear.ts`, `parity/matrix.ts`, `parity/scenarios.ts`, `parity/doors.ts`,
`parity/proxy.ts`, `parity/scenes.ts`, `parity/package.json` and `parity/bun.lock` are still used by groups
that have not moved yet. `parity/accept.ts` is still called by `daily.sh --accept` for remaining groups.
