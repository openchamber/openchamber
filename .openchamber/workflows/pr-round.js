export const meta = {
  name: 'pr-round',
  description: 'Review a batch of contributor PRs and prepare the fixable ones as local commits. Nothing is pushed, merged or posted.',
  phases: ['Review', 'Fix', 'Second look', 'Apply', 'Commit'],
};

// args: { models: { reviewer, editor, second }, groups: number[][], decisions?: { [number]: string }, notes?: { [number]: string }, ready?: verdict[], editors?: number }
// second checks the editor's work in a fresh session. Prefer a different model; the same one is for when no other agreed model is available.
// notes are facts from the coordinator for the reviewer and editor, such as a stacked or overlapping PR. They settle no product question.
// ready holds verdicts from an earlier run whose question is settled in decisions: they go straight to Fix.
// One with a repair ({ commit, base, subject, problem }) starts from its unpushed landing commit in its worktree.
// editors caps the Fix and Apply agents at once (default 3).
const REPO = 'openchamber/openchamber';
const SKILL = '.agents/skills/triage-prs/SKILL.md';
const { reviewer: REVIEWER, editor: EDITOR, second: SECOND } = args.models || {};
if (!REVIEWER || !EDITOR || !SECOND) throw new Error('args.models needs reviewer, editor and second');
const STAGED = 'bash .agents/skills/triage-prs/scripts/staged-finish.sh';
const decisions = args.decisions || {};
const link = (n) => `https://github.com/${REPO}/pull/${n}`;
const wt = (n) => `/tmp/triage/wt-${n}`;
const st = (n) => `/tmp/triage/st-${n}`;
const isSha = (value) => /^[a-f0-9]{40}$/.test(value || '');
const str = { type: 'string' };
const strings = { type: 'array', items: str };
const numbers = { type: 'array', items: { type: 'number' } };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });

const verdictSchema = object({
  verdicts: { type: 'array', items: object({
    number: { type: 'number' }, title: str, author: str, head: str,
    verdict: { type: 'string', enum: ['MERGE', 'MERGE-THEN-FIX', 'PUSH-BACK', 'DECLINE'] },
    visible: { type: 'string', enum: ['nothing', 'only-the-bug-gone', 'obvious-improvement', 'taste-or-new-behavior'] },
    productQuestion: str, weCanFinish: { type: 'boolean' },
    summary: str, reasoning: str, scope: str, readyAction: str, checks: str, closes: numbers, needsHands: str,
  }) },
});
const fixSchema = object({ status: { type: 'string', enum: ['STAGED', 'BLOCKED'] }, base: str, tree: str, subject: str, summary: str, tests: str, authorComment: str, closes: numbers, notes: str, blocker: str });
const findingsSchema = object({ tree: str, blocker: str, findings: { type: 'array', items: object({ file: str, scenario: str, cause: str, fix: str }) } });
const applySchema = object({ status: { type: 'string', enum: ['STAGED', 'BLOCKED'] }, tree: str, applied: strings, declined: strings, summary: str, tests: str, blocker: str });
const commitSchema = object({ status: { type: 'string', enum: ['PENDING_CI', 'BLOCKED'] }, commit: str, receipt: str, blocker: str });

// The other agent slots stay with reviews.
const editors = Math.min(Math.max(Number(args.editors) || 3, 1), 4);
let active = 0;
const queue = [];
const editSlot = async (task) => {
  if (active < editors) active += 1;
  else await new Promise((resolve) => queue.push(resolve));
  try { return await task(); } finally {
    const next = queue.shift();
    if (next) next(); else active -= 1;
  }
};

const notes = args.notes || {};
const decisionLines = (list) => [
  ...list.filter((n) => decisions[n]).map((n) => `Maintainer's decision on #${n}, binding: ${decisions[n]}`),
  ...list.filter((n) => notes[n]).map((n) => `Coordinator's note on #${n}, a fact to check and not a decision: ${notes[n]}`),
].join('\n');

const reviewPrompt = (list) => `Review these OpenChamber pull requests: ${list.map(link).join(', ')}.
${decisionLines(list)}

Follow your pull request instructions and the pr-review skill. In ${SKILL} read the "Scope" list of Phase 3 and "Standing decisions", and read .agents/skills/triage-issues/references/product-stances.md. All apply here.

How the maintainer wants product matters judged: what users wish for is not law. An obvious UX improvement can be taken. Otherwise be picky: one person's wish or way of working must not become the flow for everyone. Neither reject everything nor wave everything through; weigh whether the change makes sense for most users and what it costs to keep.

Verify the claimed bug in the code and its history. Do not trust the PR description: a change that removes or bypasses something may be undoing a deliberate choice. Trace the symptom to the code at the PR's current head. Read the whole thread, inline review comments included.

The fix list holds code and test defects only. When the code is right, the verdict is MERGE: these alone never make a PUSH-BACK, because we handle them ourselves at the merge: a stale or missing CI run, a wrong line in the PR description, a live run the author skipped where the code path and tests already show the result. Name a live run in needsHands only when a failure would lose data, break sign-in or updates, or could not be undone by a revert.

Return one verdict per PR, none left out:
- head: the full head SHA you reviewed.
- visible: what a user sees change. "obvious-improvement" only where no reasonable person would argue; a new control, setting, default, wording, layout or look that could be argued about is "taste-or-new-behavior", and it needs a productQuestion unless a stance, a standing decision or a line above settles it.
- productQuestion: in Ukrainian, only for a real decision the maintainer has to make and no stance, standing decision or line above settles; otherwise "".
- weCanFinish: for MERGE-THEN-FIX and PUSH-BACK, true when we can do every item ourselves without knowledge or evidence only the author has.
- summary: one or two plain Ukrainian sentences: what changes for the user and what the decision turns on. No file names.
- reasoning: a short Ukrainian paragraph. scope: the four scope-pass answers with evidence, short.
- readyAction: English. For fixes, a finite list an implementer can execute: file, defect, intended behavior. For MERGE, one short thank-you sentence. For DECLINE, the close comment.
- checks: name each failing check on the head with its cause from the log (caused by this PR, or broken regardless of it), or "green".
- closes: issues the merge really closes. needsHands: Ukrainian, only a manual check that gates the merge, else "".
Read only: no comments, merges, checkouts, edits, pushes or local test runs.`;

const workRules = (n) => `Rules:
- Run prep.sh and staged-finish.sh from the coordinator checkout (your starting directory). Every other command and every edit happens in ${wt(n)}.
- Before you finish, with everything staged, \`node scripts/check-changed.mjs --ratchet-only\` must pass in the worktree: CI refuses a change that adds a lint finding or grows a file already over 800 lines. Then \`bun run type-check\` there, test files included: a red type-check sends the pull request back.
- Locally run only the test files that cover this change, one at a time. No full suites, builds, check:changed, verify, dev servers, apps, browsers or subagents: GitHub CI runs the full checks.
- No push and no GitHub writes.
- Finish with the whole delta staged (\`git add -A\`), no unstaged or untracked files, no commit. tree is the output of \`git write-tree\`.`;

const fixPrompt = (n, v) => `Finish OpenChamber pull request ${link(n)} so it can be merged. Leave the result staged for review.
${decisionLines([n])}

Read ${SKILL} ("Landing a PR ourselves", the bullets from "Take the essence" on, and "Standing decisions"), then AGENTS.md and the project skills and DOCUMENTATION.md it routes this change to. This brief replaces their instructions about which checks to run and about committing.

A reviewer decided ${v.verdict}. Their reasoning: ${v.reasoning}
The list to finish:
${v.readyAction}
State of the checks: ${v.checks}

Weigh each item against the code: fix what is really wrong with the smallest change, decline the rest with evidence in summary. Add a regression test where the behavior can break. Keep the author's work and intent; cut only what the list says to cut, and search the whole staged diff for it. Add no visible behavior beyond the PR. A product question nobody has answered means BLOCKED with the question.

1. From the coordinator checkout: \`TRIAGE_SKIP_INSTALL=1 TRIAGE_WT=${wt(n)} TRIAGE_STATE=${st(n)} .agents/skills/triage-prs/scripts/prep.sh ${n}\`. It puts the whole PR, staged, on current main without installing dependencies. Install and run untrusted code inside a sandbox without host access or credentials. Resolve any conflicts against what main does now. If the head it fetched is not ${v.head}, read the new commits first. base is the full SHA of HEAD.
2. Make the changes and run the relevant test files.
3. Run \`${STAGED} check ${wt(n)} ${st(n)} fresh <base> <tree>\`. If it refuses for a reason you cannot resolve, return BLOCKED.

${workRules(n)}

Return: subject (conventional commit, without the PR number), summary (Ukrainian: what lands, what we changed), tests (what ran and the result), authorComment (one or two casual English sentences as the maintainer, first person: thanks plus only what we changed or dropped), closes, notes (anything the maintainer has to check by hand, Ukrainian, or ""), blocker ("" unless BLOCKED).`;

const repairPrompt = (n, v) => `Repair the prepared landing commit for OpenChamber pull request ${link(n)}. It was reviewed and not pushed; CI would refuse it.
${decisionLines([n])}

What is wrong:
${v.repair.problem}

What the change does: ${v.repair.summary}

1. In ${wt(n)}, confirm HEAD is ${v.repair.commit} and the tree is clean, then \`git reset --soft ${v.repair.base}\`. That is base.
2. Fix the cause without changing behavior. Never silence a rule, add a disable comment, pack lines together to dodge the size limit, or launder types. Product code takes no new comments: make names say it and put a needed reason in the module's DOCUMENTATION.md. For file size, move a cohesive piece out to its own module.
3. Run the relevant test files, then \`${STAGED} check ${wt(n)} ${st(n)} fresh <base> <tree>\` from the coordinator checkout.

${workRules(n)}

Return: base, tree, subject ("${v.repair.subject}" unless it became wrong), summary (Ukrainian: what the whole change does and what this repair moved), tests, authorComment (keep: ${JSON.stringify(v.repair.authorComment)}), closes (keep: ${JSON.stringify(v.repair.closes)}), notes (keep: ${JSON.stringify(v.repair.notes)}), blocker.`;

const secondLookPrompt = (n, fixed) => `Review the complete staged change for OpenChamber pull request ${link(n)} in the worktree ${wt(n)}.
${decisionLines([n])}

First confirm there that \`git rev-parse HEAD\` is ${fixed.base} and \`git diff --cached --quiet ${fixed.tree} --\` succeeds; otherwise put the reason in blocker and leave tree empty. Then read \`git diff --cached ${fixed.base} --\` and the code around it. What it is meant to do: ${fixed.summary}

Report concrete defects this change causes or fails to fix: file, scenario, cause, and what the fix has to do. Apply "Standing decisions" in ${SKILL}. Return tree ${fixed.tree} and an empty list when clean. Read only: no edits, installs or test runs.`;

const applyPrompt = (n, fixed, findings) => `An independent reviewer read your staged change for #${n}. Weigh each finding as "Answering Review Findings" in the openchamber-change-discipline skill says: you own the change. Fix confirmed ones with the smallest fix, decline the rest with evidence.

Before editing, \`git write-tree\` in ${wt(n)} must print ${fixed.tree}; otherwise return BLOCKED. Do not run prep.sh again.

Findings:
${JSON.stringify(findings, null, 2)}

${workRules(n)}

Return tree, applied and declined (one line each), summary (Ukrainian, what changed), tests, blocker.`;

const commitPrompt = (n, r) => `Create the landing commit for #${n}. Change nothing else. From the coordinator checkout run this exactly once; on failure return BLOCKED with its output:

\`\`\`bash
${STAGED} commit ${wt(n)} ${st(n)} fresh ${r.base} ${r.tree} ${n} <<'CI_METADATA'
${JSON.stringify({ subject: r.subject, reviewed: true, authorComment: r.authorComment, closes: r.closes, notes: r.notes, declined: r.declined })}
CI_METADATA
\`\`\`

Return the status, commit SHA and receipt path it prints.`;

const finishOne = async (v) => {
  const n = v.number;
  const out = { ...v, outcome: 'REVIEWED' };
  const forced = (args.ready || []).some((r) => r.number === n);
  if (!forced && (!['MERGE-THEN-FIX', 'PUSH-BACK'].includes(v.verdict) || !v.weCanFinish || (v.productQuestion && !decisions[n]))) return out;

  const fixed = await editSlot(() => agent(v.repair ? repairPrompt(n, v) : fixPrompt(n, v), { id: `fix-${n}`, label: `Fix #${n}`, phase: 'Fix', agent: 'build', model: EDITOR, schema: fixSchema }));
  if (!fixed) return { ...out, outcome: 'FAILED', blocker: 'Fix agent failed' };
  if (fixed.status !== 'STAGED' || !isSha(fixed.base) || !isSha(fixed.tree)) return { ...out, outcome: 'BLOCKED', fixed };

  const look = await agent(secondLookPrompt(n, fixed), { label: `Second look #${n}`, phase: 'Second look', agent: 'review-changes', model: SECOND, schema: findingsSchema });
  if (!look || look.blocker || look.tree !== fixed.tree) return { ...out, outcome: 'BLOCKED', fixed, blocker: look ? look.blocker || 'Review did not confirm the tree' : 'Second look failed' };

  const result = { ...fixed, declined: [], applied: [] };
  let from = `fix-${n}`;
  if (look.findings.length > 0) {
    const applied = await editSlot(() => agent(applyPrompt(n, fixed, look.findings), { id: `apply-${n}`, forkFrom: from, label: `Apply #${n}`, phase: 'Apply', schema: applySchema }));
    if (!applied || applied.status !== 'STAGED' || !isSha(applied.tree)) return { ...out, outcome: 'BLOCKED', fixed, findings: look.findings, blocker: applied ? applied.blocker : 'Apply failed' };
    Object.assign(result, { tree: applied.tree, applied: applied.applied, declined: applied.declined, tests: applied.tests, summary: `${fixed.summary} ${applied.summary}` });
    from = `apply-${n}`;
  }
  const commit = await agent(commitPrompt(n, result), { forkFrom: from, label: `Commit #${n}`, phase: 'Commit', schema: commitSchema });
  if (!commit || commit.status !== 'PENDING_CI' || !isSha(commit.commit)) return { ...out, outcome: 'BLOCKED', fixed: result, blocker: commit ? commit.blocker : 'Commit failed' };
  log(`#${n} ready to push: ${commit.commit}`);
  return { ...out, outcome: 'READY_TO_PUSH', commit: commit.commit, fixed: result };
};

const reviewGroup = async (list) => {
  const ask = (numbersToReview) => agent(reviewPrompt(numbersToReview), { label: `Review ${numbersToReview.map((n) => `#${n}`).join(' ')}`, phase: 'Review', agent: 'review-pr', model: REVIEWER, schema: verdictSchema });
  const take = (answer, wanted) => (answer ? answer.verdicts.filter((v) => wanted.includes(v.number)) : []);
  const first = take(await ask(list), list);
  const missing = list.filter((n) => !first.some((v) => v.number === n));
  const all = missing.length > 0 ? [...first, ...take(await ask(missing), missing)] : first;
  for (const v of all) log(`#${v.number} ${v.verdict} | ${v.visible}${v.productQuestion ? ' | product question' : ''}`);
  return parallel(all.map((v) => () => finishOne(v)));
};

const ready = args.ready || [];
const tasks = [...ready.map((v) => async () => [await finishOne(v)]), ...args.groups.map((list) => () => reviewGroup(list))];
const done = (await parallel(tasks)).flatMap((r) => r || []).filter(Boolean);
const requested = [...ready.map((v) => v.number), ...args.groups.flat()];
return { requested: requested.length, reviewed: done.length, missing: requested.filter((n) => !done.some((r) => r.number === n)), results: done };
