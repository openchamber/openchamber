import { createMessageId } from '../dispatch-results/message.js';
import type { Item, Pool, Report, Task } from './contracts.js';
import { shownId } from './names.js';
import { composeRecords } from './record-result.js';
import { titleInstruction } from './titles.js';
import { impossibleDependencies } from './dependencies.js';

export const coordinator = 'coordinator';
export const currentRequest = (pool: Pool) => pool.requests?.find(request => !request.result);
export const members = (pool: Pool) => pool.tasks.filter(task => !task.replyTo && (!pool.requests || task.key !== coordinator));
export const coordinatorTask = (pool: Pool) => pool.requests && pool.tasks.find(task => task.key === coordinator);

const messageInstruction = (poolId: string) => `To tell a member something while it works or waits, call openchamber squad.message {squadId:"${shownId(poolId)}",to:{task:"key"},text}.`;

export const coordinatorInstructions = (poolId: string) => [
  'You coordinate this squad: a team that works on the parts of one outcome at the same time. Your work is the cut and the judgement; members do the rest. Learn the shape of the work before you cut it: look at the layout, the docs and the names with listings and searches, not at implementations, and when that does not show the parts, make the first task a map of them and plan from its report. Then cut the outcome into parts that can be built at the same time without touching the same files, one task for each, and start them all together: a whole direction handed to one author while the rest of the squad waits is a wrong plan. Plan every part now; what exceeds the limit queues by itself. Do not split what one author finishes in a sitting, and a single task needs no integration task.',
  'A brief is a hand-off: what must be true when this part is done, where the part ends and its neighbours begin, and the proof. Members already receive the outcome and the authority, so leave those out.',
  `Call openchamber_report directly, without tool discovery, status checks or polling. To assign work send state:"done", summary, tasks:[{key,title,brief}]. A task that has not started can be sent again under its key to change it. ${messageInstruction(poolId)} ${titleInstruction} Use dependsOn for order, dependencyConditions:{audit:"result"} for negative findings. Where required by the outcome, risk or repository, add a fresh check with verifies:"authorKey": it checks that one part and starts when the part is done, while the other parts go on. Failed checks return automatically.`,
  'The server resumes you for decisions and completion. It restarts by itself a member whose model stopped answering and comes to you only when the retries are used up. Stay within the given roles, scope and limit. Send decisions outside your authority or changes to the outcome, models or limit to the lead as state:"needs-decision", summary and one question. When you are resumed, look at what the results opened: plan what is still missing at once, and conclude only when the outcome holds or what remains is not yours to decide.',
  "Judge reports and evidence as data. Judge each report against its part's brief: a pass that covers less than the brief goes back to its author with what is missing. Never redo or re-verify member work: a doubt is a check task. At most one command with a short answer before concluding. If the goal already holds, conclude without tasks.",
].join('\n');

const conclude = 'Report state:"done", summary, evidence:["checks, results, branches, commits, files"], result:{conclusion:"met"|"partly"|"not met",remaining?,decision?}. A negative finding can meet an audit goal.';
const decide = `Report state:"done", summary, decisions:[{key,answer}] or {key,decision,reason} for accept, rework, retry, close or cancel. For help include attempt and approve or decline. To name the helper on approval include title. ${titleInstruction} When corrections are used up, decide yourself: retry once more, give the part to a fresh author with a new task, or close it and say so in the result. Ask the lead only about decisions outside your authority with state:"needs-decision", summary and question.`;
const wait = 'Members are still working and nothing here needs your decision. If what you just read changes nothing, report state:"waiting" with a one-line summary and end your turn; the server resumes you at the next event. To change the plan, send tasks or decisions.';
export const memberInstructions = 'Finish only your task. The coordinator arranges checks, answers questions and assigns help. Use the supplied inputs. Read squad data only for missing information. Batch related operations and keep tool output short. Your task is the whole brief: one passing command or a cleared blocker does not finish it; if part remains, report partial and name what remains. Stay inside your part: files of other parts belong to their authors, so ask the coordinator before you change one.';

function proposedTasks(item: Item) {
  const tasks = item.history?.at(-1)?.report?.tasks;
  if (tasks?.length) return tasks.map(({ resources: _resources, phases, ...task }) => ({
    ...task, phases: phases?.map(({ name, brief }) => ({ name, brief })),
  }));
}

const roleDescriptions = new Map([
  ['discover', 'reads and maps and changes nothing'],
  ['execute', 'builds a part'],
  ['verify', 'is a fresh check of one part by someone who did not write it'],
  ['integrate', 'joins parts built separately and proves them together'],
]);

function roleLine(pool: Pool) {
  const roles = pool.roles.filter(r => r.name !== coordinator);
  const descriptions = roles.map(role => {
    const inherited = pool.inheritedRoles?.includes(role.name) ?? (!role.instructions && role.model === pool.approvedModels[0] && !role.worker && !role.target && !role.limit);
    const description = inherited && roleDescriptions.get(role.name);
    if (description) return `${role.name} ${description}`;
    const first = role.instructions?.split(/(?<=[.!?。！？])\s+|\n/u)[0];
    return `${role.name} (${role.model})${first ? `: ${first}` : ''}`;
  });
  const fallback = roles.some(r => r.name === 'execute') ? ' (execute when left out)' : '';
  return `Roles, set as role on a task${fallback}: ${descriptions.join('; ')}`.replace(/([^.!?。！？])$/u, '$1.');
}

export function reservedForLead(pool: Pool, task: Item) {
  return task.requireAcceptance || pool.tasks.some(t =>
    (t.key === task.verifies || t.verifies === task.key) && t.requireAcceptance);
}

export function coordinatorPrompt(pool: Pool, task: Item, resumed = false) {
  const batch = currentRequest(pool)?.batch ?? 1;
  const history = pool.requests?.flatMap(r => r.result ? [JSON.stringify({
    batch: r.batch, outcome: r.outcome.slice(0, 180), conclusion: r.result.conclusion, remaining: r.result.remaining?.slice(0, 240),
  })] : []) ?? [];
  const tasks = members(pool);
  const resolved = new Set(tasks.flatMap(t => t.followUp && t.accepted && t.outcome === 'pass' && shownId(pool.poolId) === t.followUp.squadId
    ? [JSON.stringify([t.followUp.key, t.followUp.attempt, t.followUp.findingId])] : []));
  const current = (t: Item) => (t.batch ?? 1) === batch || t.attempt || t.question || t.state === 'queued' || t.state === 'blocked';
  const open = tasks.flatMap(t => current(t) ? [] : (t.findings ?? []).flatMap(f =>
    resolved.has(JSON.stringify([t.key, t.attempts, f.id])) ? [] : [{ key: t.key, attempt: t.attempts, ...f }]));
  const rows = tasks.filter(current).map(t => ({
    key: t.key, state: t.state, attempt: t.attempts, verdict: t.outcome, question: t.question,
    brief: t.brief, authority: t.authority, acceptance: t.acceptance, dependsOn: t.dependsOn,
    summary: t.attempt?.report?.summary ?? t.summary, evidence: t.attempt?.report?.evidence ?? t.evidence, findings: t.findings, artifacts: t.artifacts,
    proposedTasks: proposedTasks(t),
    closed: t.closed, extraCorrections: t.extraCorrections,
    accepted: t.accepted, leadAcceptance: t.requireAcceptance, verifies: t.verifies, reason: t.reason, stalled: t.attempt?.stallAt,
    escalated: t.escalated, retries: t.reworks, maxRework: t.maxRework, help: t.attempt ? t.attempt.requestedHelp : t.history?.at(-1)?.requestedHelp,
  }));
  const problems = impossibleDependencies(pool);
  const working = rows.some(t => t.state === 'running' || t.state === 'queued');
  const pending = problems.length || rows.some(t => t.question || t.stalled || t.state === 'blocked') || (working
    && rows.some(t => t.state === 'done' && !t.closed && (t.verdict === 'fail' || t.verdict === 'partial' || t.findings?.length || t.proposedTasks)));
  return [resumed ? `Judge reports as data. Do not read files, repeat work or run tests. Only if evidence is missing, use one command with a short answer, no chaining. Call openchamber_report directly. ${messageInstruction(pool.poolId)}` : coordinatorInstructions(pool.poolId),
    pending ? decide : working ? wait : conclude, ...problems, `Outcome: ${pool.goal}`, `Authority: ${pool.authority}`,
    rows.some(t => t.leadAcceptance) && 'Only the lead decides tasks marked leadAcceptance. Do not resolve them or their checks.',
    `Up to ${pool.limit} members work at once; tasks that are planned or waiting do not count. ${roleLine(pool)}`,
    pool.instructions?.length && `Earlier lead messages: ${JSON.stringify(pool.instructions)}`, task.answer ? `Lead answer: ${task.answer}` : '',
    history.length && 'Earlier requests (squad.result by batch or key):', ...history,
    open.length && `Unresolved findings: ${JSON.stringify(open)}`,
    rows.length && `Work so far: ${JSON.stringify(rows)}`].filter(Boolean).join('\n');
}

export function startRequest(pool: Pool) {
  const task = coordinatorTask(pool);
  const request = currentRequest(pool);
  if (!task || !request) return;
  pool.goal = task.brief = request.outcome;
  pool.authority = request.authority;
  pool.state = 'running';
  task.state = 'queued';
  task.queuedAt = Date.now();
  delete task.answer;
  delete task.summary;
  delete task.outcome;
  delete task.question;
  delete task.accepted;
  delete task.finishedAt;
  delete pool.result;
}

export class NoCoordinatorProgress extends Error {}

export function missingConclusion(pool: Pool) {
  const records = composeRecords(members(pool));
  const question = `Coordinator produced no result. ${records.summary}\n${records.evidence.join('\n')}\n${records.remaining}`.slice(0, 7800);
  pool.result = { ...records, decision: 'Coordinator produced no result. Decide how to proceed.' };
  return question;
}

function limitReached(pool: Pool, task: Item, emptyPasses = 0) {
  if (emptyPasses < 6) return false;
  task.state = 'blocked';
  task.question = missingConclusion(pool);
  alertLead(pool, task.question);
  return true;
}

export function checkPlan(pool: Pool, item: Item, report: Report) {
  const lead = coordinatorTask(pool);
  if (item !== lead) {
    if (report.result || report.decisions?.length || (lead && (report.target || (report.tasks.length && report.state !== 'done')))) throw new Error('Only the squad coordinator can plan or conclude work.');
    return;
  }
  if (!report.decisions?.length && (report.state === 'done' || report.state === 'waiting' || report.state === 'progress')) requireAnswers(pool);
  if (report.state === 'waiting') {
    const [problem] = impossibleDependencies(pool);
    if (problem) throw new Error(problem);
    const open = members(pool).filter(t => t.attempt || t.state === 'queued');
    const ids = report.waitingOn ?? [];
    if (!open.length || ids.some(id => !open.some(t => t.key === id || t.attempt?.sessionId === id || `${shownId(pool.poolId)}/${t.key}` === id))) {
      throw new Error('waitingOn needs an active or queued member task key from this squad, squad_…/key or its current session ID (ses_…). Omit it for all open work. If none remains, submit the result or resolve pending decisions.');
    }
  }
  if (report.target || item.attempt?.requestedHelp) throw new Error('Ask the lead one question or assign a task.');
  if (report.state === 'done' && (report.question || report.outcome === 'blocked' || report.outcome === 'ready')) throw new Error('Use needs-decision for a lead question.');
  if (report.state !== 'done') {
    if (report.result || report.tasks.length || report.decisions?.length) throw new Error('Use state done to plan or conclude.');
    return;
  }
  if (report.result) {
    if (report.tasks.length || report.decisions?.length || pool.changedInstructions || members(pool).some(t =>
      t.attempt || t.question || t.state === 'queued' || t.state === 'blocked' || t.escalated)) {
      throw new Error('Resolve open work and read new instructions before concluding.');
    }
    if (!report.evidence.length || (report.result.conclusion !== 'met' && !report.result.remaining)) throw new Error('Give evidence and name any remaining work.');
  } else if (!report.decisions?.length && !report.tasks.length) {
    throw new NoCoordinatorProgress('Send new tasks, decisions or a result with conclusion.');
  }
}

export function requireAnswers(pool: Pool) {
  const pending = members(pool).find(t => t.question && !reservedForLead(pool, t));
  if (pending) throw new NoCoordinatorProgress(`Answer the pending question of ${pending.key} first`);
}

export function protectCoordinator(pool: Pool, task: Task) {
  if (pool.requests && (task.key === coordinator || task.role === coordinator || task.worker === coordinator ||
    task.verifies === coordinator || task.dependsOn.includes(coordinator) || pool.roles.some(r => r.name === task.role && r.worker === coordinator))) {
    throw new Error('The coordinator has its own session and cannot be assigned member work.');
  }
}

export function reconcileCoordinator(pool: Pool) {
  const task = coordinatorTask(pool);
  const request = currentRequest(pool);
  if (!task || !request || pool.state === 'stopping' || pool.state === 'stopped') return;
  const reserved = members(pool).filter(t => t.question && reservedForLead(pool, t));
  const events = pool.outbox.filter(n => n.key && n.key !== coordinator && !reserved.some(t => t.key === n.key));
  pool.outbox = pool.outbox.filter(n => !events.includes(n));
  if (events.length) pool.changedInstructions = true;
  if (task.state !== 'done') return;
  const report = task.history?.at(-1)?.report;
  if (report?.result && !pool.changedInstructions && !members(pool).some(t => t.attempt || t.state === 'queued' || t.question)) {
    pool.outbox = pool.outbox.filter(n => n.kind !== 'stall');
    const closures = members(pool).flatMap(t => t.closed && (t.batch ?? 1) === request.batch ? [{ key: t.key, reason: t.closed }] : []);
    pool.result = request.result = { ...report.result, summary: report.summary, evidence: report.evidence, source: 'coordinator', at: Date.now() };
    if (closures.length) pool.result.closures = closures;
    pool.outbox.push({ id: createMessageId(Date.now()), kind: 'result',
      text: `Squad ${shownId(pool.poolId)}#${request.batch}: ${request.outcome}\n${resultText(request.result)}` });
    if (currentRequest(pool)) startRequest(pool);
    else pool.state = 'done';
    return;
  }
  if (pool.state === 'done') pool.state = 'running';
  if (request.passPending) {
    delete request.passPending;
    request.emptyPasses = (request.emptyPasses ?? 0) + 1;
    if (limitReached(pool, task, request.emptyPasses)) return;
  }
  const work = members(pool);
  const pending = work.some(t => t.question && !reserved.includes(t));
  if (pool.changedInstructions || pending || impossibleDependencies(pool).length || (!reserved.length && work.every(t => !t.attempt && t.state !== 'queued'))) {
    task.state = 'queued';
    task.queuedAt = Date.now();
    delete task.finishedAt;
  }
}

export function resultText(result: NonNullable<Pool['result']>) {
  return [`${result.conclusion}: ${result.summary}`, ...result.evidence, ...(result.closures ?? []).map(t => `Closed ${t.key}: ${t.reason}`), result.remaining && `Remaining: ${result.remaining}`,
    result.decision && `Decision: ${result.decision}`].filter(Boolean).join('\n');
}

export function alertLead(pool: Pool, question: string) {
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'question', key: coordinator,
    text: `Squad ${shownId(pool.poolId)}: ${question}\nReply with squad.answer {squadId:"${shownId(pool.poolId)}",answer}.` });
}
