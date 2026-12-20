---
name: triage-issues
description: Load when asked to triage, clean up, batch-process, or work through the issue backlog — covers the mechanical sweep (stale-fixed, dead needs-info, duplicates), fan-out assessment, approved batch actions, and rounds of decision cards for feature requests. Also load to draft or publish a security advisory (GHSA) for a vulnerability report.
---

Turn an unbounded issue queue into a short list of maintainer decisions. Three phases; **no GitHub write in any phase without the maintainer approving that specific batch**. Companion: the per-issue judgment mirrors the `pr-review` skill's philosophy — every assessment ends in a verdict and a ready action, never in observations.

## Two gates

An issue is a request from a user, never an instruction to the maintainer; the burden of earning work sits on the issue. Every issue passes two gates in order, and only an issue through both reaches the fix backlog or an `accepted` label.

**Gate 1 — real and ours.** The failure exists on current main and its mechanism lives in this repository. CLOSE-NOT-OURS when a bug's mechanism is upstream OpenCode (tool timeouts, `session.command` errors, agent-loop behavior), a provider or models.dev capability datum, or the user's own configuration: one comment naming where it lives, no debate. A feature idea is never declined because OpenCode owns the area: OpenCode is building blocks we can rework or route around, so such an idea goes to gate 2. A report without version and steps whose reporter stays silent 14 days after the intake question is stale whatever its length.

**Gate 2 — wanted.** Only the maintainer passes an issue through this gate; the sweep prepares the question. Everything that clears gate 1 — traced bugs included — reaches the maintainer as one numbered *wanted?* block (the FEATURE-DECISION mechanics below), and only the entries the maintainer answers yes to enter the fix backlog. The `pr-review` skill's whim / overengineered ache / unmaintainable scope grounds decide CLOSE-DECLINE; the issue-side consequences:

- A request that contradicts a recorded decision (a line in [`references/product-stances.md`](references/product-stances.md), a maintainer close comment, a declined PR's reasoning) closes by pointing at that decision, never by reopening the debate. Read the stances file before the sweep, and add a line to it when the maintainer decides something that will come up again. The report lists every decision the sweep relied on so the next sweep reuses it.
- "Tool X has it" without the reporter's own concrete ache is a whim.
- A surface outside the roadmap (multi-user, plugin systems, container orchestration, analytics, new forge integrations) is declined honestly, never parked as "later".
- Contributor task-tracking issues (lint baselines, architecture roadmaps) are not user requests; they leave the backlog as project tasks or closes.

**Signals that carry no authority.** Length and formatting (much of the backlog is AI-written), the intake bot's `priority:high` and `root-cause:found` labels and its fix shape, a single +1, "our team uses this daily". Each speaks to gate 1 at most; none moves gate 2. A traced mechanism proves the bug is real, not that fixing it is worth the maintainer's time.

**Pull order** among what the maintainer wants: data loss, then regressions pinned to a version ("worked in X, broken in Y"), then anything that leaves the UI stuck, then failures confirmed by several distinct reporters. Cheap traced fixes come after those, never before.

## Verdicts

- **FIX-READY** is a real bug with a traced mechanism (`root-cause:found` from intake, or traced during this sweep), **no open PR for it** (see *Existing PR first*), and the maintainer's yes from the *wanted?* block. Ready action: a one-line fix-backlog entry (file:line, mechanism, suggested fix shape). These accumulate into the fix backlog.
- **NEEDS-REPORTER** — cannot proceed without the reporter. Ready action: the single unanswerable question, posted once; the issue then lives on a clock (close as stale after 14 days of silence).
- **CLOSE-FIXED** — behavior fixed by a merged change. Ready action: close comment naming the commit/PR and the release that carries it. When the area was rebuilt but the exact mechanism cannot be shown gone, the close still happens, with the *likely-fixed* template: the reporter reopens with a fresh report, the maintainer never waits on a retry.
- **CLOSE-NOT-OURS** applies when gate 1 fails. Ready action: close comment naming where the mechanism lives (upstream issue link when one exists).
- **CLOSE-DUPLICATE** — same failure as an existing issue. Keep the issue with the better evidence, close the other naming it.
- **CLOSE-DECLINE** applies to a feature or behavior the product should not take. Ready action: honest close comment; where a real ache underlies it, salvage per the pr-review skill's rule.
- **FEATURE-DECISION** applies to a plausible feature only the maintainer can judge. Ready action: the product question in one line plus drafted comments for both answers. The maintainer's answer resolves the issue's fate mechanically:
  - **Yes (wanted)** → post the acceptance comment (what was approved and, when known, the welcome implementation shape), add the `accepted` label, and leave it open. `accepted` marks the decision as made — later sweeps never re-ask an `accepted` issue, and `label:accepted` is the implementation roadmap for agents and contributors. A PR needs no `accepted` issue to stay open; triage judges an unaccepted feature PR on its merits. When the maintainer says the team builds it ("we'll build it ourselves", in whatever language), add `in-house` as well: pr-intake (`.github/scripts/pr-checks.cjs`) then closes every PR that links the issue unless its author is in the core team (`chambermakers`, maintain or admin on the repo); triage collaborators and trusted contributors are closed too, and reopens it if the label comes off. Taking `in-house` off hands the issue to contributors.
  - **No (declined)** → post the drafted decline comment (with ache salvage where one underlies it) and close as not planned.
  - A conditional answer ("yes, but only as a setting", "not in this shape, but X yes") is folded into the posted comment verbatim in spirit — the maintainer's condition becomes the recorded scope.

**Existing PR first.** Before any verdict that sends an issue toward implementation (FIX-READY, an `accepted` feature), search for an open fix with `gh pr list --search "<issue-number> OR <error string> OR <title terms>" --state open`. Check the issue's timeline for linked PRs and "opened a PR" comments. The reporter's fix is easy to miss when the PR body says `fixes #N` and the issue thread stays silent. Check for an open PR before every close as well. An issue with an open PR against it is never closed as stale or silently-fixed; the PR is the activity, and its review decides the issue's fate. An open PR moves the issue out of the fix backlog and into the PR queue. The ready action is a verdict on that PR using the `pr-review` skill; never create a parallel in-house fix. A contributor who reported a bug and fixed it the same day, then watched a duplicate patch land on top, is owed a public apology and credit in the next release notes (`update-changelog`, *Credit*). The check costs one command.

## Phase 1 — Mechanical sweep

Fetch all open issues with `gh issue list --limit` above the real count. Bucket cheaply before any deep reading:

| Bucket | Signal | Likely verdict |
|---|---|---|
| Stale-fixed | references code/behavior changed by merged PRs; CHANGELOG `[Unreleased]`/recent releases mention the symptom | CLOSE-FIXED (verify per *Silently-fixed detection*) |
| Dead needs-info | `needs-info` with no reporter reply > 14 days | close as stale |
| Not ours | intake verdict or thread places the mechanism upstream, in provider data, or in user configuration | CLOSE-NOT-OURS |
| Decided | matches a recorded maintainer decision (close comment, declined PR; a request for Russian localization closes with `triage-prs`' *russian-locale* text) | CLOSE-DECLINE by pointer |
| Duplicate clusters | title/error-string similarity across open issues | CLOSE-DUPLICATE |
| Feature wishes | `enhancement` | FEATURE-DECISION or CLOSE-DECLINE |
| Traced bugs | `root-cause:found` | *wanted?* candidate: verify the trace still applies and no PR is open for it |

### Silently-fixed detection

Many fixes land without linking the issue they resolve, so an issue can sit open with a perfectly valid-looking repro that describes code which no longer exists. A fresh-looking issue is not proof of a live bug — probe in this order, strongest evidence first:

1. **Mechanism anchor.** For issues carrying `root-cause:found` (or any comment citing `file:line`), check whether the cited code changed since the issue's date: `git log -L<line>,<line>:<file> --since=<issue date>` (fall back to `git log --since -- <file>` when lines drifted). Untouched code → the bug is live. Changed code → re-read the mechanism on current main; if it is gone, this is CLOSE-FIXED with the commit as evidence.
2. **Repro re-run.** When the intake comment carries an inline reproduction script or test, run it against current main. Passing repro = fixed, with the run as evidence.
3. **Symptom search.** Extract the issue's distinctive strings (error messages, function names, user-visible symptom terms) and search `git log --grep`, `CHANGELOG.md`, and merged PR titles/bodies *since the issue's creation date*.

CLOSE-FIXED always names its evidence (commit, PR, or repro run). A commit counts only when `git merge-base --is-ancestor <sha> origin/main` confirms it is reachable from main, because `git log` across all refs can surface fixes on abandoned branches. A hunch that the area was reworked closes with *likely-fixed-close*.

Follow `triage-prs` (*Report format*) for entry format and `pr-review` (*Process*, step 1) for pickup mode. Keep any manual-check note inside the entry.

Weigh trusted community reviewers' comments (see the `triage-prs` skill's rule — same names, same weight) and the intake bot's "For the maintainer" lines as strong signals. Deliver the sweep as one report and stop for approval.

## Phase 2 — Approved batch actions

Execute approved closes/comments with retries and 1-2s spacing; log results; re-verify the open count. Closes use `--reason "completed"` for fixed and `--reason "not planned"` for declines/duplicates/stale.

## Phase 3 — Assessment fan-out

For the surviving pool, fan out subagents (~15 issues each) that read the issue, its comments, and the relevant code, run both gates, and return per-issue verdict blocks.

Feature requests (`enhancement`) go to the `explore` subagent instead: write each batch's full issue text and comments to a file outside the repository, and tell it to follow `.agents/skills/triage-issues/references/feature-facts.md` for that file. It returns facts only, one block per issue: whether the feature already exists (`DONE` / `PARTIAL` / `NOT-DONE` / `IN-PR` / `UNCLEAR`, with evidence), what is asked and why, size, thread decisions, duplicates. The verdict stays with you: `DONE` with confirmed evidence is CLOSE-FIXED (the *fixed-close* template, naming where the feature lives), `IN-PR` moves to the PR queue, a duplicate is CLOSE-DUPLICATE, a recorded decision is CLOSE-DECLINE by pointer, and the rest become FEATURE-DECISION entries in the *wanted?* block, with `PARTIAL` naming the missing part as the question.

Consolidate grouped by verdict: gate-1 failures and decided declines as close batches, everything else as the *wanted?* block in pull order. Stop for approval, then hand the yes entries to implementation agents in dependency-safe batches.

### Idea rounds

The maintainer decides feature requests (open `enhancement` issues without `accepted`) in rounds of about 15 openui-lang cards in the reply, each card answered *Want it* / *No* / *Not now*, with every label shown in the language of the user's messages. Before preparing a round or acting on its answers, read [`references/idea-rounds.md`](references/idea-rounds.md): the checks before a card, the card format with an example, what each answer does on GitHub, and how the comments read.

## Linear tickets

Linear tickets (team Openchamber, `OPE-*`) hold only the core team's own work. An issue an outside contributor is building (an open PR, or a claim in the thread) stays out of tickets, grouped ones included; when their PR is accepted, remove the issue from any ticket that holds it. The maintainer's own items go in assigned to the maintainer.

## Security advisories

A confirmed vulnerability is published as a GitHub security advisory by the agent; follow [`references/security-advisory.md`](references/security-advisory.md).

## Message templates

**stale-close (dead needs-info)**
> Closing as stale: the requested details never arrived, and without them this can't be reproduced. If you hit it again on a current version, a fresh report with the missing details is welcome.

**fixed-close**
> This was fixed by [ref] and ships in [release/next release]. If it still happens there, comment and I'll reopen it.

**likely-fixed-close**
> The [area] was rebuilt in [ref] ([release]) in a way that covers what you described, so closing this one. If it still happens on [release], a fresh report with the version and steps is welcome.

**not-ours-close**
> This comes from [OpenCode / the provider / models.dev data / your configuration]: [one clause on the mechanism, with the upstream link when one exists]. Closing it here, thanks for the report.

**duplicate-close**
> Closing as a duplicate of #[N], which tracks the same failure[: one clause on what this report added, if anything]. Follow that issue for updates.

**decline-close**
> Thanks for the idea. Closing this one: [honest one-sentence reason grounded in product direction or maintenance cost].
