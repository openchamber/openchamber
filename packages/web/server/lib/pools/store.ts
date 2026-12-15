import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { poolSchema, poolState, type Pool } from './contracts.js';
import { projection } from './queue.js';
import { latest, page, publish } from './knowledge.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';

const row = z.object({ body: z.string() });
const summary = z.object({
  poolId: z.string(), goal: z.string(), state: poolState, revision: z.number(),
  total: z.number(), done: z.number(), running: z.number(), blocked: z.number(),
  questions: z.array(z.object({ key: z.string(), question: z.string() })),
});
function decode(body: string) {
  return poolSchema.parse(JSON.parse(body));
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
  function details(sessionId: string, poolId: string, key?: string) {
    const found = open().get('SELECT body FROM pools WHERE owner=? AND id=?', [sessionId, poolId]);
    if (!found) throw new OpenChamberControlError('Pool not found for this lead', 404);
    const pool = decode(row.parse(found).body);
    const { revision, tasks } = pool;
    if (key) {
      const task = tasks.find(item => item.key === key);
      if (!task) throw new OpenChamberControlError('Pool task not found', 404);
      const { brief, acceptance, dependsOn, resources, question, answer, summary, evidence, attempt } = task;
      return { sessionId, poolId, revision, key, brief, acceptance, dependsOn, resources, question, answer,
        summary: attempt ? undefined : summary, evidence: attempt ? undefined : evidence };
    }
    const completed = new Set(tasks.filter(task => task.state === 'done').map(task => task.key));
    return { sessionId, poolId, revision, tasks: tasks.map(task => {
      const { attempt, key, state, role, brief, question } = task;
      const machine = attempt ? attempt.placed : task.machine;
      const worker = attempt ? attempt.sessionId : task.machine === undefined ? undefined : task.sessionId;
      return { key, state, role, brief: brief.slice(0, 240), question: question?.slice(0, 240),
        waiting: state === 'queued' ? task.dependsOn.filter(id => !completed.has(id)).slice(0, 3) : [],
        model: attempt ? attempt.profile.model : task.model,
        sessionId: worker, machine: machine?.name, machineId: machine?.nodeId };
    }) };
  }
  function transaction<T>(change: (save: (pool: Pool) => void) => T) {
    const db = open();
    return db.transaction(() => change((pool) => {
      pool.revision++;
      if (pool.knowledge.length) {
        publish(db, pool.poolId, pool.knowledge);
        pool.knowledge = [];
      }
      const body = JSON.stringify(poolSchema.parse(pool));
      const live = pool.outbox.length > 0 || pool.state !== 'done' && pool.state !== 'stopped';
      db.run('INSERT INTO pools VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=excluded.active,body=excluded.body,summary=excluded.summary',
        [pool.poolId, pool.owner, Number(live), body, JSON.stringify(projection(pool))]);
    }));
  }
  return { active, owned, get, transaction, details,
    latest: (id: string) => latest(open(), id),
    page: (id: string, input: Parameters<typeof page>[2]) => page(open(), id, input),
    exists, close() { connection?.close(); connection = undefined; } };
}
