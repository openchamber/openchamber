import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { poolSchema } from './contracts.js';
import { eligibleTasks, type Held } from './queue.js';

export function poolDemand(db: SqliteConnection, owner: string, poolId: string, revision: number) {
  const row = db.get('SELECT body FROM pools WHERE owner=? AND id=?', [owner, poolId]);
  if (!row) return null;
  const pool = poolSchema.parse(JSON.parse(z.string().parse(row.body)));
  if (pool.revision !== revision) return null;
  const resources = pool.tasks.flatMap((task) => task.state === 'queued' ? task.resources : []);
  const held: Held = new Map(resources.length ? db.all(`SELECT resource.value AS name,p.id AS pool,json_extract(task.value,'$.key') AS key FROM pools p,
    json_each(p.body,'$.tasks') task,json_each(task.value,'$.resources') resource
    WHERE p.active=1 AND json_extract(task.value,'$.attempt') IS NOT NULL
    AND resource.value IN (SELECT value FROM json_each(?))`, [JSON.stringify(resources)])
      .map((value) => [String(value.name), { poolId: String(value.pool), key: String(value.key) }]) : []);
  const ready = [...eligibleTasks(pool, held)];
  const running = pool.tasks.filter((task) => task.attempt).length;
  return {
    approvedConcurrency: pool.limit, running, ready: ready.length,
    blocked: pool.tasks.filter((task) => task.state === 'blocked').length,
    queued: pool.tasks.filter((task) => task.state === 'queued').length,
    candidates: ready.slice(0, 6).map(({ item, profile }) => ({
      key: item.key, role: profile.name, roleLimit: profile.limit ?? pool.limit,
      acceptance: item.acceptance?.slice(0, 200), resources: item.resources.slice(0, 6),
    })),
  };
}
