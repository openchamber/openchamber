# Budgets

Work that costs far more than its kind usually does stops by itself and waits
for its owner. A project stops starting new work at the daily cap its user set.
The board says what a finished item cost. Provider quotas are another thing
(`openchamber_usage`).

`runtime.ts` ties the parts together and ticks every 30 seconds: `limits.ts`
(warning and stop of a kind), `sessions.ts` (ownWork sessions),
`user-turn.ts` (who started the turn that runs),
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
- Only a budget somebody set stops work without a warning first. A stop learned
  from other tasks needs a warning in the same attempt at least 5 minutes
  before it, also when the task is first seen past the mark: after the update
  that brought budgets, after a restart, or when an expensive task is reworked.
- `budget` for a session works only for an ownWork child on this machine. It is
  refused for a fork, for a chat of the user and for a session on another
  machine: the user writes in the first two, and prompts sent to another
  machine do not say who sent them. Squad tasks have budgets on every machine.
- A turn the user started is never interrupted, not even in an ownWork session
  past its budget. `user-turn.ts` reads the messages back to the prompt that
  began the turn. A turn woken by a background job, a subagent or a session
  belongs to whoever started the turn that launched it. A goal's continuation
  is the worker's own turn: `../session-goal/continuation.ts` marks it. If
  the messages cannot be read, nothing is stopped in that tick.
- The same holds for each ownWork session under the stopped one, with everything
  below it, and for an idle one whose background job the user's turn started.
  Subagents are stopped with their parent: OpenCode does not mark who wrote
  their prompt. After a stop, what the user's turn spends does not count towards
  the next stop, as far as a check sees that turn while it runs.
- Work with a budget cannot get a slash command. OpenCode records a command
  without its sender, so its turn would look like the user's.
- The kind of a squad task is role and model, plus area once that has 8 landed
  items. The kind of a session is its model. Both are learned per project from
  the latest 200.
- The warning is one message inside the running turn. A raised budget gets its
  own, and so does the next attempt of a squad task. A session on another
  machine cannot get one, so its owner does, and nothing stops it.
- A squad task stops through `attempt.resolution`, the same path as
  `squad.resolve`: a second writer never starts. It becomes `blocked` with a
  question, and `squad.answer` with a higher `budget` resumes the same session.
  It is not stopped while its final report is being submitted for landing.
- An attempt whose usage could not be read at its end counts with the spend last
  seen. If there was none, the next attempt in the same session counts for both.
- A session stops by interrupt after its background jobs are cancelled. Its
  result reaches the owner once, with the spend and the choices in it. If no
  result came within a minute, the tick sends the message and repeats it until
  it is delivered, or until the owner's session is gone. A session that starts again within 2 minutes without its
  owner is stopped again. Later it has 25% of its limit for a reply, then it is
  stopped again and its owner hears it again.
- One session or owner that fails to answer does not hold up the others. A
  board that could not read everything means unknown, never that work is gone.
  Whether a session missing from such a board works is read from OpenCode, so
  its budget holds.
- A fork, or a chat of the user that got work with `returnResult`, belongs to
  the user and is not on the board. It is never warned or stopped. It counts for
  the cap until its result is delivered (`../dispatch-results/`), and settles
  then.
- Work that left the board because its session was archived or deleted settles
  with what it spent.
- `queued`, `proving` and `landing` are never stopped.
- The cap counts leads, ownWork, squad and workflow agents and what they start.
  The user's own chats and their subagents do not count. The day is local. A
  session counts for the project of its directory, worktrees included. A session
  on another machine counts for the project of its owner.
- Only the user turns a cap on, raises or removes it: on a workflow card like
  landing (`../landing/settings.ts`), or in the lead panel through
  `lead.setCap`, which refuses an agent's call. An agent may lower it.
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
