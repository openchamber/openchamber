import { z } from 'zod';
import type { SqliteConnection as LocalSqlite } from '../message-search/sqlite.js';
import { knowledgeInput, publication, poolSchema } from './contracts.js';

const fact = publication.extend({ id: z.number().int().positive() });
type Fact = z.infer<typeof fact>;
type Publication = z.infer<typeof publication>;

export function publish(db: LocalSqlite, poolId: string, entries: Publication[]) {
  for (const entry of entries) {
    db.run(`INSERT INTO pool_facts(pool,seq,body,author,search)
      VALUES(?,(SELECT coalesce(max(seq),0)+1 FROM pool_facts WHERE pool=?),?,?,?)
      ON CONFLICT(pool,body) DO NOTHING`, [
      poolId, poolId, entry.text, JSON.stringify({ ...entry, text: undefined }),
      `${entry.source}\n${entry.text}`.toLowerCase(),
    ]);
  }
}

export function importInlineKnowledge(db: LocalSqlite) {
  for (const row of db.all('SELECT body FROM pools')) {
    const pool = poolSchema.parse(JSON.parse(z.string().parse(row.body)));
    if (!pool.knowledge.length) continue;
    publish(db, pool.poolId, pool.knowledge);
    db.run("UPDATE pools SET body=json_set(body,'$.knowledge',json('[]')) WHERE id=?", [pool.poolId]);
  }
}

const stored = z.object({ id: z.number(), author: z.string(), text: z.string() });
function read({ id, text, author }: z.infer<typeof stored>): Fact {
  return fact.parse({ ...z.looseObject({}).parse(JSON.parse(author)), id, text });
}

export function page(db: LocalSqlite, poolId: string, input: z.infer<typeof knowledgeInput>) {
  const { query, after, limit } = input;
  const rows = db.all(`SELECT seq AS id,author,body AS text FROM pool_facts WHERE pool=? AND seq>?
    AND instr(search,?)>0 ORDER BY seq LIMIT ?`, [poolId, after, query.toLowerCase(), limit + 1]);
  const result: Fact[] = [];
  let remaining = 64000;
  for (const row of rows) {
    if (result.length === limit) break;
    const entry = read(stored.parse(row));
    remaining -= JSON.stringify(entry).length + 1;
    if (remaining < 0 && result.length > 0) break;
    result.push(entry);
  }
  return { facts: result, after: result.at(-1)?.id ?? after, hasMore: result.length < rows.length };
}

const START_FACTS_MAX = 5000;
const START_FACT_MAX = 800;

export function latest(db: LocalSqlite, poolId: string, terms: string[] = []) {
  const matching = terms.length ? `AND (${terms.map(() => 'instr(search,?)>0').join(' OR ')})` : '';
  const rows = db.all(`SELECT seq AS id,author,body AS text FROM pool_facts WHERE pool=? ${matching} ORDER BY seq DESC LIMIT 20`, [poolId, ...terms]);
  const recent: Fact[] = [];
  let remaining = START_FACTS_MAX;
  const newest = z.number().parse(db.get('SELECT coalesce(max(seq),0) AS newest FROM pool_facts WHERE pool=?', [poolId])?.newest);
  for (const row of rows) {
    const whole = read(stored.parse(row));
    const entry = whole.text.length > START_FACT_MAX ? { ...whole, text: `${whole.text.slice(0, START_FACT_MAX)}… (whole text: squad.knowledge after:${whole.id - 1}, limit:1)` } : whole;
    remaining -= JSON.stringify(entry).length + 1;
    if (remaining < 0) break;
    recent.push(entry);
  }
  return { facts: recent.reverse(), newest, omitted: newest - recent.length };
}
