import type { SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { hasOrchestrator, openOrchestrator } from '../orchestrator/database.js';
import { copiesSchema, OPEN_STATES, projectSchema, recordSchema, type CopiesScan, type LandingRecord, type LandingState, type ProjectLanding } from './contracts.js';

const parse = <T>(schema: z.ZodType<T>, value: SQLOutputValue | undefined) => schema.parse(JSON.parse(z.string().parse(value)));
const marks = (states: readonly LandingState[]) => states.map(() => '?').join();
const leaseSchema = z.object({ pid: z.number(), start: z.string().nullable() });

export const createLandingStore = (dataDir: string, changed?: (owner: string) => void) => {
  let connection: SqliteConnection | undefined;
  const db = () => connection ??= openOrchestrator(dataDir);
  const records = (where: string, values: (string | number)[]) => db().all(`SELECT body FROM landing_records WHERE ${where} ORDER BY rowid`, values).map(({ body }) => parse(recordSchema, body));
  const write = (record: LandingRecord) => {
    const { id, project, item, owner, state, at } = record;
    db().run(`INSERT INTO landing_records(id,project,item,owner,state,at,body) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET project=excluded.project,item=excluded.item,owner=excluded.owner,state=excluded.state,at=excluded.at,body=excluded.body`,
    [id, project, item, owner, state, at, JSON.stringify(record)]);
    changed?.(owner);
  };
  const get = (id: string) => records('id=?', [id])[0] ?? null;

  return {
    exists: () => Boolean(connection) || hasOrchestrator(dataDir, 'watch'),
    get, write,
    remove: (id: string) => {
      const record = get(id);
      db().run('DELETE FROM landing_records WHERE id=?', [id]);
      if (record) changed?.(record.owner);
    },
    change: (id: string, edit: (record: LandingRecord) => Partial<LandingRecord> | null) => db().transaction(() => {
      const record = get(id);
      const patch = record && edit(record);
      if (!record || !patch) return null;
      const next = { ...record, ...patch };
      write(next);
      return next;
    }),
    inStates: (states: readonly LandingState[]) => records(`state IN (${marks(states)})`, [...states]),
    ofItem: (item: string) => records('item=?', [item]),
    ofOwner: (owner: string) => records('owner=?', [owner]),
    ofSquad: (squad: string) => records(`item LIKE ? AND state IN (${marks(OPEN_STATES)})`, [`${squad}/%`, ...OPEN_STATES]),
    withNotes: () => records(`json_array_length(json_extract(body,'$.outbox'))>0`, []),
    countTurn: (owner: string) => db().transaction(() => {
      for (const record of records(`owner=? AND state IN (${marks(OPEN_STATES)})`, [owner, ...OPEN_STATES])) write({ ...record, turns: record.turns + 1 });
    }),
    openIn: (project: string) => records(`project=? AND state IN (${marks(OPEN_STATES)})`, [project, ...OPEN_STATES]),
    landedTree: (project: string, tree: string) => Boolean(db().get(`SELECT 1 FROM landing_records WHERE project=? AND state='landed' AND json_extract(body,'$.tree')=?`, [project, tree])),
    landedFrom: (project: string, directory: string) => records(`project=? AND state='landed' AND json_extract(body,'$.directory')=?`, [project, directory]).at(-1),
    projects: () => db().all('SELECT project,body FROM landing_projects').map(({ project, body }) => ({ project: String(project), landing: parse(projectSchema, body) })),
    project: (project: string): ProjectLanding => {
      const row = db().get('SELECT body FROM landing_projects WHERE project=?', [project]);
      return row ? parse(projectSchema, row.body) : {};
    },
    saveProject: (project: string, landing: ProjectLanding) => db().run('INSERT INTO landing_projects(project,body) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET body=excluded.body', [project, JSON.stringify(landing)]),
    copies: (project: string): CopiesScan | null => {
      const row = db().get('SELECT body FROM landing_copies WHERE project=?', [project]);
      return row ? parse(copiesSchema, row.body) : null;
    },
    saveCopies: (project: string, scan: CopiesScan) => db().run('INSERT INTO landing_copies(project,body) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET body=excluded.body', [project, JSON.stringify(scan)]),
    lease: () => {
      const row = db().get('SELECT pid,start FROM landing_lease WHERE id=1');
      return row ? leaseSchema.parse(row) : null;
    },
    takeLease: (expected: { pid: number; start: string | null } | null, pid: number, start: string | null) => db().transaction(() => {
      const row = db().get('SELECT pid,start FROM landing_lease WHERE id=1');
      const held = row ? leaseSchema.parse(row) : null;
      if (held?.pid !== expected?.pid || held?.start !== expected?.start) return false;
      db().run('INSERT INTO landing_lease(id,pid,start) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid,start=excluded.start', [pid, start]);
      return true;
    }),
    limitsFrom: (now: number) => {
      db().run('INSERT OR IGNORE INTO landing_limits(id,at) VALUES(1,?)', [now]);
      return Number(db().get('SELECT at FROM landing_limits WHERE id=1')?.at);
    },
    close: () => {
      connection?.close();
      connection = undefined;
    },
  };
};
export type LandingStore = ReturnType<typeof createLandingStore>;
