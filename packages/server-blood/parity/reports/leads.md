# leads: old server at ee5b826bb2 against `blood`

Leads, their agents and their squads. Every scene runs on both servers against the same stand-in for OpenCode, with no model requests. Compared: status, body and headers of every answer, requests to OpenCode, events in order, files of the profile and the tables of leads, watches, boards and squads at the end. Run it with `parity/daily.sh leads`. Scenes are in `parity/chat/leads`, recorded answers in `parity/cases/leads.jsonl`.

Result on 1 January 2027: 79 scenes. 68 are the same in everything compared. 11 differ only in what `cases/leads.accepted.tsv` lists with a reason for each scene. Nothing in that list changes what a lead, an agent or the user gets.

The switch itself is played too: `PARITY_MOVED=1 parity/daily.sh leads --only 'restart|while-down'` lets the old server work until the first restart and Blood go on with its files. No result is lost and none comes twice.

Ten deliberate faults of this group are in `parity/mutants.tsv`. Nine are caught by scenes, `lead_idle_at_once` by the test of the board in `domains/oclead`.

| Old behavior | In Blood | Scenes |
|---|---|---|
| Work goes to a session with outcome, authority, model and machine | yes | `work-done`, `work-refused`, `work-own-session`, `other-project` |
| Report, question, failure, interruption, no result and a check on a silent agent | yes | `work-question`, `work-failed`, `work-failed-report`, `work-interrupted`, `work-no-reply`, `work-report-fields` |
| A second message corrects the work and takes the later answer | yes | `asked-twice`, `work-send-result`, `work-fork-result` |
| One wake when all work ended, a wake switched off, a note and a group | yes | `work-two-end-together`, `work-idle-lead`, `work-wake-off`, `work-wake-note`, `work-wake-group` |
| An agent waits on a timer, a job or its own work | yes | `work-waiting`, `waits-on-job`, `held-by-wait`, `held-by-work`, `job-at-work` |
| Results for a chat that leads nobody | yes | `no-lead` |
| An archived or deleted agent | yes | `work-archive`, `deleted-worker`, `held-archived`, `held-deleted` |
| Board, digest, decisions, "To judge", spend | yes | `board-empty`, `digest`, `decisions`, `overview`, `saved-lead` |
| Brief and team rules, also edited on disk | yes | `brief`, `brief-told`, `brief-by-hand`, `work-rules` |
| Compaction at work, before sleep and its note | yes | `grows-large`, `grows-large-at-end`, `grows-large-refused`, `grows-large-off`, `compaction` |
| Publishing to the chat, answers on cards, the face of a lead | yes | `publish`, `answer`, `avatar` |
| Alarms, waits and batches of alerts | yes | `work-alarms`, `work-waits`, `work-watch-batch` |
| Handover to another session | yes | `handover`, `handover-silent` |
| Private reviews of the method | yes | `strategy`, `review-switch`, `review-advice`, `review-nothing`, `review-silent`, `review-off-midway`, `review-no-brief`, `review-no-adviser`, `review-idle-lead`, `review-clock` |
| Squads: creation, queue, dependencies, roles and refusals | yes | `squad-refused`, `squad-manual`, `squad-coordinated`, `squad-early-report`, `squad-early-plan`, `squad-elsewhere` |
| Squads: questions, acceptance, verification, messages, pause, stop, failure | yes | `squad-question`, `squad-acceptance`, `squad-verify`, `squad-messages`, `squad-pause-stop`, `squad-failed` |
| A chat of thousands of records still takes messages and reports back | yes | `long-chat` |
| A restart in the middle of work loses nothing and delivers nothing twice | yes | `work-restart`, `work-ends-while-down`, `held-restart`, `squad-restart` |
| Journals and squads saved by the old server | yes | the restart scenes with `PARITY_MOVED=1`, `saved-lead` |
| Requests from a paired computer, also with its agents turned off | yes | `elsewhere`, `agents-off` |
| A lead and its agents on another computer: work, report, question and answer, stop, failure, death of either server, a broken line, what its own helpers spend | yes | `machines/leads.ts`, `daily.sh machines`; also Blood with the old server in both directions |

## Deliberately the same only from outside

- Names and counters inside a table that no answer shows are left out of the comparison: `batchWakes`, `revision`, `token`, `muted: false`, `failures: 0` and the tables `pool_schedule`, `watch_deliveries` and `lead_intervals`.
- "Read the overview again" for a turn that starts comes from Blood with the start, from the old server a moment later, after the marks of the chat's state. The overview is the same.
- After a restart the old server wrote the length of a turn into the metadata of agents' chats and prepared recaps for them, until an event told it whose agents they are. Blood knows that at once and does neither.
- The chat of a squad worker gets its name from Blood before the request, so a repeat after a crash cannot open a second one.
- Raw validator text in the errors of `lead.wake`, `lead.board` and reports is a plain sentence in Blood.
- In the second after another prompt to an archived agent the board says "working" without "between turns".
- After a restart the board of Blood says that an agent on another computer works as soon as that computer has answered which chats run. Until the answer, and after a broken connection, it says "state not confirmed yet". The old server says so until that agent does something.
- Reviews of several leads that are due at the same moment run one after another.

## Not compared

- Team channels: the old server at this commit has no `channel.*` actions.
