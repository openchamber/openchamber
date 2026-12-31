import { z } from 'zod';
import { coordinatorTitle, namePool, readable, squadTitle, taskTitle } from './titles.js';
import { reconcileCoordinator } from './coordinator.js';
import { composeResult, manualBatches } from './unit-result.js';
import { occupiedNames, reasonSchema } from './queue-reasons.js';
import { binding } from '../../native.js';
import { projection, taskTotals } from '../../pool-summary.js';
import { publicMessage } from '../../pool-messages.js';
import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';
import { readArtifact, saveArtifacts } from './artifacts.js';
import { latest, page, publish, publishTeam, teamFacts } from './knowledge.js';
import { intervalSchema, itemSchema, outcome, poolMessages, poolSchema, poolState, unitResult, type Item, type Pool } from './contracts.js';
import type { createPoolStore as Create, PoolPlan } from '../../../contracts/lib/pools/store.js';
export type { PoolPlan } from '../../../contracts/lib/pools/store.js';

type Store = ReturnType<typeof Create>;
type Detail = Extract<ReturnType<Store['details']>, { brief: string }>;
type Database = ReturnType<typeof openOrchestrator>;
const optional = z.number().optional();
const text = z.string().optional();
const strings = z.array(z.string());
const summary = z.object({
  poolId: z.string(), goal: z.string(), state: poolState, revision: z.number(), closedAt: optional, title: text, summary: text,
  outcome: outcome.optional(), accepted: optional, total: z.number(), done: z.number(), running: z.number(), blocked: z.number(),
  queued: optional,
  followUps: z.array(itemSchema.pick({ key: true, title: true, followUp: true }).required({ followUp: true })).optional(),
  issues: optional, updatedAt: optional, startedAt: optional, tokens: optional,
  questions: z.array(z.object({ key: z.string(), question: z.string() })),
});
const plan = z.object({
  owner: text, title: text,
  pid: optional, stopping: z.boolean(), delivery: z.boolean(), ready: z.boolean(),
  workers: z.array(z.object({
    key: text, title: text, fence: z.string(), admitted: z.boolean(), sessionId: text, resources: strings,
    machine: z.object({ nodeId: z.string(), name: z.string(), directory: z.string() }).optional(),
  })),
});
const queue = z.array(itemSchema.pick({
  key: true, state: true, role: true, sessionId: true, model: true, title: true, worker: true, outcome: true,
  accepted: true, dependsOn: true, verifies: true, followUp: true, spent: true, dependencyConditions: true, escalated: true,
  reworks: true, reason: true, startedAt: true, finishedAt: true, attempts: true,
}).extend({
  dependencies: strings, intervals: z.array(intervalSchema).optional(), summary: text, brief: z.string(), question: text,
  waiting: strings, required: strings.optional(), reasons: z.array(reasonSchema).optional(), machine: text, machineId: text,
}));
type StoredRow = z.output<typeof queue>[number];
const queueRows = binding<(rows: StoredRow[], held: ReturnType<typeof occupiedNames>, coordinated: boolean) =>
  (Omit<StoredRow, 'required' | 'reasons'> & { reasons: StoredRow['reasons'] })[]>('squadPool.queueRows');
const interval = (row: NonNullable<Item['history']>[number]) => intervalSchema.parse(row);
const planFor = binding<(pool: Pool) => Omit<PoolPlan, 'id'>>('pools.plan');
const queueFor = binding<(pool: Pool, read: typeof interval) => z.output<typeof queue>>('pools.queue');
const taskDetails = binding<(task: Item, read: typeof interval) => Omit<Detail, 'poolId' | 'sessionId' | 'revision'>>('pools.detail');
const decode = binding<(pool: Pool) => Pool>('pools.decode');
const decoded = (pool: Pool) => namePool(decode(pool));
const scheduleVersion = 6;
const join = `LEFT JOIN pool_schedule s ON s.id=p.id AND s.revision=json_extract(p.summary,'$.revision')
  AND json_extract(s.plan,'$.version')=${scheduleVersion}`;
const live = (pool: Pool) => pool.outbox.length > 0 || (pool.state !== 'done' && pool.state !== 'stopped');
function index(db: Database, pool: Pool) {
  const schedule = { version: scheduleVersion, messageCount: pool.messages.length, messageRevision: pool.messageRevision, ...planFor(pool) };
  db.run('INSERT OR REPLACE INTO pool_schedule(id,revision,plan,queue) VALUES(?,?,?,?)',
    [pool.poolId, pool.revision, JSON.stringify(schedule), JSON.stringify(queueFor(pool, interval))]);
}
const missing = () => new OpenChamberControlError('Squad not found for this lead', 404);
const load = <T>(schema: z.ZodType<T>, body: ReturnType<Database['all']>[number][string] | undefined) =>
  schema.parse(JSON.parse(z.string().parse(body)));
export const createPoolStore: typeof Create = directory => {
  let connection: Database | undefined;
  const open = () => connection ??= openOrchestrator(directory);
  const exists = () => !!connection || hasOrchestrator(directory, 'pools');
  const bodies = new Map<string, { raw: string; checked: string }>();
  const totals = new Map<string, ReturnType<typeof taskTotals> & { revision: number }>();
  function get(id: string) {
    const row = open().get('SELECT body FROM pools WHERE id=?', [id]);
    if (!row) return null;
    const raw = z.string().parse(row.body);
    const cached = bodies.get(id);
    if (cached?.raw === raw) return decoded(JSON.parse(cached.checked));
    const pool = load(poolSchema, raw);
    if (live(pool)) bodies.set(id, { raw, checked: JSON.stringify(pool) });
    return decoded(pool);
  }
  const owned: Store['owned'] = (owner, overview = false) => {
    if (!exists()) return [];
    return open().all('SELECT summary FROM pools WHERE owner=? ORDER BY rowid DESC', [owner]).map(row => {
      const saved = load(summary, row.summary);
      saved.title = squadTitle(saved);
      if (saved.followUps?.some(item => !readable(item.title, item.key))) {
        const pool = get(saved.poolId);
        if (pool?.owner === owner) saved.followUps = projection(pool).followUps;
      }
      if (!overview || saved.tokens !== undefined) return saved;
      const { poolId, revision } = saved;
      let prior = totals.get(poolId);
      if (prior?.revision !== revision) {
        const pool = get(poolId);
        if (!pool || pool.owner !== owner || pool.revision !== revision) return saved;
        prior = { ...taskTotals(pool), revision };
        totals.set(poolId, prior);
      }
      return { ...saved, ...prior };
    });
  };
  const plans: Store['plans'] = poolId => {
    if (!exists()) return [];
    const select = `SELECT p.id,s.plan FROM pools p ${join} WHERE `;
    const rows = poolId ? open().all(select + 'p.id=?', [poolId]) : open().all(select + 'p.active=1 ORDER BY p.rowid');
    return rows.flatMap(row => {
      const id = z.string().parse(row.id);
      if (isString(row.plan)) return [{ id, ...load(plan, row.plan) }];
      const pool = get(id);
      return pool ? [{ id, ...planFor(pool) }] : [];
    });
  };
  const details: Store['details'] = (sessionId, poolId, key, selectedKey, artifactId, messages) => {
    const db = open();
    if (messages) {
      const row = db.get(`SELECT json_extract(body,'$.revision') AS revision, json_extract(body,'$.messages') AS messages
        FROM pools WHERE owner=? AND id=?`, [sessionId, poolId]);
      if (!row) throw missing();
      return { sessionId, poolId, revision: z.number().parse(row.revision), messages: load(poolMessages, row.messages ?? '[]').map(publicMessage) };
    }
    if (key && artifactId) return readArtifact(db, sessionId, poolId, key, artifactId);
    const target = key ?? selectedKey ?? null;
    const select = () => db.get(`SELECT s.revision, json_extract(s.plan,'$.messageCount') AS messageCount,
      json_extract(s.plan,'$.messageRevision') AS messageRevision, json_extract(p.body,'$.result') AS result,
      json_type(p.body,'$.requests') AS coordinated, json_extract(p.summary,'$.state') AS state,
      CASE WHEN ? IS NULL THEN s.queue END AS queue,
      CASE WHEN ? IS NOT NULL THEN (SELECT json_extract(p.body,'$.tasks['||j.key||']')
        FROM json_each(s.queue) j WHERE json_extract(j.value,'$.key')=? LIMIT 1) END AS task
      FROM pools p ${join} WHERE p.owner=? AND p.id=?`, [key ?? null, target, target, sessionId, poolId]);
    let row = select();
    if (row?.revision === null) row = db.transaction(() => {
      const pool = get(poolId);
      if (pool?.owner === sessionId) index(db, pool);
      return select();
    });
    if (!row) throw missing();
    const base = { sessionId, poolId, revision: z.number().parse(row.revision) };
    const task = isString(row.task) ? load(itemSchema, row.task) : undefined;
    if (task) task.title = row.coordinated && task.key === 'coordinator' ? coordinatorTitle : taskTitle(task);
    const selected = task && { ...base, ...taskDetails(task, interval) };
    if (!key) {
      const rows = load(queue, row.queue);
      const held = occupiedNames(sessionId, rows.some(item => item.required?.length) ? plans() : []);
      const legacy = !row.coordinated && (row.state === 'done' || row.state === 'stopped') && !isString(row.result) ? get(poolId) : undefined;
      return { ...base, messageCount: z.number().int().nonnegative().optional().parse(row.messageCount ?? undefined),
        messageRevision: optional.parse(row.messageRevision ?? undefined),
        result: isString(row.result) ? load(unitResult, row.result) : legacy && composeResult(legacy),
        tasks: queueRows(rows, held, !!row.coordinated), details: selected };
    }
    if (!selected) throw new OpenChamberControlError('Squad task not found', 404);
    return selected;
  };
  function save(pool: Pool) {
    namePool(pool);
    reconcileCoordinator(pool);
    if (!pool.requests) {
      pool.result = composeResult(pool);
      pool.batches = manualBatches(pool);
    }
    const db = open();
    const { poolId, owner, knowledge } = pool;
    pool.revision++;
    if (knowledge.length) {
      publish(db, poolId, knowledge);
      pool.knowledgeNewest = latest(db, poolId).newest;
      pool.knowledge = [];
    }
    const valid = poolSchema.parse(pool);
    const raw = JSON.stringify(valid);
    index(db, valid);
    const active = live(pool);
    if (active) bodies.set(poolId, { raw, checked: raw });
    else bodies.delete(poolId);
    db.run(`INSERT INTO pools VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET active=excluded.active,body=excluded.body,summary=excluded.summary`,
    [poolId, owner, Number(active), raw, JSON.stringify(projection(pool))]);
  }
  return {
    get, exists, plans, owned, details,
    active: () => !exists() ? [] : open().all('SELECT body FROM pools WHERE active=1 ORDER BY rowid').flatMap(row => {
      try {
        return [decoded(load(poolSchema, row.body))];
      } catch (error) {
        console.warn('[pools] skipping a stored squad that cannot be read:', error instanceof Error ? error.message.slice(0, 300) : error);
        return [];
      }
    }),
    transaction: change => open().transaction(() => change(save)),
    teamFacts: owner => teamFacts(open(), owner),
    publishTeam: (pool, task, key, value) => publishTeam(open(), pool, task, key, value),
    approval(owner) {
      if (!exists()) return;
      const rows = open().all("SELECT DISTINCT json_extract(body,'$.approvedModels') AS models FROM pools WHERE owner=? LIMIT 2", [owner]);
      const value = rows.length === 1 && rows[0]?.models;
      if (isString(value)) return poolSchema.pick({ approvedModels: true }).parse({ approvedModels: JSON.parse(value) }).approvedModels;
    },
    latest: id => latest(open(), id),
    page: (id, input) => page(open(), id, input),
    saveArtifacts: (id, key, inputs, captured) => saveArtifacts(open(), id, key, inputs, captured),
    close() {
      connection?.close();
      connection = undefined;
      bodies.clear();
      totals.clear();
    },
  };
};
