---
name: triage-prs
description: Load when asked to triage, clean up, batch-process, or work through the open PR queue or backlog — covers the mechanical sweep (stale, conflicts, duplicates), fan-out verdict reviews, and approved batch actions.
---

Turn an unbounded PR queue into a short list of maintainer decisions. The pipeline has three phases; **no GitHub write happens in any phase without the maintainer approving that specific batch** — present verdicts and drafted messages first, act on their word.

Companion: each substantive review inside phase 3 applies the `pr-review` skill; this skill owns only the batch mechanics around it.

For a round, follow [Start, control and resume a round](references/round.md). Agree the models with the maintainer first. The lead starts `scripts/round.py` once. It releases jobs into one approved `pr-triage` workflow as slots open, keeps the fixed roster and publishes only within explicit grants. Never run `pr-triage-review`, `pr-triage-finish` or a second publisher alongside it.

**The timeline outranks the snapshot.** Before any verdict or comment on a PR, read its issue comments, reviews (`gh pr view --json comments,reviews` or `gh api repos/{owner}/{repo}/pulls/N/reviews`; a maintainer's *Changes requested* is a review and never appears in the comments list), and commits since the last human event. Never post the generic rebase-request on a PR that already carries a substantive review comment; the author already has their instructions.

**Pickup mode.** PRs with human activity beyond the bot go into their own bucket ("Розмова триває"); each entry runs in pickup mode (`pr-review`, *Process* step 1).

## Phase 1 — Mechanical sweep (no judgment, no LLM verdicts)

Fetch all open PRs with `gh` (the repo is `openchamber/openchamber`):

- **Staleness is the last commit date on the branch, never `updatedAt`** — bots bump `updatedAt` with every comment and label. Fetch last-commit dates with batched GraphQL (`commits(last: 1)`), ~50 PRs per query.
- `gh pr list` silently defaults to 30 rows — always pass `--limit` above the real queue size and print the resulting count.

Bucket every non-draft PR:

| Bucket | Condition | Action template |
|---|---|---|
| Dead | merge conflict AND no author commit in >30 days | close with **stale-close** |
| Conflicted-active | merge conflict, author committed within 30 days | phase 3 review pool; a PR worth taking we rebase and finish ourselves (see *Landing a PR ourselves*). **rebase-request** only when the author has something to decide, or `maintainerCanModify` is false on a fork (for a branch in `openchamber/openchamber` itself it is always false and means nothing) |
| Waiting on author | the last substantive event is a request for changes — a maintainer review with `CHANGES_REQUESTED`, a maintainer push-back comment, or a bot `review:blocked` / `review:needs-evidence` — and the author has neither pushed nor replied since | one line in the report ("чекає автора: <what was asked>"); no re-review, no new comment — the ball is theirs |
| Clean | mergeable and not waiting on the author | phase 3 review pool |
| Draft | `isDraft` | untouched while the author committed within 14 days, and always for the team's own drafts (`btriapitsyn`, `yulia-ivashko`, `deatheros`, `AlexKutas`, `Galnaz`); otherwise close with **stale-draft** |

Team members' PRs (`deatheros`, `JosueGalRe`, `Galnaz`, `AlexKutas` and the rest) have no process of their own: they go to the review pool and through finish and merge like everyone else's. `btriapitsyn`'s `deslop/<date>` PRs, weekly cleanups a scheduled agent opens, are reviewed for behavior preservation only and merged once CI is green. `IbrahimKhan12` is reviewed like anyone else, but fixes left on his PRs, as on any team member's, are ours to finish, never a push-back list.

Then detect **duplicate clusters** across the survivors: pairs with high title-token overlap or high changed-file overlap. For each cluster recommend one keeper (prefer: mergeable over conflicted, references an issue, smaller diff, earlier author — a later near-identical body is likely a regenerated copy of the earlier PR, and the earlier author keeps the credit); the rest close with **duplicate-close**.

Deliver the sweep as one report (counts per bucket, per-bucket tables with number/title/author/size/last-commit-age/areas, clusters with keeper recommendations). Reviews and already authorized local work continue while the lead settles open decisions. Drafts stay out even with `include`.

## Phase 2 — Approved batch actions

Execute the approved closes/comments with retries and ~1–2s spacing between calls. Log every result; report exact ok/fail counts and re-verify the open-PR total afterwards. Apply the same exact-head CI requirement in *Landing a PR ourselves* to all approved merges.

## Phase 3 — Verdict reviews

**Trusted community reviewers.** `yulia-ivashko` is a core maintainer with merge rights — her review decisions carry maintainer weight (a PR she approved or merged needs no re-verdict; her open questions are the maintainer's questions). Comments and reviews from `patrick-motard` and `mattv8` are strong human signals: during any sweep, collect the PRs/issues they weighed in on, read their assessment, and carry it into the verdict — an approval from them upgrades confidence like a passing verifier; a concern from them is a finding to verify, never to ignore. They write free-form; map their conclusion onto the verdict ladder rather than expecting the format.

A PR needs no linked issue: one with no feature request behind it, or linking a request that is not `accepted`, is an ordinary review pool entry, judged on its merits, and only a real product question goes to the maintainer. The one automatic close is an outside PR that links an `in-house` issue, one the team builds itself (label `links-in-house-issue`, `.github/scripts/pr-checks.cjs`); such a PR reopens only if the label comes off, so the triage leaves it closed. The retired `needs-accepted-issue` label marks PRs closed under the earlier rule that every PR needs a bug report or an accepted feature request. PRs labeled `evidence-in-branch` or `needs-visual-evidence` are *waiting on author*, one line each in the report; the label comes off on its own once fixed, and removing it by hand waives the check for that PR. The retired `needs-discussion` label from the earlier parking rule is size information only; such a PR is an ordinary review pool entry.

The review bot's `review:*` labels are a pre-sort, not a verdict: `review:ready` PRs go first (the bot found no code defects — likely MERGE/MERGE-THEN-FIX), `review:blocked` ones carry a bot comment whose findings the verdict review verifies rather than rediscovers. Bot labels never replace the pr-review pass — the bot cannot judge product fit or maintainability scope. The bot (`.opencode/agent/pr-review-bot.md`) runs a small model on purpose, because it only finds; its model is not a breach of the verdict rule below.

Split the clean pool smallest-first (tiny diffs are fast wins and most likely mergeable). Fan out the `review-pr` subagent (`.opencode/agent/review-pr.md`, which loads the `pr-review` skill and carries the hard rules). It takes one PR or several per call — group related PRs together when one context can serve them, give a large or contentious PR its own call; fall back to a general subagent that receives the full `pr-review` skill text when `review-pr` is unavailable. Never hand verdicts to a smaller model to save quota — a verdict from a small model is a pre-sort, not a decision. Each returns per-PR verdict blocks in the skill's output format.

**Brief reviewers neutral or skeptical.** A brief that asks them to prefer landing PRs makes them read past what a merge would cost. Every review brief points the reviewer at *Standing decisions* below: a PR that contradicts one is decided by it, without asking the maintainer again.

**Skeptical scope pass.** Every PR headed for MERGE or MERGE-THEN-FIX gets a second pass after the correctness review, because a clean fix can carry a cost the correctness review does not look for. It answers four questions, each with file evidence or "none":

- **Hidden product decision**: does the fix also change what users see or how something behaves beyond the reported symptom (a row that renders differently, a default, a gesture)? Then the verdict carries a product question, per `pr-review`.
- **Coupling**: does core now read a third-party plugin's private format, a tool's output shape, or one user's setup? That coupling breaks when the third party changes, and the bug reports land on us.
- **Proportion**: are the size and the new concepts (settings, stores, abstractions) in proportion to the problem?
- **Slop**: duplicated helpers, defensive noise, tests that only mirror mocks, doc bloat, or claims in the PR body the code does not back.

A yes on any of them moves the verdict or lands on the action list; it never stays a remark.

**Report format.** The consolidated report is what the maintainer decides from — calibrate each entry so no follow-up question is needed, without ballooning:

- One entry per PR: the PR as a markdown link, then one or two plain sentences, so the maintainer follows without opening it: what changes for the user, and the thing the decision turns on (the risk, the product question, why it closes). "Closes #N" links included.
- A "needs your hands" line appears only when the check gates the merge (per the pr-review skill), and lives INSIDE the PR's own entry as its final line — never as a separate section repeating the numbers. A plain MERGE entry carries no checklist.
- Thread-state line first for pickup-mode entries.
- A genuinely trivial diff gets a few words ("точковий фікс").

Consolidate into a single report grouped by verdict — MERGE, MERGE-THEN-FIX, PUSH-BACK (with the drafted lists), DECLINE (with the drafted close comments), plus every "needs your hands" line — and stop for approval. **Each entry carries the subagent's Ready action verbatim** — the comment or follow-up list exactly as it will be posted or executed, in a quote block under the entry. The consolidation summarizes the reasoning, never the artifact: a paraphrased push-back item loses the file, the cause, and the "done means" the subagent already found, and the maintainer approves what they can read, not a description of it. After approval: post/merge per verdict, and queue MERGE-THEN-FIX follow-ups as in-house work the same day.

If a batch subagent skips a PR, notice (count outputs against inputs) and re-dispatch the gap.

A PR whose verdict needs more than a review — deep investigation of a core path, a rework against code `main` has rewritten, or a live check — can go to its own session with the PR linked to it. Keep it the exception: most PRs, including fix-then-merge ones, are finished inside the triage session.

### Landing a PR ourselves

**One round.** Follow [the launch instructions](references/round.md). Give the coordinator the full pool and prioritize by number. Hold dependencies until their prerequisites land. With explicit delegation, `finishActionable` assigns only actionable verdicts to editors and `repairCI` assigns one confirmed CI repair per PR. Neither grants permission to publish. Workflow agents never run checks, install dependencies, build, launch apps or benchmark. Never launch the individual commands alongside the coordinator or use `finish.sh` for push-only work.

**Create the commit and receipt first.** Use a separate worktree and state directory per PR. If using `scripts/prep.sh`, set `TRIAGE_SKIP_INSTALL=1` and preserve existing dirty or unpushed work. Review the final delta and use `staged-finish.sh commit` to preserve the PR author's credit and write its `PENDING_CI` receipt. A successful command and its matching receipt are both required. If any step fails, including metadata parsing or writing the receipt, stop that PR. Do not substitute `HEAD`, the base SHA or another commit, and do not write a receipt by hand.

**Push in a separate invocation.** The coordinator checks the current PR thread and batch approval, then passes the exact commit SHA printed by the successful receipt writer. From the coordinator checkout, run `python3 .agents/skills/triage-prs/scripts/push-pending.py <PR>:<commit>` for read-only verification. Add `--push` in a separate call to push. This is the only push path for `PENDING_CI`; do not run `git push` or `finish.sh` as a fallback, interpolate a live `HEAD`, or bypass a refused check. The receipt must bind the reviewed tree and author to the fork, branch ref and original author SHA from prep. Older receipts without that binding must be prepared again. The helper checks the binding against `cur.txt` and the live PR, including the head repository's full name. A fork must allow maintainer edits; a branch in `openchamber/openchamber` itself needs our write permission instead. `cur.txt` names the head repository in full, or by owner alone when it is `<owner>/openchamber`. If a bare owner does not match the live name, as in state prepared before names were recorded, the helper accepts it only when GitHub resolves the old name to the same repository under the same owner; receipts stay unchanged. The helper also requires the PR to target `openchamber/openchamber:main`, and verifies against the live main SHA that the base is on main and the nonempty candidate is still outside it. If that SHA is unavailable locally, refresh the main ref separately and recheck. The push uses the original lease and records `pushed.txt` after `git ls-remote` confirms the fork branch. Check the PR head separately alongside CI. Take the next approved PR while CI runs; set aside a moved branch, refused fork write or missing evidence without blocking the rest.

**Merge only green heads.** Require all applicable GitHub CI checks to pass on the exact PR head being merged: type-check, lint, ratchet, dead code, tests and build, plus `mobile-ci` for Gradle and Android, with its artifact for Android. Count existing CI on an unchanged PR, including Renovate. A new SHA needs its own CI, even after a clean rebase. Merge serially with `gh pr merge <N> --squash --match-head-commit <SHA>` after checking approval and the current thread. A missing, pending or failing check keeps that PR out of the merge queue without blocking others.

**Reissue after a prior push.** When CI or a conflict calls for changes, review the new committed delta in its clean worktree. From the coordinator checkout, pass the independent review metadata JSON on stdin to `python3 .agents/skills/triage-prs/scripts/push-pending.py --reissue <PR>:<reviewed-commit> --worktree <absolute-path> --tree <reviewed-tree> --base <reviewed-base> --previous-lease <sha-from-pushed.txt>`. The reviewed commits must form a linear chain on the pinned base and retain the prepared author's identity. Reissue adds a new receipt without changing `cur.txt`, the original author ref, `pushed.txt` or old receipts. Use the printed SHA in a separate `--push` invocation after the thread and approval check. The push uses the previous lease exactly.

**Recover an unconfirmed push without pushing again.** If a push reports success but the fork branch cannot be confirmed, run `python3 .agents/skills/triage-prs/scripts/push-pending.py --confirm-only <PR>:<commit>` using the same receipt and exact SHA. This records `pushed.txt` only if the live PR head and the exact fork ref both match the candidate. It never pushes or polls. If either check fails, leave the state as it is and investigate before publishing any revision.

For additional checks on the exact candidate SHA, the lead follows `workers-pool`. Never start heavy local checks automatically.

- **Take the essence.** When `main` has moved under a PR, or the PR bundles extras, land the part that fixes the problem and leave the rest: the 6-line fix out of 250 lines of instrumentation, the concurrency cap without the profiler scenario, the bug fix without the limit bump. A PR that mixes a fix with a change to how the app looks lands the fix; the look goes to the maintainer as a decision. The comment to the author names what was left out and why.
- **A dropped concern is checked in the whole diff.** Conflict hunks are not the whole PR: auto-merged hunks of a concern you decided to leave out still land. Before finishing, grep the staged diff for that concern by its own terms.
- **Review findings on the branch are verified, not obeyed.** Read every unresolved bot and reviewer comment against the current head: one a later push fixed or made moot is done, the rest stand however old they are. Answer each finding the way `openchamber-change-discipline` (*Answering Review Findings*) says, and a finding you decline gets a written reason in the PR, so the next reader does not raise it again.
- **Diagnose red checks on the candidate SHA.** A review bot `automation` failure means the bot did not run. A pass on `main` can help diagnose a PR failure; it does not count as green CI for the PR. The coordinator sends proven failures to the editor only with a repair mandate. The lead resolves other red checks through `control`, grants retry publication separately, and defers exhausted repairs. Keep the same run open for decisions.
- **A PR that must not close its issue says `Part of #N`.** `Fixes #N` closes the issue on merge; `Part of` keeps the link without closing it.
- **A PR body is edited from its live text.** Fetch it right before the edit (`gh pr view <N> --json body -q .body`) and change that, because the maintainer adds screenshots to the body on GitHub and a body rebuilt from an earlier copy wipes them.
- **Renovate PRs that touch the same file conflict with each other once one lands.** Merge them one at a time; for the rest tick the rebase checkbox in the PR body (`gh pr edit --body-file`) and come back.

### Decision rounds through the question tool

The maintainer decides the batch on question cards, a few at a time; the written report stays the reference behind them.

A round is one call to the question tool with 4–6 cards. Each card is one decision:

- **Header**: `#N` plus two or three words naming the behavior (`#3640 Cmd+Enter`), within 30 characters.
- **Body**: the PR as a markdown link (`[#N](https://github.com/openchamber/openchamber/pull/N)`; the cards render markdown) with a plain title on the first line, then a sentence on what the PR adds or does at all (the maintainer does not know every PR), then one or two plain sentences: what changes for the user, and what it costs (risk, a new surface, a dependency, a support burden). Describe behavior, never file names; spell out jargon the maintainer would not use.
- **Options**: 2–3, the recommended one first with `(Recommended)`. Each option says its consequence ("Close: /btw stays a command"), not only a verb. When our own follow-up is part of the verdict, the option says so ("Merge, then we fix the 1px offset").

A PR that goes beyond the agreed feature is not a card by itself: judge whether the extra behavior makes sense for users and what it costs, and decide. It becomes a card only when keeping and cutting it are both reasonable and users would notice the difference, and then the card argues from that, not from "it wasn't agreed".

Order the rounds by how much the maintainer is needed: product decisions first, then plain bug-fix merges, then fix-before-merge, then merge-then-fix, and last one card that confirms all mechanical closes (duplicates, superseded, stale) as a list. A group of trivial, uncontested merges (translations, one-line fixes) shares one card with a one-line description per PR.

Between rounds:

- A free-text answer is read for what it is. When it states a decision (often with how to word the reply), act on it; when it asks or doubts, answer that before moving on and re-ask the PR in the next round with the corrected facts.
- When the maintainer doubts a claim ("are you sure that's still broken?", "that sounds fragile"), check the code and the current `main` yourself before replying; a reviewer's verdict is a lead, not proof. Report what you found in plain words, then re-ask.
- A product decision the maintainer states during the rounds is binding: add it to *Standing decisions* as soon as it is given, one line with its anchor PR, after checking the code agrees.

When every card is answered, show one summary grouped by outcome, list what will need the maintainer's own hands (a live check on a device or a packaged app), and get one explicit go before any GitHub write. Comments to people the maintainer works with closely (team members, regular volunteers) are shown as drafts before posting; the rest go out in the maintainer's voice without a separate review.

After a batch of merges:

1. Verify the exact integrated `main` SHA with the batch type-check and test suite on GitHub Actions before the next batch. If Actions does not run those checks on `main`, use an approved CI ref pointing to that same commit and verify the run's SHA. Missing CI leaves integration unverified. Trace any failure to its PR and land the fix through the same reviewed, green-CI path.
2. Write a symptom map of what landed (area, PR, merge sha, which part we wrote) to `docs/personal/pr-triage/pr-triage-<date>-merged.md`, so a later regression can be traced to its PR quickly.
3. Write the testing list for the maintainer to `docs/personal/pr-triage/pr-triage-<date>-what-changed.md`, in Ukrainian: grouped by area of the app, each entry a linked PR (or commit) and two or three sentences on what the user sees change, marking single-platform changes and the parts we rewrote. The file states what is true now: when something it lists as not on `main` or waiting lands, update that part in the same step as the push, since the maintainer tests from this file.
4. Clean up after yourself, without asking: `git worktree remove --force` every `/tmp/triage/wt-<N>` whose PR is no longer open, with its `st-<N>` and its local `pr<N>` / `pr<N>-head` branches, then `git worktree prune`, and delete the round's scratch files in `/tmp/triage`. A round leaves about 10 GB and 80 worktrees behind, and every leftover worktree shows up in `git worktree list` for the sessions that share the checkout. Worktrees of PRs still in progress stay.

## Standing decisions

Maintainer decisions that settle a PR without asking again. A PR that contradicts one gets the verdict the line implies; the close comment gives the reason in plain words. Each line was checked against the code when added; one the code no longer matches goes back to the maintainer instead of being applied.

- **Anything visible on screen goes to the maintainer before it merges.** A new UI feature or a change in how something looks or behaves, however small, is a taste question: it goes to the maintainer with before/after screenshots and is never merged by the triage on its own. The triage merges alone only fixes whose only visible effect is the bug gone, internal, performance and infrastructure changes, Renovate, and features the maintainer already agreed in substance. All still follow the batch approval and exact-head CI rules above. A security, auth or sync-core change whose fix is not obvious goes to the maintainer too, because a bad one breaks everyone. Several UI features merged alone after round 09.12 were reverted as badly made, for example [#8001](https://github.com/openchamber/openchamber/pull/8001), where clicking the project name in the new-session title opened the project picker, a duplicate of the button next to it, with a hover and pressed background.

- **Overview keeps its current scope.** Own PRs belong in Issues and PRs. Keep Needs you for items that require action, such as a PR awaiting your review ([#8664](https://github.com/openchamber/openchamber/pull/8664)).
- **Subagent error notifications are off by default.** They have their own setting, separate from subagent completion notifications, because the parent agent already sees the error ([#8967](https://github.com/openchamber/openchamber/pull/8967), replacing the rule from [#8792](https://github.com/openchamber/openchamber/pull/8792)).
- **The chat recap stays inline.** Keep the existing recap note without a separate overlay for its full text ([#8620](https://github.com/openchamber/openchamber/pull/8620)).
- **Subagent task labels stay focused on the task.** Keep agent identity in existing dedicated fields and avoid adding the agent name beside every task across chat and session surfaces ([#8712](https://github.com/openchamber/openchamber/pull/8712)).
- **A pending extension wait can change its label without waking the session.** A check can return the new label with `fired: false`; clients see the updated label while the wait stays pending ([#8784](https://github.com/openchamber/openchamber/pull/8784)).
- **Extension wait stop notices are opt-in and explicit.** Notify the opted-in provider once per removed wait after Stop or Stop All in chat or the agent's `wait.stop`. Automatic cleanup stays silent ([#8785](https://github.com/openchamber/openchamber/pull/8785)).

- **`Cyneric`'s PRs get no benefit of the doubt.** They come in volume from an automated pipeline over our issues. A part that is speculative, out of scope or extra is cut without deliberating; a PR that is done badly and easier to redo than to fix is declined; a fix for an edge setup (a fork, an unusual install) that adds risk or code for everyone else is declined. What remains is a plain fix that lands like any other.

- **Other agent runtimes** (ACP, Pi, DeepSeek Harness) are declined: OpenChamber runs on OpenCode, and a second backend doubles every session contract. Never word it as "we are a UI for OpenCode" ([#2010](https://github.com/openchamber/openchamber/issues/2010), [#3654](https://github.com/openchamber/openchamber/issues/3654), [#5700](https://github.com/openchamber/openchamber/pull/5700)).
- **Any file type can be attached; nothing is uploaded before Send.** A file the model can't read (a PDF for a model without PDF input, a ZIP, any other type) follows one rule: at Send it is saved where OpenCode runs and reaches the agent as a path. No per-type setting, no upload at pick time ([#7309](https://github.com/openchamber/openchamber/pull/7309)).
- **A Share from another app opens its new draft in the last-used project**, so the draft shows in the sidebar under that project and can be reopened; Chat only when there is no project ([#7323](https://github.com/openchamber/openchamber/pull/7323)).
- **"Last turn" in Changes always means the latest turn.** Opening an older turn's diff from a file chip marks that selection separately; it never relabels or recounts "Last turn" ([#7305](https://github.com/openchamber/openchamber/pull/7305)).
- **Russian localization** is declined because of Russia's war against Ukraine; close with **russian-locale** below.
- **A composer action that rewrites the user's prompt** with a model is declined: mid-session the agent already sees more than an optimizer would. Say that, without pointing at extensions. The opt-in system-prompt optimizer in Behavior settings is a separate feature ([#3602](https://github.com/openchamber/openchamber/pull/3602)).
- **Theme files carry only colours, fonts and transitions** (`lib/theme/definition.ts`); per-component geometry stays in the components, so layout changes never break imported themes ([#5305](https://github.com/openchamber/openchamber/pull/5305)).
- **Mobile list sheets never raise the keyboard on open**, a tap on search does: the keyboard opens by itself only where text entry is the screen's main task ([#5345](https://github.com/openchamber/openchamber/pull/5345), `ThemePicker.tsx`).
- **Usage and quota for third-party plugins and tools** (CLIProxyAPI, Antigravity) go to extensions, which are becoming usage providers; close with that pointer. Fixes to built-in providers (Copilot, Zen, Kimi) stay in core ([#4986](https://github.com/openchamber/openchamber/pull/4986), [#5674](https://github.com/openchamber/openchamber/pull/5674)).
- **Usage estimates without an authoritative provider source** are declined: a guessed limit is wrong in ways users act on ([#5238](https://github.com/openchamber/openchamber/pull/5238)).
- **Gitea and Forgejo are first-class source-control providers** (`packages/web/server/lib/gitea`, `forgejo`); their PRs are reviewed like GitHub and GitLab ones.
- **A failed tool or subagent call stays failed** in the transcript; a new run of the child gives its own result. Core never parses a third-party plugin's private message format, because the plugin changes it without telling us ([#5548](https://github.com/openchamber/openchamber/pull/5548)).
- **Picking an agent or model writes nothing to the session until a message is sent**, and an unsent pick wins over a switch recorded on the session by a plugin, another client or a default change: per-pick writes litter the transcript with switch records ([#5901](https://github.com/openchamber/openchamber/pull/5901), `sync/selection-store.ts`). An unsent model pick also survives switching to an agent with a pinned model; a model restored from the session does not ([#5987](https://github.com/openchamber/openchamber/pull/5987)).
- **Markdown export carries no tool calls**, and there is no multi-format export with its own viewer ([#5356](https://github.com/openchamber/openchamber/pull/5356)).
- **A folder outside every project joins the projects only through OpenCode's folder trust**: an empty or already trusted config registers silently, anything else opens the trust dialog, and sessions of a declined folder never show in lists or open from notifications, links or launch restore. OpenCode runs plugin files and MCP servers from the folder ([#5809](https://github.com/openchamber/openchamber/pull/5809), `sync/session-admission.ts`).
- **Evidence files** (screenshots, logs, recordings) never land in the repo; evidence lives in the PR body, and `pr-checks.cjs` labels a branch that carries them `evidence-in-branch`.
- **Provider retry timing stays the provider's**: no cap that retries before `Retry-After`, and no "Retry now" control that holds and wakes the wait ([#6024](https://github.com/openchamber/openchamber/pull/6024), [#6029](https://github.com/openchamber/openchamber/pull/6029)).
- **Retry never reverts.** A revert restores every file that changed in the folder during the turn, whoever changed it, so a one-click retry built on revert silently undoes other sessions' and the user's edits ([#5997](https://github.com/openchamber/openchamber/pull/5997), [#6005](https://github.com/openchamber/openchamber/issues/6005)).
- **Every Git network transfer gets its own audit entry** (kind, endpoint fingerprint, transport reference) before it starts, including endpoints found after planning such as nested submodules ([#6011](https://github.com/openchamber/openchamber/pull/6011), `lib/git/network-operations.js`).
- **An extension reads the host OpenCode through a fixed list of routes**: writes, config, RPC and future routes are refused on the server, because a single permission must not hide full API access ([#6376](https://github.com/openchamber/openchamber/pull/6376), `guests/opencode-provider`).
- **A plugin switch belongs to OpenChamber**: it covers every project of the OpenCode the app starts, and leaves the TUI, an external OpenCode and the user's config alone ([#6342](https://github.com/openchamber/openchamber/pull/6342)).
- **Archiving or deleting a session takes its subagent and review sessions with it**; forks and promoted `/btw` sessions stay active, and a subsession restores on its own only while its parent is active ([#5665](https://github.com/openchamber/openchamber/pull/5665), `components/session/sidebar/DOCUMENTATION.md`).
- **Server latency or heartbeat indicators belong on the Instances page**, never in Settings ([#6678](https://github.com/openchamber/openchamber/pull/6678)).
- **Bulk Done covers the whole selection zone**, collapsed worktrees and runs included, and a complete work in the selection gets the ordinary work Done: archive-on-Done and the space stop apply ([#6545](https://github.com/openchamber/openchamber/pull/6545)).
- **A send-time check against the server never blocks the send**: when the session read before `/compact` or a model-only form reply fails, the action still goes out with the picked model stated explicitly ([#6543](https://github.com/openchamber/openchamber/pull/6543)).
- **SVG in the Markdown preview draws on a white canvas in both themes** ([#6675](https://github.com/openchamber/openchamber/pull/6675)).
- **A session may watch several pull requests at once**; Work Status lists them with Stop all ([#6684](https://github.com/openchamber/openchamber/pull/6684)).
- **Shift+Enter on an empty list item ends the list** in the composer, removing the marker; a nested item outdents ([#6903](https://github.com/openchamber/openchamber/pull/6903), [#6900](https://github.com/openchamber/openchamber/issues/6900)).
- **A saved turn image draws UI blocks as they appear on screen**; only extension frames keep their source ([#6799](https://github.com/openchamber/openchamber/pull/6799), [#6783](https://github.com/openchamber/openchamber/issues/6783)).
- **Desktop SSH on Linux asks before accepting an unknown host key**, the way SSH itself does ([#6822](https://github.com/openchamber/openchamber/pull/6822)).
- **The dev-server preview on a phone is native-app only**: hosted mobile cannot reach the server's localhost, so the tab is not offered there ([#6884](https://github.com/openchamber/openchamber/pull/6884)).
- **A slash command sent while an agent's question is open waits for the answer**; the question is not cancelled ([#6960](https://github.com/openchamber/openchamber/pull/6960)).
- **Keep-awake "while working" holds the screen during a permission request**, and lets it sleep while a session waits on a PR, an extension or a background command ([#6913](https://github.com/openchamber/openchamber/pull/6913)).
- **Turning on repository storage for project notes and todos moves the existing entries there**; the user never lands on an empty list ([#6940](https://github.com/openchamber/openchamber/pull/6940)).
- **Workflow run data is not read while workflows are off** ([#6998](https://github.com/openchamber/openchamber/pull/6998)).
- **A tagged web notification that replaces an older one alerts again**, whatever its kind: a new question or permission request in the same session must not swap in silently ([#7151](https://github.com/openchamber/openchamber/pull/7151)).
- **A terminal tab started from a command in a reply never closes on its own**; the terminal auto-close setting is for project actions and plain terminals ([#7160](https://github.com/openchamber/openchamber/pull/7160)).
- **Marking a session read, or opening it, also clears its subagents' pushes**: their requests surface in the parent anyway ([#7274](https://github.com/openchamber/openchamber/pull/7274)).
- **A Walkthrough base an extension opens with becomes the remembered base**, the same as a manual pick ([#7144](https://github.com/openchamber/openchamber/pull/7144)).
- **Inside an isolated space, secret.run offers only one-run and ten-minute keeping**; persistent saving is host-only ([#7101](https://github.com/openchamber/openchamber/pull/7101)).
- **Unsent answers in a question or form card survive a reload**, as long as a retried send can't answer twice ([#7182](https://github.com/openchamber/openchamber/pull/7182)).
- **Long lists in pickers scroll continuously with search**, rendering only visible rows; no page buttons ([#7072](https://github.com/openchamber/openchamber/pull/7072)).
- **Activity stays open while its text is being commented on**, on the phone too ([#7250](https://github.com/openchamber/openchamber/pull/7250)).
- **Office files from outside the project offer "Attach as is" or "Convert to text"**; a file dragged from the Files panel stays an @-mention ([#7163](https://github.com/openchamber/openchamber/pull/7163)).
- **Extension folder limits hide the extension's UI in other projects**; its service and agent tools stay global for now ([#7191](https://github.com/openchamber/openchamber/pull/7191)).
- **An agent's keyboard action in the desktop browser may take real focus for that one action**, until the browser moves to its own `WebContentsView` ([#7074](https://github.com/openchamber/openchamber/pull/7074)).
- **Each notification switch means the same for every event**: "Enable notifications" controls only pop-ups in open OpenChamber windows; Web Push and phone delivery follow the push subscription and the per-event toggles, whoever sent the notification, an agent included ([#7381](https://github.com/openchamber/openchamber/pull/7381)).
- **Sessions in an external worktree that Git links to a repository inside a registered project show under that project** (Projects, In work, search); a separate clone and folders declined in folder trust stay hidden, as do other top-level sessions outside registered projects ([#7343](https://github.com/openchamber/openchamber/pull/7343)).
- **Desktop on macOS declares Calendar and Reminders access**, so tools an agent runs can ask the user for it; macOS shows the prompt and the user decides ([#7384](https://github.com/openchamber/openchamber/issues/7384)).
- **Safety Net works the same whichever classifier provider is picked**: a provider that can only judge some requests does not get its own auto-approval mode ([#7611](https://github.com/openchamber/openchamber/pull/7611)).
- **A slash command typed in another capitalization runs the command when exactly one matches**; an exact match wins, an ambiguous or unverifiable one is not run ([#8551](https://github.com/openchamber/openchamber/pull/8551)).
- **A queued message is retried automatically only when it provably never reached the server**; after an uncertain outcome it waits for the user ([#8537](https://github.com/openchamber/openchamber/pull/8537)).
- **Safety net never auto-approves a write to "the session's own PR" unless the server knows for sure the PR belongs to that session** ([#8464](https://github.com/openchamber/openchamber/pull/8464)).
- **Audio and video go to models that list them as input**, the rest as a saved path ([#8468](https://github.com/openchamber/openchamber/pull/8468)).
- **No automatic "start Build?" prompt after a Plan turn**: a plan is rarely done in one turn, so the question after every turn is noise ([#6910](https://github.com/openchamber/openchamber/pull/6910)).

## Message templates

Canonical texts. Reuse verbatim, adjusting only bracketed parts.

**stale-close**
> Closing this as stale: the branch has merge conflicts with `main` and hasn't been updated in over a month. The codebase has moved on significantly since this was opened, so this change would need to be redone against the current state anyway.

**rebase-request**
> Sorry for the review backlog. The queue is currently far beyond what I can get through. This PR has merge conflicts with `main`, and I can only review PRs that merge cleanly. If you're still interested in landing this, please rebase. Conflicted PRs without activity will eventually be closed as stale.

**stale-draft**
> Closing this as stale: it's been a draft with no new commits for a while, and `main` has moved on a lot since, so it would need redoing against the current code anyway. Thanks for the work on it.

**duplicate-close**
> Closing as a duplicate of #[N], which will be reviewed instead[: one-clause reason it was kept].

**oversized-split** (single PR bundling several concerns)
> Closing this one. It bundles several unrelated concerns, [list], into a single [size] change across [n] files, which isn't reviewable in this form.

**russian-locale** (any PR adding Russian localization: a standing decision, applied without re-asking; the maintainer's own words, "we" included)
> We're not accepting Russian localization for OpenChamber.
>
> This is an intentional maintainership decision due to Russia's ongoing war against Ukraine. We don't want to ship or maintain Russian UI support.
>
> Closing.
