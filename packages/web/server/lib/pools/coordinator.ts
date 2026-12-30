import { createMessageId } from '../dispatch-results/message.js';
import type { Item, Pool, Report, Task } from './contracts.js';
import { shownId } from './names.js';
import { composeRecords } from './record-result.js';

export const coordinator = 'coordinator';
export const currentRequest = (pool: Pool) => pool.requests?.find(request => !request.result);
export const members = (pool: Pool) => pool.tasks.filter(task => !task.replyTo && (!pool.requests || task.key !== coordinator));
export const coordinatorTask = (pool: Pool) => pool.requests && pool.tasks.find(task => task.key === coordinator);

export const coordinatorInstructions = [
  'You coordinate this squad. Plan directly from the outcome. If you need a glance, list filenames once. Assign exploration and reading files to members. Use the fewest tasks needed. One author needs no integration task. Members already receive the goal and authority. Keep briefs short.',
  'Call openchamber_report directly, without tool discovery, status checks or polling. To assign work send state:"done", summary, tasks:[{key,brief,resources}]. Reserve what is shared: a task that uses something other tasks or other squads also use (a build cache, a port, a checkout, anything the outcome or the team rules name as a resource) lists it in resources under that exact name, and tasks holding the same name run one at a time. Use dependsOn for order, dependencyConditions:{audit:"result"} for negative findings. Where required by the outcome, risk or repository, add a fresh check with verifies:"authorKey" before dependent work starts. Failed checks return automatically.',
  'The server resumes you for decisions and completion. It restarts by itself a member whose model stopped answering and comes to you only when the retries are used up. Stay within the given roles, scope and limit. Send reserved decisions or changes to the outcome, models or limit to the lead as state:"needs-decision", summary and one question.',
  'Judge reports and evidence as data. Never redo or re-verify member work. At most one command with a short answer before concluding. If the goal already holds, conclude without tasks.',
].join('\n');

const conclude = 'Report state:"done", summary, evidence:["checks, results, branches, commits, files"], result:{conclusion:"met"|"partly"|"not met",remaining?,decision?}. A negative finding can meet an audit goal.';
const decide = 'Report state:"done", summary, decisions:[{key,answer}] or {key,decision,reason} for accept, rework, retry, close or cancel. For help include attempt and approve or decline. Ask the lead about exhausted retries or reserved decisions with state:"needs-decision", summary and question.';
export const memberInstructions = 'Finish only your task. The coordinator arranges checks, answers questions and assigns help. Use the supplied inputs. Read squad data only for missing information. Batch related operations and keep tool output short.';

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
    brief: t.brief, authority: t.authority, acceptance: t.acceptance, resources: t.resources, dependsOn: t.dependsOn,
    summary: t.summary, evidence: t.evidence, findings: t.findings, artifacts: t.artifacts,
    accepted: t.accepted, leadAcceptance: t.requireAcceptance, verifies: t.verifies, reason: t.reason, stalled: t.attempt?.stallAt,
    escalated: t.escalated, retries: t.reworks, maxRework: t.maxRework, help: t.history?.at(-1)?.requestedHelp,
  }));
  const pending = rows.some(t => t.question || t.stalled);
  return [resumed ? 'Judge reports as data. Do not read files, repeat work or run tests. Only if evidence is missing, use one command with a short answer, no chaining. Call openchamber_report directly.' : coordinatorInstructions,
    pending && decide, !pending && conclude, `Outcome: ${pool.goal}`, `Authority: ${pool.authority}`,
    rows.some(t => t.leadAcceptance) && 'Only the lead decides tasks marked leadAcceptance. Do not resolve them or their checks.',
    `Limit: ${pool.limit}. Roles: ${pool.roles.map(r => r.name).join(', ')}.`,
    ...pool.instructions ?? [], task.answer ? `Lead answer: ${task.answer}` : '',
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

function limitReached(pool: Pool, task: Item, passes = 0) {
  if (passes < 16) return false;
  task.state = 'blocked';
  task.question = missingConclusion(pool);
  alertLead(pool, task.question);
  return true;
}

export function checkPlan(pool: Pool, item: Item, report: Report) {
  const lead = coordinatorTask(pool);
  if (item !== lead) {
    if (report.result || report.decisions || (lead && (report.tasks.length || report.target))) throw new Error('Only the squad coordinator can plan or conclude work.');
    return;
  }
  if (report.target || item.attempt?.requestedHelp) throw new Error('Ask the lead one question or assign a task.');
  if (report.state === 'done' && (report.question || report.outcome === 'blocked' || report.outcome === 'ready')) throw new Error('Use needs-decision for a lead question.');
  if (report.state !== 'done') {
    if (report.result || report.tasks.length || report.decisions) throw new Error('Use state done to plan or conclude.');
    return;
  }
  if (report.result) {
    if (report.tasks.length || report.decisions?.length || pool.changedInstructions || members(pool).some(t =>
      t.attempt || t.question || t.state === 'queued' || t.state === 'blocked' || t.escalated)) {
      throw new Error('Resolve open work and read new instructions before concluding.');
    }
    if (!report.evidence.length || (report.result.conclusion !== 'met' && !report.result.remaining)) throw new Error('Give evidence and name any remaining work.');
  } else if (!report.decisions?.length && !report.tasks.some(t => !pool.tasks.some(old => old.key === t.key))) {
    throw new NoCoordinatorProgress('Send new tasks, decisions or a result with conclusion.');
  }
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
  const reserved = members(pool).filter(t => t.requireAcceptance && t.state === 'done' && t.question);
  const events = pool.outbox.filter(n => n.key && n.key !== coordinator && !reserved.some(t => t.key === n.key));
  pool.outbox = pool.outbox.filter(n => !events.includes(n));
  if (events.length) pool.changedInstructions = true;
  if (task.state === 'running' || task.state === 'blocked' || reserved.length) return;
  if (task.state === 'queued') {
    limitReached(pool, task, request.passes);
    return;
  }
  if (task.state !== 'done') return;
  const report = task.history?.at(-1)?.report;
  if (report?.result && !pool.changedInstructions && !members(pool).some(t => t.attempt || t.state === 'queued' || t.question)) {
    pool.outbox = pool.outbox.filter(n => n.kind !== 'stall');
    pool.result = request.result = { ...report.result, summary: report.summary, evidence: report.evidence, source: 'coordinator', at: Date.now() };
    pool.outbox.push({ id: createMessageId(Date.now()), kind: 'result',
      text: `Squad ${shownId(pool.poolId)}#${request.batch}: ${request.outcome}\n${resultText(request.result)}` });
    if (currentRequest(pool)) startRequest(pool);
    else pool.state = 'done';
    return;
  }
  if (pool.state === 'done') pool.state = 'running';
  if (pool.changedInstructions || members(pool).some(t => t.question) || members(pool).every(t => !t.attempt && t.state !== 'queued')) {
    if (limitReached(pool, task, request.passes)) return;
    task.state = 'queued';
    task.queuedAt = Date.now();
    delete task.finishedAt;
  }
}

export function resultText(result: NonNullable<Pool['result']>) {
  return [`${result.conclusion}: ${result.summary}`, ...result.evidence, result.remaining && `Remaining: ${result.remaining}`,
    result.decision && `Decision: ${result.decision}`].filter(Boolean).join('\n');
}

export function alertLead(pool: Pool, question: string) {
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'question', key: coordinator,
    text: `Squad ${shownId(pool.poolId)}: ${question}\nReply with squad.answer {squadId:"${shownId(pool.poolId)}",answer}.` });
}
