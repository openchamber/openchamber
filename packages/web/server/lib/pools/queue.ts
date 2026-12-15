import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import { createMessageId } from '../dispatch-results/message.js';
import { parseJsonAnswer } from '../workflows/json-schema.js';
import { answerInput, changes, createInput, enqueueInput, report, type Item, type Pool, type Profile, type Task } from './contracts.js';
import type { latest } from './knowledge.js';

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
  if (pool.tasks.length > 200 || pool.roles.length > 32) throw new Error('A pool holds 200 tasks and 32 roles');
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
    pool.tasks.push({ ...input, source, state: 'queued', attempts: 0 });
  }
  validate(pool);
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
  if (!model) throw new Error('Approve a model before starting a pool');
  setRoles(pool, ['discover', 'execute', 'verify', 'integrate'].map(name => ({ name, model })));
  setRoles(pool, input.roles);
  enqueue(pool, input.tasks.length ? input.tasks : [{
    key: 'discovery', role: 'discover', brief: 'Break the goal into concrete tasks. Include verification and dependencies. Return tasks for other workers.',
    dependsOn: [], resources: [],
  }]);
  return pool;
}

export function remember(pool: Pool, values: string[], task?: Item) {
  for (const text of values) {
    pool.knowledge.push({ source: task?.key ?? 'owner', text, attempt: task?.attempts,
      sessionId: task ? task.attempt?.sessionId ?? task.sessionId : pool.owner });
  }
}

export function mutate(pool: Pool, action: string, raw: JsonValue | undefined) {
  if (pool.state !== 'running' && pool.state !== 'paused') throw new Error('This pool is closing or finished');
  switch (action) {
    case 'pool.configure': {
      const input = changes.parse(raw);
      if (input.expectedRevision !== undefined && pool.revision !== input.expectedRevision) throw new Error('Pool changed. Read pool.status again');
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
    case 'pool.enqueue': enqueue(pool, enqueueInput.parse(raw).tasks); break;
    case 'pool.answer': {
      const input = answerInput.parse(raw);
      const task = pool.tasks.find(t => t.key === input.key && t.state === 'blocked');
      if (!task) throw new Error('No pending question for this key');
      task.answer = input.answer;
      delete task.question;
      task.state = 'queued';
      pool.outbox = pool.outbox.filter(n => n.key !== task.key);
      break;
    }
    case 'pool.pause': pool.state = 'paused'; break;
    case 'pool.resume': pool.state = 'running'; break;
    case 'pool.stop':
      pool.state = 'stopping';
      pool.outbox = [];
      for (const task of pool.tasks) {
        if (!task.attempt && task.state !== 'done') task.state = 'cancelled';
        delete task.question;
      }
      finish(pool);
      break;
    default: throw new Error('Unknown pool action');
  }
}

function finish(pool: Pool) {
  if (pool.state === 'stopping' && !pool.tasks.some(t => t.attempt)) pool.state = 'stopped';
  else if (pool.tasks.every(t => t.state === 'done')) pool.state = 'done';
  else return;
  const summaries = pool.tasks.map(t => `${t.key}: ${t.summary ?? t.state}`).join('\n');
  pool.outbox.push({ id: createMessageId(Date.now()), kind: 'result',
    text: `Pool ${pool.poolId} ${pool.state}. Read pool.result for evidence.\n${summaries.slice(-12000)}` });
}

function prompt(pool: Pool, item: Item, profile: Profile, recent: ReturnType<typeof latest>) {
  const dependencies = pool.tasks.filter(t => item.dependsOn.includes(t.key)).map(t => ({
    key: t.key, summary: t.summary, evidence: t.evidence,
  }));
  return [
    'You are a worker in a pool. Complete only the assignment below. Nobody answers in this session. Do not start sessions, pools or workflows.',
    'End with ONLY a JSON object: {"summary":"what you found or did","evidence":["verified result or artifact"],"knowledge":["fact to share"],"tasks":[{"key":"unique-id","role":"execute","brief":"work","dependsOn":[],"resources":[]}]}',
    'Omit unused arrays. To ask for help include "question":"..." and optionally "target":"role-name" (default owner). Use task keys as dependencies and identical resource names for exclusive access. Do not repeat tasks already known.',
    `Goal: ${pool.goal}`, `Role: ${profile.name}. ${profile.instructions ?? ''}`,
    `Available roles: ${pool.roles.map(r => r.name).join(', ')}. Existing keys: ${pool.tasks.map(t => t.key).join(', ')}`,
    `Task ${item.key}: ${item.brief}`, `Acceptance: ${item.acceptance ?? 'Report evidence of your result.'}`,
    `Owner answer: ${item.answer ?? ''}`, `Inputs: ${JSON.stringify(dependencies).slice(-32000)}`,
    `Shared facts: ${JSON.stringify(recent)}`,
    `During this task use openchamber pool.knowledge with poolId "${pool.poolId}" and pool:{knowledge?:["fact"],query?,after?,limit?}. Read omitted facts from after:0 or updates from after:${recent.facts.at(-1)?.id ?? 0}. When hasMore use the returned after. No wake is sent.`,
  ].join('\n');
}

export function* eligibleTasks(pool: Pool, held: Set<string>) {
  if (pool.state !== 'running') return;
  const running = pool.tasks.filter(t => t.attempt);
  if (running.length >= pool.limit) return;
  const done = new Set(pool.tasks.filter(t => t.state === 'done').map(t => t.key));
  for (const item of pool.tasks) {
    if (item.state !== 'queued' || item.resources.some(r => held.has(r)) || item.dependsOn.some(d => !done.has(d))) continue;
    const profile = pool.roles.find(r => r.name === item.role);
    if (!profile || running.filter(t => t.role === profile.name).length >= (profile.limit ?? pool.limit)) continue;
    yield { item, profile };
  }
}

export function claim(pool: Pool, held: Set<string>, recent: () => ReturnType<typeof latest> = () => ({ facts: [], newest: 0, omitted: 0 })) {
  for (const { item, profile } of eligibleTasks(pool, held)) {
    item.attempt = { fence: randomUUID(), profile, prompt: prompt(pool, item, profile, recent()), admitted: false };
    item.state = 'running';
    item.attempts++;
    return item;
  }
  return;
}

export function settle(pool: Pool, item: Item, text: string, failure?: string) {
  const placed = item.attempt?.placed;
  item.machine = placed ? { nodeId: placed.nodeId, name: placed.name } : null;
  item.sessionId = item.attempt?.sessionId;
  item.model = item.attempt?.profile.model;
  delete item.attempt;
  delete item.summary;
  delete item.evidence;
  if (pool.state === 'stopping') {
    item.state = 'cancelled';
    finish(pool);
    return;
  }
  if (!failure) {
    const result = report.parse(parseJsonAnswer(text)?.value);
    item.summary = result.summary;
    item.evidence = result.evidence;
    remember(pool, result.knowledge, item);
    enqueue(pool, result.tasks, item.key);
    if (result.question && result.target && result.target !== 'owner') {
      const key = `help-${randomUUID()}`;
      item.dependsOn.push(key);
      enqueue(pool, [{ key, brief: result.question, role: result.target, dependsOn: [], resources: [] }], item.key);
      item.state = 'queued';
      return;
    }
    failure = result.question;
    if (!failure && item.key === 'discovery' && item.role === 'discover' && pool.tasks.length === 1) failure = 'Discovery returned no work. What should the team investigate?';
    if (!failure && !result.evidence.length && !result.tasks.length) failure = 'The worker returned no evidence. What proof should it provide?';
  }
  if (failure) {
    item.state = 'blocked';
    item.question = failure.slice(0, 8000);
    pool.outbox.push({ id: createMessageId(Date.now()), kind: 'question', key: item.key,
      text: `Pool ${pool.poolId}, task ${item.key}: ${item.question}\nUse pool.answer with poolId and pool:{key,answer}.` });
  } else {
    item.state = 'done';
    finish(pool);
  }
}
