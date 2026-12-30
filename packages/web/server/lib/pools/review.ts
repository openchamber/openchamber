import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { poolSchema } from './contracts.js';
import { members } from './coordinator.js';
import { eligibleTasks, resourcesFor, type Held } from './queue.js';

export function poolDemand(db: SqliteConnection, owner: string, poolId: string, revision: number) {
  const row = db.get('SELECT body FROM pools WHERE owner=? AND id=?', [owner, poolId]);
  if (!row) return null;
  const pool = poolSchema.parse(JSON.parse(z.string().parse(row.body)));
  if (pool.revision !== revision) return null;
  const resources = pool.tasks.flatMap((task) => task.state === 'queued' ? resourcesFor(task) : []);
  const held: Held = new Map(resources.length ? db.all(`SELECT resource.value AS name,p.id AS pool,json_extract(task.value,'$.key') AS key FROM pools p,
    json_each(p.body,'$.tasks') task, json_each(json_array(
      json_extract(task.value,'$.resources'),
      json_extract(task.value,'$.phases['||COALESCE(json_extract(task.value,'$.phaseIndex'),0)||'].resources')
    )) names, json_each(names.value) resource
    WHERE p.active=1 AND json_extract(task.value,'$.attempt') IS NOT NULL
    AND resource.value IN (SELECT value FROM json_each(?))`, [JSON.stringify(resources)])
      .map((value) => [String(value.name), { poolId: String(value.pool), key: String(value.key) }]) : []);
  const work = members(pool);
  const ready = [...eligibleTasks(pool, held)].filter(({ item }) => work.includes(item));
  const running = work.filter((task) => task.attempt).length;
  return {
    approvedConcurrency: pool.limit, running, ready: ready.length,
    blocked: work.filter((task) => task.state === 'blocked').length,
    queued: work.filter((task) => task.state === 'queued').length,
    candidates: ready.slice(0, 6).map(({ item, profile }) => ({
      key: item.key, role: profile.name, roleLimit: profile.limit ?? pool.limit,
      outcome: item.brief.slice(0, 240), authority: item.authority?.slice(0, 200), verifies: item.verifies,
      acceptance: item.acceptance?.slice(0, 200), resources: resourcesFor(item).slice(0, 6),
    })),
  };
}
