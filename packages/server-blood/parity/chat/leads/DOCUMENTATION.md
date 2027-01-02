# Scenes of leads, agents and squads

`kit.ts` has the helpers, the other files the scenes by subject. Each was recorded on the old server and is played against Blood (`cases/leads.jsonl`, allowed differences in `cases/leads.accepted.tsv`).

- `wait(ms, ...facts)` lasts at least that long and until every fact holds, so a busy machine makes a scene longer and never red. `works(key, n, times)` means that the n-th worker received its assignment that many times and the squad counts it as working.
- `member` adds the claim that OpenCode keeps with the chat of a squad worker. Without it the server refuses the worker.
- `squad-early-report` and `squad-early-plan` report in the middle of a turn: what depends on the report must wait for the end of that turn. Their plain `sleep` is there to see that nothing starts.
- `squad-restart-unsent` kills the server with the first assignment on its way. The next server must send it again and count the worker as working within three seconds. Blood once took five.
- `long-chat` has 3600 records, as agents that work for days do.
- `asked-twice` asks again before the first answer came and has to get the second answer.
- `agents-off` covers a paired computer that is kept away from the agents of this one: only the user of that computer may still look.
- `review.ts` starts after three hours of work, so that turning the strategy off and on asks for a look at once.
