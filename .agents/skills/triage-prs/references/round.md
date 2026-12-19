# Start, control and resume a round

Run from the coordinator checkout using the shell tool in the owning managed OpenChamber session. It supplies `OPENCODE_SESSION_ID`, `OPENCHAMBER_AGENT_TOOL_URL` and `OPENCHAMBER_AGENT_TOOL_TOKEN`. Never copy those values into the plan. Use a server with round support and Workflows enabled. Agree the reviewer, editor and mechanical sweep models first. Use a strong verdict model and a different editor. Keep the checkout's scripts available for the round. In manual mode approve the single proposal in chat. No job starts before that approval.

## Start

Save the configuration outside the repository, for example `/tmp/triage-plan.json`. Replace the model IDs with the agreed ones. Omit `prs` to freeze the entire open queue. `priority` changes order only. `skip` accepts numbers and logins. `include` overrides waiting and mechanical buckets for review, never drafts, exclusions or evidence gates. `finish` names PRs the lead has authority to prepare locally. It includes actionable push-back and forces a local revision even for a clean verdict, so leave unchanged merges out.

```json
{
  "models": {"reviewer":"provider/reviewer","editor":"provider/editor","mechanical":"provider/sweep"},
  "prs":[101,102,103],
  "priority":[102],
  "include":[103],
  "skip":[],
  "finish":[102],
  "briefs":{"102":"Keep the existing shortcut. Fix the stale selection."}
}
```

For an autonomous round with explicit authority to prepare all actionable PRs, omit `finish` and set `"finishActionable": true`. This routes actionable `MERGE-THEN-FIX` and `PUSH-BACK` verdicts to Fix after decision gates. A clean `MERGE` goes straight to CI on its existing SHA. Set `"repairCI": true` only when the lead has a mandate for one local repair of a confirmed CI failure per eligible PR. Both flags default to false. Neither authorizes GitHub writes.

Start one background shell command. Its first output line gives the private round directory and ID. An explicit empty `prs` list is invalid. There is one final workflow report. Read its journal for the outcome of each PR.

```bash
python3 -B .agents/skills/triage-prs/scripts/round.py start /tmp/triage-plan.json
```

The proposal fixes the script, source numbers and SHAs, models, roles and all possible job IDs. One Sweep plus nine IDs per eligible PR (three Verdict, two Fix, three Review and one Apply) fit up to **177 eligible PRs** in eight groups of 200. Drafts and explicit skips use no per-PR IDs. Sweep classifications come later. Groups can mix assignments, each with its own role, model and lane. For example, 136 PRs including two drafts reserve 1,207 IDs in seven groups. If the budget is exceeded, narrow `prs` or add exclusions. No proposal is submitted.

`workflow.advance` releases only approved IDs and reads individual answers, with six light slots and two editing slots shared across the round. CI uses batches of up to 20 outside the agent pool. Three consecutive transport failures block a PR; a valid pending response resets that count. Pending CI is checked every 45 seconds for up to two hours per candidate. A failed check takes precedence over a pending check.

For additional checks follow `workers-pool`. Alongside Sweep the coordinator records a timestamped `workers.json` in the round directory from the trusted local pool. An empty list means no confirmed inventory. Reachability and load samples do not reserve capacity. Recheck resources before use. Workflow agents never run checks or automatically start heavy local work.

## Authority and decisions

The example grants no GitHub writes. Running a workflow, selecting `finish`, providing a brief and approving a product choice grant none either. The lead handles the decision rounds and drafts in `SKILL.md`. Only after an explicit go for that batch or an explicit delegation covering those actions, supply `authority` at start or through `control`. Record the actual instruction in `decision`. List the exact frozen source SHA per PR for each authorized action separately. A push grant covers the independently reviewed revision of that source. A merge grant covers only its exact green candidate or an unchanged green head. No comments, closes, body edits, CI dispatch or label changes are implied.

```json
{"authority":{"decision":"Explicit go for these two PRs","push":{"102":"<source SHA>"},"merge":{"101":"<source SHA>","102":"<source SHA>"}}}
```

Read `state.json` in the printed directory for the roster, verdicts, verbatim actions, receipt SHAs, history with durations and idle time in seconds, retries and blockers. Report per `SKILL.md`. A changed thread, new product question, dependency, missing evidence or failed check holds that PR. For a resolved decision, send `{"resolve":{"102":{"head":"<source SHA>","action":"finish","brief":"<binding answer>"}}}`. `review` sends the decision back through verdict review, `finish` also allows local work, `defer` leaves it out. For `evidence`, use `verified` with `commit` equal to the exact tested SHA and the proof in `brief`.

## Controls

The lead receives a decision notice while other jobs continue. Notices are grouped and rate-limited to one per minute. Read `status ROUND` and the journal, then send `control` without waiting for the shell to exit. A required GitHub Actions job must have completed with `FAILURE` on the exact candidate and in the expected workflow before a repair can start. An aggregate red status alone permits a recheck or deferral only. Without a standing repair mandate, authorize a specific repair like this:

```json
{"resolve":{"102":{"head":"<original SHA>","commit":"<failed SHA>","action":"repair","brief":"Fix the failing test on this candidate."}}}
```

The editor reads the failing logs and stops on an unclear or unrelated cause. The coordinator checks the index and requires independent review of the full delta. After a prior push it uses `staged-finish.sh revision` and `push-pending.py --reissue` with the last confirmed SHA as lease. A previously unchanged PR uses fresh preparation. Both paths require a different commit, separate `authority.retryPush` and `authority.retryMerge` maps keyed by number with the original source SHA, and fresh CI on that commit. Include the `decision` and any other grants still needed when replacing `authority`. No old push or merge grant covers the repair. A second red stays with the lead. Use `recheck` once per candidate after an external rerun, or `defer`. No automatic CI dispatch.

Save changes in `/tmp/triage-control.json`. `{"drain":true}` stops admission and finishes admitted PRs. `{"paused":true}` stops new stages and publication after in-flight calls. `{"hold":[102]}` pauses one PR. Replace fields with `false` or `[]` to release. Each supplied field replaces that entire field. `{"authority":{}}` revokes grants. Use the printed ID in place of `ROUND`.

```bash
python3 -B .agents/skills/triage-prs/scripts/round.py control ROUND /tmp/triage-control.json
```

Use `status ROUND` for a snapshot. The coordinator delivers any remaining requests after the notice interval before parking. When the shell reports `Waiting for lead`, use `control` as a background command. It continues the same run automatically. To end it with outstanding decisions or grants, use `close ROUND`. Automatic and explicit close both report merged, draft and skipped counts and list unfinished PRs by number and reason, separately from agent failures. Decline and closure recommendations are not GitHub writes. A pause or drain keeps the coordinator alive until released.

After a CLI interruption or an uncertain admission, run `python3 -B .agents/skills/triage-prs/scripts/round.py resume ROUND` in the same session. It reattaches by the unique proposal name if the run ID was lost. If the match is absent or ambiguous, inspect the owner's workflow list before proceeding. Never resubmit an uncertain write. A definitive rejection before admission or an observed decline releases the local owner. For a stopped run use `close ROUND`. Recovery checks the preparation marker, source lease, index and working files or the reviewed commit and receipt before continuing. It preserves ambiguous work and confirms uncertain writes without sending them again. Never use Run again or resume individual agents.

After merges, follow the integration check, maintainer reports and cleanup in `SKILL.md`. Keep the round journal until the integrated SHA and symptom map have been recorded.
