import { z } from 'zod';
import { binding } from '../../native.js';
import { resourcesFor } from '../../pool-demand.js';
import { poolSchema, type Pool } from './contracts.js';
import type { Held } from '../../../contracts/lib/pools/queue.js';
import type { poolDemand as Demand } from '../../../contracts/lib/pools/review.js';

const demand = binding<(pool: Pool, held: Held) => ReturnType<typeof Demand>>('pools.demand');
const occupied = `SELECT resource.value AS name, p.id AS pool, json_extract(task.value,'$.key') AS key
  FROM pools p, json_each(p.body,'$.tasks') task, json_each(json_array(
    json_extract(task.value,'$.resources'),
    json_extract(task.value,'$.phases['||COALESCE(json_extract(task.value,'$.phaseIndex'),0)||'].resources')
  )) names, json_each(names.value) resource
  WHERE p.active=1 AND json_extract(task.value,'$.attempt') IS NOT NULL
  AND resource.value IN (SELECT value FROM json_each(?))`;
export const poolDemand: typeof Demand = (db, owner, id, revision) => {
  const row = db.get('SELECT body FROM pools WHERE owner=? AND id=?', [owner, id]);
  if (!row) return null;
  const pool = poolSchema.parse(JSON.parse(z.string().parse(row.body)));
  if (pool.revision !== revision) return null;
  const names = pool.tasks.filter(task => task.state === 'queued').flatMap(resourcesFor);
  const held = new Map<string, { poolId: string; key: string }>();
  if (names.length) for (const resource of db.all(occupied, [JSON.stringify(names)])) {
    held.set(String(resource.name), { poolId: String(resource.pool), key: String(resource.key) });
  }
  return demand(pool, held);
};
