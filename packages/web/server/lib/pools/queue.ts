import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import { createMessageId } from '../dispatch-results/message.js';
import { answerInput, changes, createInput, enqueueInput, readReport, type Item, type Pool, type Profile, type Task, type Usage } from './contracts.js';
import type { latest } from './knowledge.js';
import { shownId } from './names.js';

export const totalTokens = (usage: Usage) => usage.input + usage.output + usage.reasoning + usage.cacheRead + usage.cacheWrite;

export function projection(pool: Pool) {
  const { poolId, goal, state, revision, tasks } = pool;
  const count = (value: Item['state']) => tasks.filter(t => t.state === value).length;
  return { poolId, goal, state, revision, total: tasks.length, done: count('done'), running: count('running'),
    blocked: count('blocked'), questions: tasks.flatMap(t => t.question ? [{ key: t.key, question: t.question }] : []) };
}

function validate(pool: Pool) {
  const byKey = new Map(pool.tasks.map(t => [t.key, t]));
  const complete = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (complete.has(id)) return;
    const task = byKey.get(id);
    if (!task) throw new Error(`Unknown dependency: ${id}`);
    if (visiting.has(id)) throw new Error(`Circular dependency: ${id}`);
    visiting.add(id);
    for (const dep of task.dependsOn) visit(dep);
    visiting.delete(id);
    complete.add(id);
  }
  if (pool.tasks.length > 200 || pool.roles.length > 32) throw new Error('A squad holds 200 tasks and 32 roles');
  for (const role of pool.roles) {
    if (!pool.approvedModels.includes(role.model)) throw new Error(`Model not approved: ${role.model}`);
  }
  for (const item of pool.tasks) {
    if (!pool.roles.some(r => r.name === item.role)) throw new Error(`Unknown role: ${item.role}`);
    visit(item.key);
  }
}

function enqueue(pool: Pool, tasks: Task[], source?: string) {
  for (const input of tasks) {
    const prior = pool.tasks.find(t => t.key === input.key);
    if (prior) {
      if (prior.brief !== input.brief || prior.role !== input.role || prior.acceptance !== input.acceptance ||
          prior.resources.join() !== input.resources.join() || prior.dependsOn.join() !== input.dependsOn.join()) {
        throw new Error(`Conflicting task key: ${input.key}`);
      }
      continue;
    }
    pool.tasks.push({ ...input, source, state: 'queued', attempts: 0, queuedAt: Date.now() });
  }
  validate(pool);
}

function requeue(task: Item) {
  task.state = 'queued';
  task.queuedAt = Date.now();
  delete task.finishedAt;
}

function setRoles(pool: Pool, profiles: Profile[]) {
  const roles = new Map(pool.roles.map(r => [r.name, r]));
  for (const profile of profiles) roles.set(profile.name, profile);
  pool.roles = [...roles.values()];
}

export function create(owner: string, directory: string, raw: z.input<typeof createInput>): Pool {
  const input = createInput.parse(raw);
  const pool: Pool = { ...input, version: 1, poolId: `pool_${randomUUID()}`, owner, directory, revision: 0, pid: process.pid,
    tasks: [], roles: [], state: 'running', knowledge: [], outbox: [] };
  const [model] = input.approvedModels;
  if (!model) throw new Error('Approve a model before starting a squad');
  setRoles(pool, ['discover', 'execute', 'verify', 'integrate'].map(name => ({ name, model })));
  setRoles(pool, input.roles);
  enqueue(pool, input.tasks.length ? input.tasks : [{
    key: 'discovery', role: 'discover', brief: 'Break the goal into concrete tasks. Include verification and dependencies. Return tasks for other workers.',
    dependsOn: [], resources: [],
  }]);
  return pool;
}

export function remember(pool: Pool, values: string[], task?: Item) {
  if (task?.attempt) task.attempt.progressAt = Date.now();
  for (const text of values) {
    pool.knowledge.push({ source: task?.key ?? 'owner', text, attempt: task?.attempts,
      sessionId: task ? task.attempt?.sessionId ?? task.sessionId : pool.owner });
  }
}

export function mutate(pool: Pool, action: string, raw: JsonValue | undefined) {
  if (pool.state !== 'running' && pool.state !== 'paused') throw new Error('This squad is closing or finished');
  switch (action) {
    case 'squad.configure': {
      const input = changes.parse(raw);
      if (input.expectedRevision !== undefined && pool.revision !== input.expectedRevision) throw new Error('Squad changed. Read squad.status again');
      if (input.approvedModels) pool.approvedModels = input.approvedModels;
      if (input.roles) setRoles(pool, input.roles);
      if (input.removeRoles) pool.roles = pool.roles.filter(role => !input.removeRoles?.includes(role.name));
      for (const replacement of input.tasks ?? []) {
        const task = pool.tasks.find(t => t.key === replacement.key);
        if (!task || (task.state !== 'queued' && task.state !== 'blocked')) throw new Error(`Only queued or blocked tasks can change: ${replacement.key}`);
        Object.assign(task, replacement);
        if (replacement.acceptance === undefined) delete task.acceptance;
      }
      if (input.limit) pool.limit = input.limit;
      validate(pool);
      break;
    }
    case 'squad.enqueue': enqueue(pool, enqueueInput.parse(raw).tasks); break;
    case 'squad.answer': {
      const input = answerInput.parse(raw);
      const task = pool.tasks.find(t => t.key === input.key && t.state === 'blocked');
      if (!task) throw new Error('No pending question for this key');
      task.answer = input.answer;
      delete task.question;
      requeue(task);
      pool.outbox = pool.outbox.filter(n => n.key !== task.key);
      break;
    }
    case 'squad.pause': pool.state = 'paused'; break;
    case 'squad.resume': pool.state = 'running'; break;
    case 'squad.stop':
      pool.state = 'stopping';
      pool.outbox = [];
      for (const task of pool.tasks) {
        if (!task.attempt && task.state !== 'done') {
          task.state = 'cancelled';
          task.finishedAt ??= Date.now();
        }
        delete task.question;
      }
      finish(pool);
      break;
    default: throw new Error('Unknown squad action');
  }
}

function finish(pool: Pool) {
  if (pool.state === 'stopping' && !pool.tasks.some(t => t.attempt)) pool.state = 'stopped';
  else if (pool.tasks.every(t => t.state === 'done')) pool.state = 'done';
  else return;
  const summaries = pool.tasks.map(t => `${t.key}: ${t.summary ?? t.state}`).join('\n');
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'result',
    text: `Squad ${shownId(pool.poolId)} ${pool.state}. Read squad.result for evidence.\n${summaries.slice(-12000)}` });
}

function prompt(pool: Pool, item: Item, profile: Profile, recent: ReturnType<typeof latest>) {
  const dependencies = pool.tasks.filter(t => item.dependsOn.includes(t.key)).map(t => ({
    key: t.key, summary: t.summary, evidence: t.evidence,
  }));
  return [
    'You are a worker in a squad. Complete only the assignment below. Nobody answers in this session. Do not start sessions, squads or workflows.',
    'While your own background command runs you may end a turn in plain text; its result wakes you. The JSON report ends the task.',
    'End the task with ONLY a JSON object: {"summary":"what you found or did","evidence":["verified result or artifact"],"knowledge":["fact to share"],"tasks":[{"key":"unique-id","role":"execute","brief":"work","dependsOn":[],"resources":[]}]}',
    'Omit unused arrays. To ask for help include "question":"..." and optionally "target":"role-name" (default owner). Use task keys as dependencies and identical resource names for exclusive access. Do not repeat tasks already known.',
    `Goal: ${pool.goal}`, `Role: ${profile.name}. ${profile.instructions ?? ''}`,
    `Available roles: ${pool.roles.map(r => r.name).join(', ')}. Existing keys: ${pool.tasks.map(t => t.key).join(', ')}`,
    `Task ${item.key}: ${item.brief}`, `Acceptance: ${item.acceptance ?? 'Report evidence of your result.'}`,
    `Owner answer: ${item.answer ?? ''}`, `Inputs: ${JSON.stringify(dependencies).slice(-32000)}`,
    `Shared facts: ${JSON.stringify(recent)}`,
    `During this task use openchamber squad.knowledge with squadId "${shownId(pool.poolId)}" and squad:{knowledge?:["fact"],query?,after?,limit?}. Read omitted facts from after:0 or updates from after:${recent.facts.at(-1)?.id ?? 0}. When hasMore use the returned after. No wake is sent.`,
  ].join('\n');
}

export interface Holder { poolId: string; key?: string | undefined }
export type Held = ReadonlyMap<string, Holder>;

export function heldResources(plans: { id: string; workers: { key?: string | undefined; resources: string[] }[] }[]) {
  return new Map(plans.flatMap(({ id, workers }) => workers.flatMap(({ key, resources }) =>
    resources.map((name): [string, Holder] => [name, { poolId: id, key }]))));
}

export type Blocker =
  | { reason: 'paused' }
  | { reason: 'squad-limit'; running: number; limit: number }
  | { reason: 'role-limit'; role: string; running: number; limit: number }
  | { reason: 'dependency'; key: string; state: Item['state'] | 'missing' }
  | { reason: 'resource'; name: string; squadId: string; key?: string | undefined };

export function blockers(pool: Pool, item: Item, held: Held): Blocker[] {
  const found: Blocker[] = [];
  const running = pool.tasks.filter(t => t.attempt);
  if (pool.state !== 'running') found.push({ reason: 'paused' });
  if (running.length >= pool.limit) found.push({ reason: 'squad-limit', running: running.length, limit: pool.limit });
  const profile = pool.roles.find(r => r.name === item.role);
  const limit = profile ? profile.limit ?? pool.limit : 0;
  const inRole = running.filter(t => t.role === item.role).length;
  if (inRole >= limit) found.push({ reason: 'role-limit', role: item.role, running: inRole, limit });
  for (const key of item.dependsOn) {
    const state = pool.tasks.find(t => t.key === key)?.state ?? 'missing';
    if (state !== 'done') found.push({ reason: 'dependency', key, state });
  }
  for (const name of item.resources) {
    const holder = held.get(name);
    if (holder) found.push({ reason: 'resource', name, squadId: shownId(holder.poolId), key: holder.key });
  }
  return found;
}

export function* eligibleTasks(pool: Pool, held: Held) {
  for (const item of pool.tasks) {
    if (item.state !== 'queued' || blockers(pool, item, held).length) continue;
    const profile = pool.roles.find(r => r.name === item.role);
    if (profile) yield { item, profile };
  }
}

export function claim(pool: Pool, held: Held, recent: () => ReturnType<typeof latest> = () => ({ facts: [], newest: 0, omitted: 0 })) {
  for (const { item, profile } of eligibleTasks(pool, held)) {
    item.attempt = { fence: randomUUID(), profile, prompt: prompt(pool, item, profile, recent()), admitted: false, claimedAt: Date.now() };
    item.state = 'running';
    item.startedAt ??= item.attempt.claimedAt;
    item.attempts++;
    return item;
  }
  return;
}

function spend(item: Item, usage: Usage | null | undefined) {
  if (!item.attempt?.sessionId) return;
  const { tokens, cost, missing } = item.spent ?? { tokens: 0, cost: 0, missing: Boolean(item.sessionId) };
  item.spent = { tokens: tokens + (usage ? totalTokens(usage) : 0), cost: cost + (usage?.cost ?? 0), missing: missing || !usage };
}

export function settle(pool: Pool, item: Item, text: string, failure?: string, usage?: Usage | null) {
  spend(item, usage);
  const placed = item.attempt?.placed;
  item.machine = placed ? { nodeId: placed.nodeId, name: placed.name } : null;
  item.sessionId = item.attempt?.sessionId;
  item.model = item.attempt?.profile.model;
  delete item.attempt;
  item.finishedAt = Date.now();
  delete item.summary;
  delete item.evidence;
  if (pool.state === 'stopping') {
    item.state = 'cancelled';
    finish(pool);
    return;
  }
  if (!failure) {
    const parsed = readReport(text);
    if (!parsed.success) throw parsed.error;
    const result = parsed.data;
    item.summary = result.summary;
    item.evidence = result.evidence;
    remember(pool, result.knowledge, item);
    enqueue(pool, result.tasks, item.key);
    if (result.question && result.target && result.target !== 'owner') {
      const key = `help-${randomUUID()}`;
      item.dependsOn.push(key);
      enqueue(pool, [{ key, brief: result.question, role: result.target, dependsOn: [], resources: [] }], item.key);
      requeue(item);
      return;
    }
    failure = result.question;
    if (!failure && item.key === 'discovery' && item.role === 'discover' && pool.tasks.length === 1) failure = 'Discovery returned no work. What should the squad investigate?';
    if (!failure && !result.evidence.length && !result.tasks.length) failure = 'The worker returned no evidence. What proof should it provide?';
  }
  if (failure) {
    item.state = 'blocked';
    item.question = failure.slice(0, 8000);
    pool.outbox.push({ id: createMessageId(Date.now()), kind: 'question', key: item.key,
      text: `Squad ${shownId(pool.poolId)}, task ${item.key}: ${item.question}\nUse squad.answer with squadId and squad:{key,answer}.` });
  } else {
    item.state = 'done';
    finish(pool);
  }
}
