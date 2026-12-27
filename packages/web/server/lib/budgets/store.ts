import type { SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { entrySchema, NOTHING, projectSchema, spendSchema, type Entry, type ProjectBudget, type Spend } from './contracts.js';

const parse = <T>(schema: z.ZodType<T>, value: SQLOutputValue | undefined) => schema.parse(JSON.parse(z.string().parse(value)));

export const createBudgetStore = (dataDir: string) => {
  let connection: SqliteConnection | undefined;
  const db = () => connection ??= openOrchestrator(dataDir);
  const entries = (where: string, values: (string | number)[]) => db().all(`SELECT body FROM budget_items WHERE ${where}`, values).map(({ body }) => parse(entrySchema, body));
  const write = (entry: Entry) => {
    const { id, project, item, owner, state, at } = entry;
    db().run(`INSERT INTO budget_items(id,project,item,owner,state,at,body) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET project=excluded.project,item=excluded.item,owner=excluded.owner,state=excluded.state,at=excluded.at,body=excluded.body`,
    [id, project, item, owner, state, at, JSON.stringify(entry)]);
  };

  return {
    exists: () => Boolean(connection) || hasOrchestrator(dataDir, 'watch'),
    write,
    replaceSquad: (squad: string, rows: readonly Entry[]) => db().transaction(() => {
      db().run('DELETE FROM budget_items WHERE id>=? AND id<?', [`${squad}/`, `${squad}0`]);
      for (const row of rows) write(row);
    }),
    change: (id: string, edit: (entry: Entry) => Partial<Entry>) => db().transaction(() => {
      const [entry] = entries('id=?', [id]);
      if (!entry) return null;
      const next = { ...entry, ...edit(entry) };
      write(next);
      return next;
    }),
    openSessions: () => entries("state='open' AND json_extract(body,'$.source')='session' ORDER BY at", []),
    latest: (item: string) => entries('item=? ORDER BY at DESC, rowid DESC LIMIT 1', [item])[0] ?? null,
    ofOwner: (owner: string) => entries("owner=? AND json_extract(body,'$.source')='session' ORDER BY at, rowid", [owner]),
    landed: (project: string, most: number) => entries("project=? AND state='landed' ORDER BY at DESC LIMIT ?", [project, most]),
    endedSince: (project: string, since: number) => entries("project=? AND state!='open' AND at>=? ORDER BY at", [project, since]),
    project: (project: string): ProjectBudget => {
      const row = db().get('SELECT body FROM budget_projects WHERE project=?', [project]);
      return row ? parse(projectSchema, row.body) : {};
    },
    projects: () => db().all('SELECT project,body FROM budget_projects').map(({ project, body }) => ({ project: String(project), budget: parse(projectSchema, body) })),
    saveProject: (project: string, budget: ProjectBudget) => db().run('INSERT INTO budget_projects(project,body) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET body=excluded.body', [project, JSON.stringify(budget)]),
    day: (project: string, day: string): Spend => spendSchema.parse(db().get('SELECT tokens,cost FROM budget_days WHERE project=? AND day=?', [project, day]) ?? NOTHING),
    sessions: () => new Map(db().all('SELECT session,tokens,cost FROM budget_sessions').map(({ session, tokens, cost }) => [String(session), spendSchema.parse({ tokens, cost })])),
    count: (day: string, added: ReadonlyMap<string, Spend>, totals: ReadonlyMap<string, Spend>, at: number) => db().transaction(() => {
      for (const [project, { tokens, cost }] of added) {
        db().run('INSERT INTO budget_days(project,day,tokens,cost) VALUES(?,?,?,?) ON CONFLICT(project,day) DO UPDATE SET tokens=tokens+excluded.tokens,cost=cost+excluded.cost', [project, day, tokens, cost]);
      }
      for (const [session, { tokens, cost }] of totals) {
        db().run('INSERT INTO budget_sessions(session,tokens,cost,at) VALUES(?,?,?,?) ON CONFLICT(session) DO UPDATE SET tokens=excluded.tokens,cost=excluded.cost,at=excluded.at', [session, tokens, cost, at]);
      }
    }),
    forgetSessions: (before: number) => db().run('DELETE FROM budget_sessions WHERE at<?', [before]),
    close: () => {
      connection?.close();
      connection = undefined;
    },
  };
};
export type BudgetStore = ReturnType<typeof createBudgetStore>;
