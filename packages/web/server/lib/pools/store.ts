import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { itemSchema, poolSchema, poolState, type Pool } from './contracts.js';
import { eligibleTasks, projection } from './queue.js';
import { latest, page, publish } from './knowledge.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';

const row = z.object({ body: z.string() });
const summary = z.object({
  poolId: z.string(), goal: z.string(), state: poolState, revision: z.number(),
  total: z.number(), done: z.number(), running: z.number(), blocked: z.number(),
  questions: z.array(z.object({ key: z.string(), question: z.string() })),
});
function decode(body: string) {
  return poolSchema.parse(JSON.parse(body));
}

const planSchema = z.object({
  pid: z.number().optional(), stopping: z.boolean(), delivery: z.boolean(), ready: z.boolean(),
  workers: z.array(z.object({
    key: z.string().optional(), fence: z.string(), admitted: z.boolean(), sessionId: z.string().optional(), resources: z.array(z.string()),
    machine: z.object({ nodeId: z.string(), name: z.string(), directory: z.string() }).optional(),
  })),
});
export type PoolPlan = z.infer<typeof planSchema> & { id: string };
function planFor(pool: Pool) {
  return {
    pid: pool.pid, stopping: pool.state === 'stopping', delivery: pool.outbox.length > 0,
    ready: !eligibleTasks(pool, new Map()).next().done,
    workers: pool.tasks.flatMap(({ key, attempt, resources }) => attempt ? [{
      key, fence: attempt.fence, admitted: attempt.admitted, sessionId: attempt.sessionId, machine: attempt.placed, resources,
    }] : []),
  };
}
function queueFor({ tasks }: Pool) {
  const completed = new Set(tasks.filter(task => task.state === 'done').map(task => task.key));
  return tasks.map(task => {
    const { attempt, key, state, role, brief, question } = task;
    const machine = attempt ? attempt.placed : task.machine;
    const worker = attempt ? attempt.sessionId : task.machine === undefined ? undefined : task.sessionId;
    return { key, state, role, brief: brief.slice(0, 240), question: question?.slice(0, 240),
      waiting: state === 'queued' ? task.dependsOn.filter(id => !completed.has(id)).slice(0, 3) : [],
      model: attempt ? attempt.profile.model : task.model,
      sessionId: worker, machine: machine?.name, machineId: machine?.nodeId };
  });
}
const queueSchema = z.array(itemSchema.pick({ key: true, state: true, role: true, sessionId: true, model: true }).extend({
  brief: z.string(), question: z.string().optional(), waiting: z.array(z.string()),
  machine: z.string().optional(), machineId: z.string().optional(),
}));
function indexPool(db: SqliteConnection, pool: Pool) {
  db.run('INSERT OR REPLACE INTO pool_schedule(id,revision,plan,queue) VALUES(?,?,?,?)',
    [pool.poolId, pool.revision, JSON.stringify(planFor(pool)), JSON.stringify(queueFor(pool))]);
}

export function createPoolStore(dataDir: string) {
  let connection: SqliteConnection | undefined;
  const open = () => connection ??= openOrchestrator(dataDir);
  const exists = () => Boolean(connection) || hasOrchestrator(dataDir, 'pools');
  const active = () => !exists() ? [] : open().all('SELECT body FROM pools WHERE active=1 ORDER BY rowid').map(value => decode(row.parse(value).body));
  const owned = (owner: string) => !exists() ? [] : open().all('SELECT summary AS body FROM pools WHERE owner=? ORDER BY rowid DESC', [owner])
    .map(value => summary.parse(JSON.parse(row.parse(value).body)));
  const get = (id: string) => {
    const value = open().all('SELECT body FROM pools WHERE id=?', [id])[0];
    return value ? decode(row.parse(value).body) : null;
  };
  function plans(poolId?: string) {
    if (!exists()) return [];
    const sql = `SELECT p.id,s.plan FROM pools p LEFT JOIN pool_schedule s ON s.id=p.id
      AND s.revision=json_extract(p.summary,'$.revision') WHERE `;
    const rows = poolId ? open().all(sql + 'p.id=?', [poolId]) : open().all(sql + 'p.active=1 ORDER BY p.rowid');
    return rows.flatMap(({ id, plan }) => {
      const key = z.string().parse(id);
      if (isString(plan)) return [{ id: key, ...planSchema.parse(JSON.parse(plan)) }];
      const pool = get(key);
      return pool ? [{ id: key, ...planFor(pool) }] : [];
    });
  }
  function details(sessionId: string, poolId: string, key?: string, selectedKey?: string) {
    const read = () => open().get(`SELECT s.revision, CASE WHEN ? IS NULL THEN s.queue END AS queue,
      CASE WHEN ? IS NOT NULL THEN (SELECT json_extract(p.body,'$.tasks['||j.key||']')
        FROM json_each(s.queue) j WHERE json_extract(j.value,'$.key')=? LIMIT 1) END AS task
      FROM pools p LEFT JOIN pool_schedule s ON s.id=p.id AND s.revision=json_extract(p.summary,'$.revision')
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
    const details = task && {
      sessionId, poolId, revision, key: task.key, brief: task.brief, acceptance: task.acceptance,
      dependsOn: task.dependsOn, resources: task.resources, question: task.question, answer: task.answer,
      summary: task.attempt ? undefined : task.summary, evidence: task.attempt ? undefined : task.evidence,
    };
    if (!key) return { sessionId, poolId, revision, tasks: queueSchema.parse(JSON.parse(z.string().parse(found.queue))), details };
    if (!details) throw new OpenChamberControlError('Squad task not found', 404);
    return details;
  }
  function transaction<T>(change: (save: (pool: Pool) => void) => T) {
    const db = open();
    return db.transaction(() => change((pool) => {
      pool.revision++;
      if (pool.knowledge.length) {
        publish(db, pool.poolId, pool.knowledge);
        pool.knowledge = [];
      }
      const validated = poolSchema.parse(pool);
      const body = JSON.stringify(validated);
      indexPool(db, validated);
      const live = pool.outbox.length > 0 || pool.state !== 'done' && pool.state !== 'stopped';
      db.run('INSERT INTO pools VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=excluded.active,body=excluded.body,summary=excluded.summary',
        [pool.poolId, pool.owner, Number(live), body, JSON.stringify(projection(pool))]);
    }));
  }
  return { active, owned, get, transaction, details, plans,
    latest: (id: string) => latest(open(), id),
    page: (id: string, input: Parameters<typeof page>[2]) => page(open(), id, input),
    exists, close() { connection?.close(); connection = undefined; } };
}
