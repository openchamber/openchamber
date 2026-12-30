import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { intervalSchema, itemSchema, outcome, poolMessages, poolSchema, poolState, unitResult, type Item, type Pool, type Report } from './contracts.js';
import { blockers, dependenciesFor, dependencyMet, eligibleTasks, projection, resourcesFor, taskTotals } from './queue.js';
import { occupiedNames, queueReason, reasonSchema } from './queue-reasons.js';
import { hasMessages, publicMessage } from './messaging.js';
import { memberResult } from './member-wait.js';
import { readArtifact, saveArtifacts } from './artifacts.js';
import { latest, page, publish, publishTeam, teamFacts } from './knowledge.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';
import { reconcileCoordinator } from './coordinator.js';
import { coordinatorTitle, namePool, readable, squadTitle, taskTitle } from './titles.js';
import { composeResult, manualBatches } from './unit-result.js';

const row = z.object({ body: z.string() });
const summary = z.object({
  poolId: z.string(), goal: z.string(), state: poolState, revision: z.number(),
  closedAt: z.number().optional(),
  title: z.string().optional(), summary: z.string().optional(), outcome: outcome.optional(), accepted: z.number().optional(),
  followUps: z.array(itemSchema.pick({ key: true, title: true, followUp: true }).required({ followUp: true })).optional(),
  total: z.number(), done: z.number(), running: z.number(), blocked: z.number(), queued: z.number().optional(),
  issues: z.number().optional(), updatedAt: z.number().optional(),
  startedAt: z.number().optional(), tokens: z.number().optional(),
  questions: z.array(z.object({ key: z.string(), question: z.string() })),
});
const parseBody = (body: string): Pool => namePool(poolSchema.parse(JSON.parse(body)));
const isLive = (pool: Pool) => pool.outbox.length > 0 || pool.state !== 'done' && pool.state !== 'stopped';
function withLegacyVerify(pool: Pool) {
  if (!pool.explicitVerification) {
    for (const task of pool.tasks) if (task.role === 'verify') task.legacyVerify = true;
  }
  return pool;
}

const planSchema = z.object({
  owner: z.string().optional(), title: z.string().optional(),
  pid: z.number().optional(), stopping: z.boolean(), delivery: z.boolean(), ready: z.boolean(),
  workers: z.array(z.object({
    title: z.string().optional(),
    key: z.string().optional(), fence: z.string(), admitted: z.boolean(), sessionId: z.string().optional(), resources: z.array(z.string()),
    machine: z.object({ nodeId: z.string(), name: z.string(), directory: z.string() }).optional(),
  })),
});
export type PoolPlan = z.infer<typeof planSchema> & { id: string };
function planFor(pool: Pool) {
  return {
    owner: pool.owner, title: pool.title,
    pid: pool.pid, stopping: pool.state === 'stopping' || pool.tasks.some(item => item.attempt?.resolution),
    delivery: pool.outbox.length > 0 || hasMessages(pool) || pool.tasks.some(t => t.attempt && memberResult(pool, t.attempt)),
    ready: !eligibleTasks(pool, new Map()).next().done,
    workers: pool.tasks.flatMap(item => item.attempt ? [{
      key: item.key, title: item.title, fence: item.attempt.fence, admitted: item.attempt.admitted, sessionId: item.attempt.sessionId,
      machine: item.attempt.placed, resources: resourcesFor(item),
    }] : []),
  };
}
function taskFields(task: Item) {
  const { title, accepted, dependsOn, verifies, followUp, spent, attempt, history, reworks, reason } = task;
  const intervals = history?.map(entry => intervalSchema.parse(entry)) ?? [];
  if (attempt) {
    intervals.push({
      attempt: task.attempts, startedAt: attempt.claimedAt, worker: attempt.worker, model: attempt.profile.model,
      phase: task.phases?.[task.phaseIndex ?? 0]?.name, sessionId: attempt.sessionId,
      machine: attempt.placed?.name, machineId: attempt.placed?.nodeId,
    });
  }
  const report = attempt ? attempt.report : task;
  const worker = attempt ? attempt.worker : history?.at(-1)?.worker ?? task.worker;
  return { title, accepted, dependsOn, verifies, followUp, spent, worker, reworks, reason,
    dependencyConditions: task.dependencyConditions, escalated: task.escalated,
    outcome: report?.outcome, summary: report?.summary, intervals: intervals.length ? intervals : undefined };
}
function queueFor(pool: Pool) {
  return pool.tasks.map(task => {
    const { attempt, key, state, role, brief, question, startedAt, finishedAt, attempts } = task;
    const machine = attempt ? attempt.placed : task.machine;
    const sessionId = attempt ? attempt.sessionId : task.machine === undefined ? undefined : task.sessionId;
    const fields = taskFields(task);
    const dependencies = dependenciesFor(pool, task);
    return { ...fields, key, state, role, startedAt, finishedAt, attempts, dependencies,
      reasons: state === 'queued' ? blockers(pool, task, new Map()).map(b => queueReason(pool, b)) : undefined,
      required: state === 'queued' ? resourcesFor(task) : undefined,
      brief: brief.slice(0, 240), question: question?.slice(0, 240), summary: fields.summary?.slice(0, 240),
      waiting: state === 'queued' ? dependencies.filter(id => !dependencyMet(pool, task, id)).slice(0, 3) : [],
      model: attempt ? attempt.profile.model : task.model,
      sessionId, machine: machine?.name, machineId: machine?.nodeId };
  });
}
const queueSchema = z.array(itemSchema.pick({
  key: true, state: true, role: true, sessionId: true, model: true, title: true, worker: true, outcome: true,
  accepted: true, dependsOn: true, verifies: true, followUp: true, spent: true,
  dependencyConditions: true, escalated: true,
  reworks: true, reason: true, startedAt: true, finishedAt: true, attempts: true,
}).extend({
  dependencies: z.array(z.string()), intervals: z.array(intervalSchema).optional(), summary: z.string().optional(),
  brief: z.string(), question: z.string().optional(), waiting: z.array(z.string()),
  reasons: z.array(reasonSchema).optional(), required: z.array(z.string()).optional(),
  machine: z.string().optional(), machineId: z.string().optional(),
}));
const scheduleVersion = 6;
const scheduleJoin = `LEFT JOIN pool_schedule s ON s.id=p.id AND s.revision=json_extract(p.summary,'$.revision')
  AND json_extract(s.plan,'$.version')=${scheduleVersion}`;
function indexPool(db: SqliteConnection, pool: Pool) {
  db.run('INSERT OR REPLACE INTO pool_schedule(id,revision,plan,queue) VALUES(?,?,?,?)',
    [pool.poolId, pool.revision, JSON.stringify({ version: scheduleVersion, messageCount: pool.messages.length, messageRevision: pool.messageRevision, ...planFor(pool) }), JSON.stringify(queueFor(pool))]);
}

function publicReport({ state, summary, evidence, outcome, findings, artifacts, waitingFor, waitingOn, minutes, waitOver, leftRunning }: Report) {
  return { state, summary, evidence, outcome, findings, artifacts, waitingFor, waitingOn, minutes, waitOver, leftRunning };
}

function taskDetails(task: Item) {
  const report = task.attempt ? task.attempt.report : task;
  return {
    ...taskFields(task),
    key: task.key, brief: task.brief, authority: task.authority, acceptance: task.acceptance, resources: task.resources, phases: task.phases,
    question: task.question, answer: task.answer, decisions: task.decisions,
    evidence: report?.evidence, findings: report?.findings, artifacts: report?.artifacts,
    updates: task.attempt?.updates?.map(publicReport),
    history: task.history?.map(entry => ({
      ...intervalSchema.parse(entry), updates: entry.updates?.map(publicReport),
      report: entry.report && publicReport(entry.report),
    })),
  };
}

export function createPoolStore(dataDir: string) {
  let connection: SqliteConnection | undefined;
  const open = () => connection ??= openOrchestrator(dataDir);
  const checkedBodies = new Map<string, { body: string; checked: string }>();
  const decode = (body: string, id?: string) => {
    const known = id === undefined ? undefined : checkedBodies.get(id);
    if (known?.body === body) {
      const pool: Pool = JSON.parse(known.checked);
      return withLegacyVerify(pool);
    }
    const pool = parseBody(body);
    if (id !== undefined && isLive(pool)) checkedBodies.set(id, { body, checked: JSON.stringify(pool) });
    return withLegacyVerify(pool);
  };
  const exists = () => Boolean(connection) || hasOrchestrator(dataDir, 'pools');
  const active = () => !exists() ? [] : open().all('SELECT body FROM pools WHERE active=1 ORDER BY rowid').flatMap(value => {
    try {
      return [decode(row.parse(value).body)];
    } catch (error) {
      console.warn('[pools] skipping a stored squad that cannot be read:', error instanceof Error ? error.message.slice(0, 300) : error);
      return [];
    }
  });
  const legacyTotals = new Map<string, ReturnType<typeof taskTotals> & { revision: number }>();
  const owned = (owner: string, overview = false) => !exists() ? [] : open().all('SELECT summary AS body FROM pools WHERE owner=? ORDER BY rowid DESC', [owner])
    .map(value => {
      const saved = summary.parse(JSON.parse(row.parse(value).body));
      saved.title = squadTitle(saved);
      if (saved.followUps?.some(item => !readable(item.title, item.key))) {
        const pool = get(saved.poolId);
        if (pool?.owner === owner) saved.followUps = projection(pool).followUps;
      }
      if (!overview || saved.tokens !== undefined) return saved;
      let totals = legacyTotals.get(saved.poolId);
      if (totals?.revision !== saved.revision) {
        const pool = get(saved.poolId);
        if (!pool || pool.owner !== owner || pool.revision !== saved.revision) return saved;
        totals = { ...taskTotals(pool), revision: saved.revision };
        legacyTotals.set(saved.poolId, totals);
      }
      return { ...saved, ...totals };
    });
  const get = (id: string) => {
    const value = open().all('SELECT body FROM pools WHERE id=?', [id])[0];
    return value ? decode(row.parse(value).body, id) : null;
  };
  function plans(poolId?: string) {
    if (!exists()) return [];
    const sql = `SELECT p.id,s.plan FROM pools p ${scheduleJoin} WHERE `;
    const rows = poolId ? open().all(sql + 'p.id=?', [poolId]) : open().all(sql + 'p.active=1 ORDER BY p.rowid');
    return rows.flatMap(({ id, plan }) => {
      const key = z.string().parse(id);
      if (isString(plan)) return [{ id: key, ...planSchema.parse(JSON.parse(plan)) }];
      const pool = get(key);
      return pool ? [{ id: key, ...planFor(pool) }] : [];
    });
  }
  function details(sessionId: string, poolId: string, key?: string, selectedKey?: string, artifactId?: string, messages?: boolean) {
    if (messages) {
      const result = open().get(`SELECT json_extract(body,'$.revision') AS revision, json_extract(body,'$.messages') AS messages
        FROM pools WHERE owner=? AND id=?`, [sessionId, poolId]);
      if (!result) throw new OpenChamberControlError('Squad not found for this lead', 404);
      const entries = poolMessages.parse(JSON.parse(z.string().parse(result.messages ?? '[]')));
      return { sessionId, poolId, revision: z.number().parse(result.revision), messages: entries.map(publicMessage) };
    }
    if (key && artifactId) return readArtifact(open(), sessionId, poolId, key, artifactId);
    const read = () => open().get(`SELECT s.revision, json_extract(s.plan,'$.messageCount') AS messageCount, json_extract(s.plan,'$.messageRevision') AS messageRevision,
      CASE WHEN ? IS NULL THEN s.queue END AS queue,
      json_extract(p.body,'$.result') AS result, json_type(p.body,'$.requests') AS coordinated, json_extract(p.summary,'$.state') AS state,
      CASE WHEN ? IS NOT NULL THEN (SELECT json_extract(p.body,'$.tasks['||j.key||']')
        FROM json_each(s.queue) j WHERE json_extract(j.value,'$.key')=? LIMIT 1) END AS task
      FROM pools p ${scheduleJoin}
      WHERE p.owner=? AND p.id=?`, [key ?? null, key ?? selectedKey ?? null, key ?? selectedKey ?? null, sessionId, poolId]);
    let found = read();
    if (found?.revision === null) found = open().transaction(() => {
      const pool = get(poolId);
      if (pool?.owner === sessionId) indexPool(open(), pool);
      return read();
    });
    if (!found) throw new OpenChamberControlError('Squad not found for this lead', 404);
    const revision = z.number().parse(found.revision);
    const task = isString(found.task) ? itemSchema.parse(JSON.parse(found.task)) : undefined;
    if (task) task.title = found.coordinated && task.key === 'coordinator' ? coordinatorTitle : taskTitle(task);
    const details = task && { sessionId, poolId, revision, ...taskDetails(task) };
    if (!key) {
      const rows = queueSchema.parse(JSON.parse(z.string().parse(found.queue))).filter(t => !found.coordinated || t.key !== 'coordinator');
      const held = occupiedNames(sessionId, rows.some(t => t.required?.length) ? plans() : []);
      const tasks = rows.map(({ required, reasons, ...t }) => ({
        ...t, title: taskTitle(t), reasons: reasons?.concat(required?.flatMap(name => held.get(name) ?? []) ?? []),
      }));
      return { sessionId, poolId, revision, messageCount: z.number().int().nonnegative().optional().parse(found.messageCount ?? undefined),
        messageRevision: z.number().optional().parse(found.messageRevision ?? undefined),
        result: isString(found.result) ? unitResult.parse(JSON.parse(found.result)) : legacyResult(), tasks, details };
    }
    if (!details) throw new OpenChamberControlError('Squad task not found', 404);
    return details;

    function legacyResult() {
      if (found?.coordinated || !['done', 'stopped'].includes(String(found?.state))) return;
      const pool = get(poolId);
      return pool && composeResult(pool);
    }
  }
  function transaction<T>(change: (save: (pool: Pool) => void) => T) {
    const db = open();
    return db.transaction(() => change((pool) => {
      namePool(pool);
      reconcileCoordinator(pool);
      if (!pool.requests) {
        pool.result = composeResult(pool);
        pool.batches = manualBatches(pool);
      }
      pool.revision++;
      if (pool.knowledge.length) {
        publish(db, pool.poolId, pool.knowledge);
        pool.knowledgeNewest = latest(db, pool.poolId).newest;
        pool.knowledge = [];
      }
      const validated = poolSchema.parse(pool);
      const body = JSON.stringify(validated);
      indexPool(db, validated);
      const live = isLive(pool);
      if (live) checkedBodies.set(pool.poolId, { body, checked: body });
      else checkedBodies.delete(pool.poolId);
      db.run('INSERT INTO pools VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=excluded.active,body=excluded.body,summary=excluded.summary',
        [pool.poolId, pool.owner, Number(live), body, JSON.stringify(projection(pool))]);
    }));
  }
  return { active, owned, get, transaction, details, plans,
    approval: (owner: string) => {
      if (!exists()) return;
      const rows = open().all("SELECT DISTINCT json_extract(body,'$.approvedModels') AS models FROM pools WHERE owner=? LIMIT 2", [owner]);
      const value = rows.length === 1 && rows[0]?.models;
      if (isString(value)) return poolSchema.pick({ approvedModels: true }).parse({ approvedModels: JSON.parse(value) }).approvedModels;
    },
    saveArtifacts: (poolId: string, key: string, inputs: Parameters<typeof saveArtifacts>[3], captured: Parameters<typeof saveArtifacts>[4]) =>
      saveArtifacts(open(), poolId, key, inputs, captured),
    latest: (id: string) => latest(open(), id),
    teamFacts: (owner: string) => teamFacts(open(), owner),
    publishTeam: (pool: Pool, task: Item | undefined, key: string, text: string) => publishTeam(open(), pool, task, key, text),
    page: (id: string, input: Parameters<typeof page>[2]) => page(open(), id, input),
    exists, close() { connection?.close(); connection = undefined; checkedBodies.clear(); legacyTotals.clear(); } };
}
