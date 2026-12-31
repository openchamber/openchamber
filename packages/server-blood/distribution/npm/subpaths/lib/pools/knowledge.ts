import { z } from 'zod';
import { binding } from '../../native.js';
import { poolSchema, publication } from './contracts.js';
import type * as API from '../../../contracts/lib/pools/knowledge.js';

const fact = publication.extend({ id: z.number().int().positive() });
const stored = z.object({ id: z.number(), author: z.string(), text: z.string() });
type Row = ReturnType<Parameters<typeof API.page>[0]['all']>[number];
function decode(row: Row) {
  const { id, author, text } = stored.parse(row);
  return fact.parse({ ...z.looseObject({}).parse(JSON.parse(author)), id, text });
}
const project = binding<{
  (rows: Row[], read: typeof decode, limit: number, after: number): ReturnType<typeof API.page>;
  (rows: Row[], read: typeof decode): ReturnType<typeof API.latest>;
}>('pools.facts');
export const publish: typeof API.publish = (db, pool, entries) => {
  for (const { text, ...author } of entries) {
    db.run(`INSERT INTO pool_facts(pool,seq,body,author,search)
      VALUES(?,(SELECT coalesce(max(seq),0)+1 FROM pool_facts WHERE pool=?),?,?,?)
      ON CONFLICT(pool,body) DO NOTHING`, [pool, pool, text, JSON.stringify(author), `${author.source}\n${text}`.toLowerCase()]);
  }
};
export const importInlineKnowledge: typeof API.importInlineKnowledge = db => {
  for (const row of db.all('SELECT body FROM pools')) {
    const { poolId, knowledge } = poolSchema.parse(JSON.parse(z.string().parse(row.body)));
    if (!knowledge.length) continue;
    publish(db, poolId, knowledge);
    db.run("UPDATE pools SET body=json_set(body,'$.knowledge',json('[]')) WHERE id=?", [poolId]);
  }
};
const select = 'SELECT seq AS id,author,body AS text FROM pool_facts WHERE pool=?';
export const page: typeof API.page = (db, pool, { query, after, limit }) => project(
  db.all(`${select} AND seq>? AND instr(search,?)>0 ORDER BY seq LIMIT ?`, [pool, after, query.toLowerCase(), limit + 1]),
  decode, limit, after);
export const latest: typeof API.latest = (db, pool) =>
  project(db.all(`${select} ORDER BY seq DESC LIMIT 20`, [pool]), decode);

const teamEntry = z.object({ title: z.string(), at: z.number(), text: z.string() });
const teamLine = binding<(key: string, entry: z.infer<typeof teamEntry>) => string>('squadPool.teamLine');
const checkPublisher = binding<(pool: Parameters<typeof API.publishTeam>[1], task: Parameters<typeof API.publishTeam>[2]) => void>('squadPool.checkPublisher');
export const publishTeam: typeof API.publishTeam = (db, pool, task, key, text) => {
  checkPublisher(pool, task);
  const team = `team:${pool.owner}`;
  db.run(`INSERT INTO pool_facts(pool,seq,body,author,search)
    VALUES(?,(SELECT coalesce(max(seq),0)+1 FROM pool_facts WHERE pool=?),?,?,?)
    ON CONFLICT(pool,body) DO UPDATE SET seq=excluded.seq,author=excluded.author,search=excluded.search`,
  [team, team, key, JSON.stringify({ title: pool.title ?? pool.goal, at: Date.now(), text }), text.toLowerCase()]);
};
export const teamFacts: typeof API.teamFacts = (db, owner) => db.all(
  'SELECT body,author FROM pool_facts WHERE pool=? ORDER BY seq DESC LIMIT 12', [`team:${owner}`],
).map(row => teamLine(z.string().parse(row.body), teamEntry.parse(JSON.parse(z.string().parse(row.author)))));
