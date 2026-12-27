# Landing

Finished work of agents reaches a local branch without the session that runs
them. An agent hands over its copy, the server proves the change on top of the
branch, puts it there as one commit, or gives it back with the reason. It never
pushes, though a landing command of the project may, and the card says so. Web, desktop, hosted mobile and Capacitor share the server. Windows and
work on another machine are refused, the agent then says where its changes are.

`runtime.ts` ties the parts together: `settings.ts` (what the user turned on),
`submit.ts` (taking a copy), `queue.ts` (proof and branch), `desk.ts` (messages
to authors and owners), `scan.ts` (copies nobody submitted), `limits.ts` (what
waits too long). `git.ts` holds every git call, `command.ts` runs commands.
Records live in the `landing_` tables of `<dataDir>/openchamber.sqlite`
(`../orchestrator/`), logs in `<dataDir>/landing/logs/` for 14 days.

## Invariants

- Landing is a project setting, keyed by the primary worktree root. An agent
  proposes it with `lead.landing`, only the user turns it on. The proposal is a
  workflow run that always waits for approval (`proposeToUser` ignores "start
  without approval"), and its description shows every setting in
  words for a person who does not read code. With the Workflow tool switched off
  there is no card, so the proposal is refused and names the switch. An approved
  setting holds until the next one is approved. An agent may turn landing off.
- `land:{directory,message}` in a final report (`report.send`) is the submit. It
  is checked before the report is stored: a refused submit refuses the report
  and names the fix, and the agent reports again. The same copy, message and
  arguments sent again change nothing.
- A submit takes the copy as it is at that moment, untracked files included, as
  a commit under `refs/openchamber/landing/`. The copy, its index and its
  branch are never changed. What the agent writes later does not land.
- The proof runs on the change merged onto the tip of the branch, in a worktree
  of its own under `<dataDir>/landing/worktrees/`. The commit that goes on the
  branch is the commit that was proved. When the branch moved meanwhile, it is
  merged and proved again.
- The worktree is kept between runs, so installed dependencies stay. It starts
  without them: the proof command installs what it needs.
- The branch moves only forward. When it is checked out somewhere, that folder
  has to be clean and moves with it. Changes, untracked and ignored files there
  are never touched: the item waits and says so, and is tried again every
  minute. The other items of the project go on meanwhile.
- A copy that already landed still starts from before its own landed commit, so
  git cannot tell its new changes from the landed ones. When that shows as a
  conflict or as nothing to land, the submit is refused with what to do: commit,
  merge the branch, keep the current version. The server never merges for it,
  because a copy that was reset would then silently undo landed work.
- What the owner dropped or a squad closed does not run again, and its author
  is not asked for the same changes. When its commit reached the branch before
  the stop, the record says `landed`.
- A project can name its own landing command instead. It runs in the agent's
  copy with the message in `OPENCHAMBER_LAND_MESSAGE` and `args` as given,
  never through a shell string. The copy must still be what was submitted. The
  commit is looked up on the branch after every run, whatever the exit code.
- One item runs at a time in a project. More only with a command of its own.
- One server runs the queue (`landing_lease`). After a restart it stops the
  process group of a cut off run, looks for the commit first, and runs again
  only when it is not on the branch.
- States of a record: `judge` (the owner accepts first), `queued`, `proving`,
  `landing`, then `landed`, `returned` (with its author), `decision` (with its
  owner), `unsubmitted`, `dropped`, `closed`. An item has one open record. It
  keeps its first submit time and its returns.
- The author gets the first 2 failures, the owner the third. An error of the
  queue itself is tried 3 times in a row and then goes to the owner without
  counting as a return. Waiting for a folder is not an error. An archived or deleted author sends it to the owner at once.
- A landed item wakes nobody, and neither does the report that submitted it
  (`lands` in the report, `../watch/`). A returned one goes to its author
  with its own `land` call to repeat, args included. The
  owner of `judge` work hears of it with its next batch, and work submitted once
  with `proof:"lead"` keeps that for every later submit until it ends (`byLead`).
- A squad task with `land` stays open for its squad until it landed: what
  depends on it waits, and the squad does not finish (`../pools/landing.ts`).
  A return requeues the task and does not count toward `maxRework`. The squad is
  told again until it took the news, also after a restart (7 days back).
- Every 30 minutes the worktrees of each project with landing on are read. A
  copy with changes that are not on the branch, whose agent ended, gets one
  message to that agent. An hour later the lead hears once. An agent that
  reports again without `land` settles it: the changes stay on purpose. In the
  `copies` folder, copies no agent of the last 7 days claims are counted on
  the board. Agents that ended before landing was turned on are not asked.
- Limits: `proving` and `landing` the allowed minutes, `judge`, `queued` and
  any finished item 4 hours, `unsubmitted` 1 hour, `ready` 1 hour with a free
  slot. Each item and state is told once, in the lead's batch (`../watch/`).
- Landed work wakes nobody, so a lead whose last item landed would never go on
  or tell the user. The same check, every 10 minutes, tells it once when nothing
  of its work is ready, running or on the way. It waits while
  part of the board cannot be read or the lead or its subagent is running, and
  stays silent when a later result or its squad already woke the lead.

## Decisions

### Why the server lands and not the agent

An agent that lands its own work waits on a queue, a build and a moving branch,
and its lead watches both. That took the lead's turns, and copies stayed behind
whenever a session ended first. The server can read all of it without a model.

### Why the user turns it on in a workflow card

The card exists in every client, shows a plan before it starts and cannot be
approved by an agent. A setting an agent could write itself would let it decide
what commands run without a person. A setting page would need the user to know
the branch and the proof command, which the agent knows.

### Why the lookup by content and not by commit

A landing command may rebase or squash, so the commit is not known beforehand.
The change counts as landed when a new commit on the branch has the subject of
the submitted message and merging the copy into it changes nothing. The subject
alone could be another agent's commit. A command that passes without such a
commit is recorded as passed, and the record says that none was found.

## Measuring

`node scripts/landing-report.mjs` reads the landing table and says how long
finished work took to reach the branch, how much came back and how many turns
its owners spent meanwhile. With `--copies <folder> --branch <name>` it also
counts copies that hold changes and how long they were untouched. It changes
nothing. Run it before turning landing on for the numbers to compare with.
