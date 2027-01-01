# leads: old server at ee5b826bb2 against `blood`

Leads, their agents and their squads. Every scene runs on both servers against the same stand-in for OpenCode, with no model requests. Compared: status, body and headers of every answer, requests to OpenCode, events in order, files of the profile and the tables of leads, watches, boards and squads at the end. Run it with `parity/daily.sh leads`. Scenes are in `parity/chat/leads`, recorded answers in `parity/cases/leads.jsonl`.

@@RESULT@@

| Old behavior | In Blood | Scenes |
|---|---|---|
| Work goes to a session with outcome, authority, model and machine | yes | `work-done`, `work-refused`, `work-own-session`, `other-project` |
| Report, question, failure, interruption, no result and a check on a silent agent | yes | `work-question`, `work-failed`, `work-failed-report`, `work-interrupted`, `work-no-reply`, `work-report-fields` |
| A second message corrects the work and takes the later answer | yes | `asked-twice`, `work-send-result`, `work-fork-result` |
| One wake when all work ended, a wake switched off, a note and a group | yes | `work-two-end-together`, `work-idle-lead`, `work-wake-off`, `work-wake-note`, `work-wake-group` |
| An agent waits on a timer, a job or its own work | yes | `work-waiting`, `waits-on-job`, `held-by-wait`, `held-by-work`, `job-at-work` |
| Results for a chat that leads nobody | yes | `no-lead` |
| An archived or deleted agent | yes | `work-archive`, `deleted-worker` |
| Board, digest, decisions, "To judge", spend | yes | `board-empty`, `digest`, `decisions`, `overview`, `saved-lead` |
| Brief and team rules, also edited on disk | yes | `brief`, `brief-told`, `brief-by-hand`, `work-rules` |
| Compaction at work, before sleep and its note | yes | `grows-large`, `grows-large-at-end`, `grows-large-refused`, `grows-large-off`, `compaction` |
| Publishing to the chat, answers on cards, the face of a lead | yes | `publish`, `answer`, `avatar` |
| Alarms, waits and batches of alerts | yes | `work-alarms`, `work-waits`, `work-watch-batch` |
| Handover to another session | yes | `handover`, `handover-silent` |
| Private reviews of the method | yes | `strategy`, `review-switch`, `review-advice`, `review-nothing`, `review-silent`, `review-off-midway`, `review-no-brief`, `review-no-adviser`, `review-idle-lead`, `review-clock` |
| Squads: creation, queue, dependencies, roles and refusals | yes | `squad-refused`, `squad-manual`, `squad-coordinated`, `squad-elsewhere` |
| Squads: questions, acceptance, verification, messages, pause, stop, failure | yes | `squad-question`, `squad-acceptance`, `squad-verify`, `squad-messages`, `squad-pause-stop`, `squad-failed` |
| A restart in the middle of work loses nothing and delivers nothing twice | yes | `work-restart`, `work-ends-while-down`, `squad-restart` |
| Journals and squads saved by the old server | yes | the restart scenes with `PARITY_MOVED=1`, `saved-lead` |
| Requests from a paired computer, also with its agents turned off | yes | `elsewhere`, `agents-off` |

## Deliberately the same only from outside

- Names and counters inside a table that no answer shows are left out of the comparison: `batchWakes`, `revision`, `token`, `muted: false`, `failures: 0` and the table `pool_schedule`.
- After a restart the old server wrote the length of a turn into the metadata of agents' chats and prepared recaps for them, until an event told it whose agents they are. Blood knows that at once and does neither.
- The chat of a squad worker gets its name from Blood before the request, so a repeat after a crash cannot open a second one.
- Raw validator text in the errors of `lead.wake`, `lead.board` and reports is a plain sentence in Blood.
- `{note}` as `wakeOnDone` of a report is refused by both only in part: see the accepted list.
- Reviews of several leads that are due at the same moment run one after another.

## Not compared

- Agents of a lead on another computer, beyond the requests above. Two real servers are needed; the group of other machines covers the connection itself.
- A server started without `OPENCHAMBER_LOCAL_SERVER_ID`, as the CLI and the desktop app start it on macOS and Linux. The stand sets it, so `elsewhere` and `agents-off` prove the requests of a paired computer only with the variable.
- Team channels: the old server at this commit has no `channel.*` actions.
