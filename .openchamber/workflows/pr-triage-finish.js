export const meta = {
  name: 'pr-triage-finish',
  description: 'Fix and review contributor PRs in separate worktrees, then prepare each commit for GitHub CI without pushing.',
  phases: ['Fix', 'Review', 'Apply', 'Validate'],
};

// args: { prs: number[], briefs?: string, limit?: number, fromPort?: boolean, models?: { fix?, review?, apply?, validate? } }
// briefs is a file with a section per PR ("#1234") carrying the maintainer's
// decisions and what to land. limit caps only Validate (default 3).
// The coordinator submits each PENDING_CI commit to GitHub; this workflow
// neither pushes nor runs CI checks locally.
const SKILL = '.agents/skills/github-triage/references/pull-requests.md';
const FINISH = 'bash .agents/skills/github-triage/scripts/staged-finish.sh';
const SOL = 'openai/gpt-6.1-sol';
// The review runs on another model than the fix, so it reads what Opus read past.
const OPUS = 'claude-agent/opus#medium';
const models = { fix: OPUS, review: SOL, apply: OPUS, ...(args.models || {}) };
const requested = Array.isArray(args.prs) ? args.prs : [];
if (requested.length === 0 || !requested.every((number) => Number.isInteger(number) && number > 0)) {
  throw new Error('args.prs is required: a list of positive integer PR numbers');
}
// One PR is one worktree: a repeated number would run two agents in it, and
// the second prep would wipe the first one's work.
const prs = [...new Set(requested)];
const briefs = typeof args.briefs === 'string' && args.briefs ? args.briefs : null;
// fromPort: the worktree already holds the PR ported onto main as one commit
// (the pr-port workflow); start from it instead of preparing the PR again.
const fromPort = args.fromPort === true;
// Divide all 8 runtime slots between editors, validators and reviewers.
const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 5) : 3;

const worktree = (number) => `/tmp/triage/wt-${number}`;
const state = (number) => `/tmp/triage/st-${number}`;
const finish = (action, number) => `${FINISH} ${action} ${worktree(number)} ${state(number)}`;
const stagedArgs = ({ base, tree }) => `${fromPort ? 'port' : 'fresh'} ${base} ${tree}`;

// Each queue releases its slot before a PR moves to the next stage.
const makeLimiter = (size) => {
  let active = 0;
  const waiting = [];
  const acquire = () => {
    if (active < size) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };
  return async (task) => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
};
const editSlot = makeLimiter(2);
const reviewSlot = makeLimiter(8 - 2 - limit);
const validationSlot = makeLimiter(limit);

const briefLine = (number) => (briefs
  ? `Your brief is the section for #${number} in ${briefs}. It carries the maintainer's decisions for this PR, and they are binding: read it before anything else. If the file has no section for #${number}, stop and return BLOCKED.`
  : 'No brief was given: land the PR as its author meant it, fixing what its review threads and checks found. A product question you meet is the maintainer\'s: stop and return BLOCKED with it.');

const workRules = (number) => `Rules for this work:
 - For prep.sh and staged-finish.sh only, explicitly set the shell's workdir to the coordinator checkout (the directory where the workflow started). Both scripts receive the PR worktree and state paths and do their work there.
 - For every other command and all edits, explicitly set the shell's workdir to ${worktree(number)}. Never edit the coordinator checkout.
 - Start no OpenChamber or dev server, Electron, browser or simulator, and no subagents.
 - No push or GitHub writes: the coordinator does those after the maintainer's go.`;

const editRules = `Write source and regression tests, then stage the complete delta with \`git add -A\`. Leave no conflict entries or unstaged changes. Return the output of \`git write-tree\` as tree. Do not install dependencies, run tests or gates, or create the landing commit. GitHub CI runs the checks. These phase rules supersede the validation and commit instructions in the skills.`;

const fixedSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['STAGED', 'BLOCKED'] },
    base: { type: 'string' },
    tree: { type: 'string' },
    subject: { type: 'string' },
    summary: { type: 'string' },
    authorComment: { type: 'string' },
    closes: { type: 'array', items: { type: 'number' } },
    notes: { type: 'string' },
    blocker: { type: 'string' },
  },
  required: ['status', 'base', 'tree', 'subject', 'summary', 'authorComment', 'closes', 'notes', 'blocker'],
};

const findingsSchema = {
  type: 'object',
  properties: {
    tree: { type: 'string' },
    blocker: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          scenario: { type: 'string' },
          cause: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['file', 'scenario', 'cause', 'fix'],
      },
    },
  },
  required: ['tree', 'findings', 'blocker'],
};

const applySchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['STAGED', 'BLOCKED'] },
    tree: { type: 'string' },
    applied: { type: 'array', items: { type: 'string' } },
    declined: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    notes: { type: 'string' },
    blocker: { type: 'string' },
  },
  required: ['status', 'tree', 'applied', 'declined', 'summary', 'notes', 'blocker'],
};

const validationSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['PENDING_CI', 'BLOCKED'] },
    commit: { type: 'string' },
    subject: { type: 'string' },
    tree: { type: 'string' },
    receipt: { type: 'string' },
    blocker: { type: 'string' },
  },
  required: ['status', 'commit', 'subject', 'tree', 'receipt', 'blocker'],
};
const isSha = (value) => /^[a-f0-9]{40}$/.test(value);

const fix = (number) => editSlot(() => agent(`Prepare OpenChamber PR #${number} for local review. Leave the complete change staged.

Read ${SKILL} first: "Landing a PR ourselves", its "Fix agents" rules and "Standing decisions". Then AGENTS.md, and the project skills and DOCUMENTATION.md it routes the change to.

${briefLine(number)}

Steps:
${fromPort
    ? `1. ${worktree(number)} already holds the PR ported onto main as one commit at HEAD, authored by the PR's author; do not run prep.sh. Run \`${finish('start-port', number)}\` with the coordinator checkout as workdir. Resolve any conflicts in the PR worktree and continue there with \`git -c core.hooksPath=/dev/null rebase --continue\`. Then run \`${finish('seal-port', number)}\` with the coordinator checkout as workdir before editing anything. If it refuses, return BLOCKED; do not edit or commit on main. Report the pinned SHA printed by seal-port as base.
2. Apply the brief: it lists the review's findings on the port and the maintainer-side decisions. Weigh each finding as "Answering Review Findings" in the openchamber-change-discipline skill says: fix what is wrong in the case this PR is for, and every regression the PR causes, with the smallest fix and a test that fails without it; decline the rest in one line with evidence. A part the brief says to cut is searched for in the whole diff and removed there too.
3. Keep the port's subject unless it no longer fits.`
    : `1. With the coordinator checkout as workdir, run \`TRIAGE_SKIP_INSTALL=1 TRIAGE_WT=${worktree(number)} TRIAGE_STATE=${state(number)} .agents/skills/github-triage/scripts/prep.sh ${number}\`. It stages the whole PR on current origin/main. Stop if prep fails; on CONFLICTS resolve each file in the PR worktree against what main does now. Report the full SHA of HEAD as base.
2. Read the PR's timeline (\`gh pr view ${number} --comments\`, its reviews and \`gh pr checks ${number}\`) and apply the brief. Take the essence; a concern you leave out is searched for in the whole staged diff and removed there too.`}

${workRules(number)}

${editRules}

Before returning STAGED, run \`${finish('check', number)} ${fromPort ? 'port' : 'fresh'} <base> <tree>\` with the coordinator checkout as workdir and the full SHAs. If it refuses, return BLOCKED.

Answer STAGED or BLOCKED; base and tree (full SHAs); subject (conventional, without "(#N)"); summary (what lands and what was left out, in Ukrainian); authorComment (one or two English sentences, thanks and what changed or was dropped); closes (issue numbers); notes (live/device checks for the maintainer, in Ukrainian); blocker ("" unless BLOCKED).`, { id: `fix-${number}`, label: `Fix #${number}`, phase: 'Fix', agent: 'build', model: models.fix, schema: fixedSchema }));

const review = (number, fixed) => reviewSlot(() => agent(`Review the complete staged delta for OpenChamber PR #${number} in ${worktree(number)}. Before reviewing, verify the index with \`git diff --cached --quiet ${fixed.tree} --\` and ${fromPort
    ? `read ${state(number)}/finish-port.txt: its two fields must be ${fixed.base} and HEAD. \`git rev-list --parents -n 1 HEAD\` must show that same HEAD with ${fixed.base} as its sole parent, and \`git diff ${fixed.base} HEAD --\` must be nonempty.`
    : `verify \`git rev-parse HEAD\` equals ${fixed.base}.`} If a check fails, report its reason in blocker and leave tree empty. Read \`git diff --cached ${fixed.base} --\` in the worktree. In fromPort mode this includes the original port and all follow-up edits. Read the surrounding code in the same worktree.

${briefs ? `The maintainer's decisions for it are the section for #${number} in ${briefs}: a finding that argues against one of them is out of scope.` : ''}
Read "Skeptical scope pass" and "Standing decisions" in ${SKILL}. Report concrete defects with file, scenario, cause and what the fix has to do. Return the reviewed tree SHA and an empty findings list when clean. Leave blocker empty unless the initial check refuses. Keep this review read-only: no edits, installs, test execution or build checks.`, { label: `Review #${number}`, phase: 'Review', agent: 'review-changes', model: models.review, schema: findingsSchema }));

const apply = (number, tree, findings) => editSlot(() => agent(`Fix confirmed review findings for OpenChamber PR #${number} in ${worktree(number)}. Continue from the existing index; do not repeat prep.sh or rebase. Before editing, require \`git write-tree\` to equal ${tree}; if it differs, return BLOCKED.

Read "Answering Review Findings" in the openchamber-change-discipline skill and follow it: you own the change, the reviewer advises. Fix what is wrong in the case this PR is for, with the smallest fix; decline the rest with evidence (file and line, a test, command output).
${briefs ? `The maintainer's decisions in the section for #${number} of ${briefs} stand over any finding.` : ''}

Findings:
${JSON.stringify(findings, null, 2)}

${workRules(number)}

${editRules}

Answer STAGED or BLOCKED; tree; applied and declined (one line each, a declined one with evidence); summary (what the review changed, in Ukrainian); notes; blocker.`, { id: `apply-${number}`, forkFrom: `fix-${number}`, label: `Apply review #${number}`, phase: 'Apply', agent: 'build', model: models.apply, schema: applySchema }));

const validate = (number, result) => validationSlot(() => agent(`Prepare the reviewed commit for GitHub CI for OpenChamber PR #${number} in ${worktree(number)}. Continue with the existing staged change; do not repeat prep.sh or rebase. Do not install dependencies, run tests, builds, type-checks or gates locally; GitHub CI runs them. The staged tree is ${result.tree} and the integration base is ${result.base}.

${workRules(number)}

With the coordinator checkout as workdir, run the following command exactly once. Pass the JSON as data on stdin using the quoted heredoc. This is the only allowed commit command. It verifies the staged change, commits with the original author, and writes the PENDING_CI receipt. Return BLOCKED if it fails.

\`\`\`bash
${finish('commit', number)} ${stagedArgs(result)} ${number} <<'CI_METADATA'
${JSON.stringify({
  subject: result.subject,
  reviewed: result.reviewed,
  authorComment: result.authorComment,
  closes: result.closes,
  notes: result.notes,
  declined: result.declined,
})}
CI_METADATA
\`\`\`

On exit 0, read the printed receipt and return its status PENDING_CI, commit, subject, tree and receipt path. For BLOCKED, return the failure in blocker and empty strings for the other fields.`, { id: `validate-${number}`, forkFrom: result.authorStage, label: `Validate #${number}`, phase: 'Validate', model: models.validate, schema: validationSchema }));

const results = await pipeline(
  prs,
  (number) => fix(number),
  async (fixed, number) => {
    const result = { number, ...fixed, authorStage: `fix-${number}`, reviewed: false, applied: [], declined: [] };
    if (fixed.status !== 'STAGED') return result;
    if (!isSha(fixed.base) || !isSha(fixed.tree)) {
      return { ...result, status: 'BLOCKED', blocker: 'Fix did not identify the integration base and staged tree.' };
    }
    let reviewed = await review(number, fixed);
    if (!reviewed?.blocker && reviewed?.tree !== fixed.tree) reviewed = await review(number, fixed);
    if (reviewed?.blocker) return { ...result, status: 'BLOCKED', blocker: reviewed.blocker };
    if (reviewed?.tree !== fixed.tree) {
      log(`#${number}: the staged tree was not confirmed after two review attempts`);
      return { ...result, status: 'REVIEW_FAILED', blocker: 'The review did not confirm the staged tree.' };
    }
    result.reviewed = true;
    if (reviewed.findings.length === 0) return result;
    const applied = await apply(number, fixed.tree, reviewed.findings);
    if (!applied) return null;
    return {
      ...result,
      ...applied,
      authorStage: `apply-${number}`,
      summary: `${fixed.summary} ${applied.summary}`.trim(),
      notes: [fixed.notes, applied.notes].filter(Boolean).join(' '),
    };
  },
  async (result, number) => {
    if (result.status !== 'STAGED') return result;
    if (!isSha(result.tree)) return { ...result, status: 'BLOCKED', blocker: 'Apply did not identify the final staged tree.' };
    const validated = await validate(number, result);
    if (!validated) return null;
    if (validated.status === 'BLOCKED') return { ...result, status: 'BLOCKED', blocker: validated.blocker };
    if (validated.status !== 'PENDING_CI' || validated.tree !== result.tree || !isSha(validated.commit)
      || validated.receipt !== `${state(number)}/pending-ci-${validated.commit}.json`) {
      return { ...result, status: 'BLOCKED', blocker: 'Validate did not confirm the prepared commit and its CI receipt.' };
    }
    return { ...result, status: 'PENDING_CI', commit: validated.commit, subject: validated.subject, receipt: validated.receipt };
  },
);

const finished = results.map((result, index) => result || { number: prs[index], status: 'FAILED', summary: 'An agent failed or gave no answer; see the run.' });
const count = (status) => finished.filter((result) => result.status === status).length;
log(`PENDING_CI ${count('PENDING_CI')}, BLOCKED ${count('BLOCKED')}, REVIEW_FAILED ${count('REVIEW_FAILED')}, FAILED ${count('FAILED')}`);
return finished.map((result) => ({
  number: result.number,
  status: result.status,
  worktree: worktree(result.number),
  commit: result.commit,
  receipt: result.receipt,
  subject: result.subject,
  summary: result.summary,
  authorComment: result.authorComment,
  closes: result.closes,
  notes: result.notes,
  blocker: result.blocker,
  reviewed: result.reviewed,
  declined: result.declined,
}));
