# Budgets

Work that costs far more than its kind usually does stops by itself and waits
for its owner. A project stops starting new work at the daily cap its user set.
The board says what a finished item cost. Provider quotas are another thing
(`openchamber_usage`).

`runtime.ts` ties the parts together and ticks every 30 seconds: `limits.ts`
(warning and stop of a kind), `sessions.ts` (ownWork sessions),
`../pools/budget.ts` (squad tasks), `daily.ts` (what a day cost), `caps.ts` and
`settings.ts` (the cap), `costs.ts` (cost of finished items). Records live in
the `budget_` tables of `<dataDir>/openchamber.sqlite` (`../orchestrator/`).

## Invariants

- Spend is tokens with cache plus cost, of a session and everything under it,
  the total the board shows. It comes from the session index, never from
  messages. A squad task sums its attempts. A session that gets work after work
  is counted from its latest assignment: the record keeps the total it started
  from (`base`).
- An assignment goes on until the board says `submitted`, `landed` or
  `dropped`. The next send opens a new one.
- `budget` in tokens is the limit of the whole item: warning at 75%, stop at
  100%. Without it a squad task is warned at 2 times and stopped at 4 times the
  median of landed items of its kind. An ownWork session is only warned, at the
  95th percentile. Fewer than 8 landed items of the kind means no limit.
- The kind of a squad task is role and model, plus area once that has 8 landed
  items. The kind of a session is its model. Both are learned per project from
  the latest 200.
- The warning is one message inside the running turn. A raised budget gets its
  own. A session on another machine cannot get one, so its owner does.
- A squad task stops through `attempt.resolution`, the same path as
  `squad.resolve`: a second writer never starts. It becomes `blocked` with a
  question, and `squad.answer` with a higher `budget` resumes the same session.
- A session stops by interrupt after its background jobs are cancelled. Its
  result reaches the owner once, with the spend and the choices in it. If no
  result came within a minute, the tick sends the message and repeats it until
  it is delivered. A session that starts again within 2 minutes without its
  owner is stopped again. Later it has 25% of its limit for a reply, then it is
  stopped again and its owner hears it again.
- One session or owner that fails to answer does not hold up the others. A
  board that could not read everything means unknown, never that work is gone.
- A fork, or a chat of the user that got work with `returnResult`, belongs to
  the user and is not on the board. Whether it still works is read from
  OpenCode. It settles once it is idle, checked every 10 minutes, so one that
  waits longer for a background job is no longer held to its budget. While its assignment is open it counts
  for the cap. On another machine nothing can count it, so `budget` is refused.
  When one goes on more than 2 minutes after a stop, that is the user, and it
  is left alone.
- Work that left the board because its session was archived or deleted settles
  with what it spent.
- `queued`, `proving` and `landing` are never stopped.
- The cap counts leads, ownWork, squad and workflow agents and what they start.
  The user's own chats and their subagents do not count. The day is local. A
  session counts for the project of its directory, worktrees included. A session
  on another machine counts for the project of its owner.
- Only the user turns a cap on, raises or removes it, on a workflow card like
  landing (`../landing/settings.ts`). An agent may lower it.
- At the cap these are refused with the reason and the reset time: new ownWork
  sessions, forks, and workflow runs. Squads claim no task that never ran,
  except checks and replies. Resumed work, answers, returns from landing and
  the two settings cards pass.
- Leads hear about the cap at 80% and at 100%, once a day each for one
  approved cap,
  in their batch, or as a message of its own when a lead collects nothing.
- Only the server that holds the landing lease counts and stops.

## Limits of the numbers

- Rework after an item landed is a new item.
- Returns of a session by landing are not separated from its other work, so the
  share of returned attempts covers squad tasks and dropped sessions.
- An item run by another item is left out of a total that has its owner.
- Work between two ticks can pass the limit. One long turn step adds what it
  adds.

## Decisions

### Why 4 times the median, and only a warning for sessions

Replayed on four days of a large port. For squad tasks 4 times the median stops
47 of 992 landed items and 20 of 163 that were not accepted, and saves 17% of
the tokens. Twice the median stops 16% of the landed ones. For ownWork sessions
no rule separated the two: 4 times the median stops 31% of the finished ones.
One session holds anything from a question to a week of work, so the hard stop
is for a budget somebody set.

### Why the daily cap does not stop running work

Stopped work has cost its tokens and gives nothing. Letting it finish costs a
little more and lands.

## Measuring

`node scripts/budget-report.mjs [--from <date>] [--to <date>] [--project <text
in the path>]` prints the cost of finished items by kind and model. It also
reads work from before budgets existed and changes nothing.
