import { z } from 'zod';
import type { SqliteConnection as LocalSqlite } from '../message-search/sqlite.js';
import { knowledgeInput, publication, poolSchema } from './contracts.js';

const fact = publication.extend({ id: z.number().int().positive() });
const facts = z.array(fact);
export const knowledgePage = z.object({
  facts, after: z.number().int().nonnegative(), hasMore: z.boolean(),
});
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

export function latest(db: LocalSqlite, poolId: string) {
  const rows = db.all('SELECT seq AS id,author,body AS text FROM pool_facts WHERE pool=? ORDER BY seq DESC LIMIT 50', [poolId]);
  const recent: Fact[] = [];
  let remaining = 15900;
  let newest = 0;
  for (const row of rows) {
    const entry = read(stored.parse(row));
    newest ||= entry.id;
    remaining -= JSON.stringify(entry).length + 1;
    if (remaining < 0) break;
    recent.push(entry);
  }
  return { facts: recent.reverse(), newest, omitted: newest - recent.length };
}
