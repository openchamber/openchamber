import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { topUpV1Migration } from './v1-migration-topup.js';

const sqlite = (() => {
  try {
    return createRequire(import.meta.url)('node:sqlite');
  } catch {
    return null;
  }
})();

const MIGRATION_KEY = 'migration.v1-v2';
/** Stands in for "when OpenCode finished the migration". */
const COMPLETED_AT = 1_000_000;

let dir;
let dbPath;

const openDb = (file = dbPath) => new sqlite.DatabaseSync(file);

/** The tables the top-up and the copy read, in OpenCode's shape. `tables` drops some to cover half-built databases. */
const createDatabase = ({
  tables = ['session', 'message', 'part', 'session_v2', 'session_message', 'event_sequence', 'project', 'migration', 'kv'],
} = {}) => {
  const db = openDb();
  const ddl = {
    session: 'CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, title TEXT, time_created INTEGER, time_updated INTEGER)',
    message: 'CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT)',
    part: 'CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, data TEXT)',
    session_v2: 'CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, title TEXT, time_created INTEGER, time_updated INTEGER)',
    session_message:
      'CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT)',
    event_sequence: 'CREATE TABLE event_sequence (aggregate_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, owner_id TEXT)',
    project: 'CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT)',
    migration: 'CREATE TABLE migration (id TEXT PRIMARY KEY, time_completed INTEGER NOT NULL)',
    kv: 'CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, time_created INTEGER, time_updated INTEGER)',
  };
  for (const table of tables) db.exec(ddl[table]);
  if (tables.includes('migration')) db.prepare('INSERT INTO migration VALUES (?, ?)').run('0001_init', 1);
  if (tables.includes('project')) db.prepare('INSERT INTO project VALUES (?, ?)').run('prj', '/work');
  db.close();
};

/**
 * `v1` entries are ids or `{ id, timeUpdated }`. A bare id stands for a session
 * 1.x changed after the migration completed. `v2` lists sessions already
 * migrated, each with the messages it has in v2.
 */
const seed = ({ v1 = [], v2 = [], migration = { phase: 'completed' } } = {}) => {
  const db = openDb();
  for (const entry of v1) {
    const { id, timeUpdated = COMPLETED_AT + 1 } = typeof entry === 'string' ? { id: entry } : entry;
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run(id, 'prj', `title ${id}`, 1, timeUpdated);
    db.prepare('INSERT INTO message VALUES (?, ?, ?)').run(`msg_${id}`, id, '{"role":"user"}');
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)').run(`prt_${id}`, `msg_${id}`, id, '{"text":"1.x question"}');
  }
  for (const { id, messages = ['user'] } of v2) {
    db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?)').run(id, 'prj', `title ${id}`, 1, 2);
    for (const [seq, type] of messages.entries()) {
      db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(`${id}_${seq}`, id, type, seq, 3, '{}');
    }
    db.prepare('INSERT INTO event_sequence VALUES (?, ?, ?)').run(id, messages.length - 1, null);
  }
  if (migration) {
    db.prepare('INSERT INTO kv VALUES (?, ?, ?, ?)').run(MIGRATION_KEY, JSON.stringify(migration), 1, COMPLETED_AT);
  }
  db.close();
};

const query = (sql, file = dbPath) => {
  const db = openDb(file);
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
};

/**
 * Stands in for the OpenCode process: on the copy it was handed, it records
 * which legacy sessions it saw and imports them the way OpenCode does, one
 * transaction per session, then marks the migration completed. `limit` stops
 * it early, as a run past the time limit would.
 */
const fakeOpenCode = ({ limit = Infinity, schemaUpgrade = false } = {}) => {
  const run = async ({ dbPath: copyPath }) => {
    const db = openDb(copyPath);
    run.saw = db.prepare('SELECT id FROM session ORDER BY id').all().map((row) => row.id);
    run.sawV2 = db.prepare('SELECT COUNT(*) AS value FROM session_v2').all()[0].value;
    if (schemaUpgrade) db.prepare('INSERT INTO migration VALUES (?, ?)').run('0002_newer', 2);
    for (const id of run.saw.slice(0, limit)) {
      db.exec('BEGIN');
      db.prepare('INSERT INTO session_v2 SELECT id, project_id, title, time_created, time_updated FROM session WHERE id = ?').run(id);
      db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(`${id}_0`, id, 'user', 0, 5, '{"text":"1.x question"}');
      db.prepare('INSERT INTO event_sequence VALUES (?, ?, ?)').run(id, 0, null);
      db.exec('COMMIT');
    }
    if (limit === Infinity) db.prepare('UPDATE kv SET value = ? WHERE key = ?').run('{"phase":"completed"}', MIGRATION_KEY);
    db.close();
  };
  return run;
};

const quiet = { log: () => {}, warn: () => {} };
const launch = { binary: 'opencode' };
const run = (runOpenCode = fakeOpenCode()) => topUpV1Migration({ dbPath, launch, runOpenCode, logger: quiet });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-topup-'));
  dbPath = path.join(dir, 'opencode.db');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!sqlite)('topUpV1Migration', () => {
  it('skips when the database file does not exist', async () => {
    expect(await run()).toEqual({ status: 'skipped', missing: 0, imported: 0, reason: 'no-database' });
  });

  it('opens the database under the XDG_DATA_HOME of the given environment', async () => {
    const dataDir = path.join(dir, 'opencode');
    fs.mkdirSync(dataDir);
    dbPath = path.join(dataDir, 'opencode.db');
    createDatabase();
    seed({ v1: ['ses_a'] });

    const result = await topUpV1Migration({ env: { XDG_DATA_HOME: dir }, launch, runOpenCode: fakeOpenCode(), logger: quiet });

    expect(result).toEqual({ status: 'imported', missing: 1, imported: 1 });
  });

  it('skips a database without the v1 session table', async () => {
    createDatabase({ tables: ['session_v2', 'session_message', 'kv'] });
    expect(await run()).toEqual({ status: 'skipped', missing: 0, imported: 0, reason: 'no-v1-sessions' });
  });

  it('skips when the migration row is absent, and never writes one', async () => {
    createDatabase();
    seed({ v1: ['ses_a'], migration: null });
    expect(await run()).toEqual({ status: 'skipped', missing: 0, imported: 0, reason: 'migration-not-completed' });
    expect(query('SELECT * FROM kv')).toEqual([]);
  });

  it('skips while OpenCode is still migrating', async () => {
    createDatabase();
    seed({ v1: ['ses_a'], migration: { phase: 'sessions', cursor: 'ses_b' } });
    expect(await run()).toMatchObject({ status: 'skipped', reason: 'migration-not-completed' });
  });

  it('does nothing when every v1 session is already in v2', async () => {
    createDatabase();
    seed({ v1: ['ses_a'], v2: [{ id: 'ses_a' }] });
    const openCode = fakeOpenCode();
    expect(await run(openCode)).toEqual({ status: 'skipped', missing: 0, imported: 0, reason: 'nothing-missing' });
    expect(openCode.saw).toBeUndefined();
  });

  it('imports the missing sessions without handing OpenCode the ones v2 already has', async () => {
    // ses_b was continued in v2 after the migration (a shell message the 1.x
    // import never writes); OpenCode's own walk would rewrite it.
    createDatabase();
    seed({
      v1: [{ id: 'ses_a', timeUpdated: 1 }, { id: 'ses_b', timeUpdated: 1 }, 'ses_c', 'ses_d'],
      v2: [{ id: 'ses_a' }, { id: 'ses_b', messages: ['user', 'assistant', 'shell'] }],
    });
    const openCode = fakeOpenCode();

    expect(await run(openCode)).toEqual({ status: 'imported', missing: 2, imported: 2 });
    expect(openCode.saw).toEqual(['ses_c', 'ses_d']);
    expect(openCode.sawV2).toBe(0);
    expect(query('SELECT id FROM session_v2 ORDER BY id').map((row) => row.id)).toEqual(['ses_a', 'ses_b', 'ses_c', 'ses_d']);
    expect(query(`SELECT type FROM session_message WHERE session_id = 'ses_b' ORDER BY seq`).map((row) => row.type)).toEqual([
      'user',
      'assistant',
      'shell',
    ]);
    expect(query(`SELECT seq FROM event_sequence WHERE aggregate_id = 'ses_c'`)).toEqual([{ seq: 0 }]);
    expect(query(`SELECT value FROM kv WHERE key = '${MIGRATION_KEY}'`)).toEqual([{ value: '{"phase":"completed"}' }]);
  });

  it('does not bring back a session deleted in v2 when 1.x was not used since', async () => {
    // ses_a was imported and then deleted in v2: only its legacy row is left, untouched since the import.
    createDatabase();
    seed({ v1: [{ id: 'ses_a', timeUpdated: COMPLETED_AT - 1 }, 'ses_z'] });
    const openCode = fakeOpenCode();
    expect(await run(openCode)).toEqual({ status: 'imported', missing: 1, imported: 1 });
    expect(openCode.saw).toEqual(['ses_z']);
    expect(query(`SELECT id FROM session_v2`)).toEqual([{ id: 'ses_z' }]);
  });

  it('keeps a session it brought back deleted once the user deletes it in v2', async () => {
    createDatabase();
    seed({ v1: ['ses_c'] });
    expect(await run()).toEqual({ status: 'imported', missing: 1, imported: 1 });

    const db = openDb();
    db.prepare(`DELETE FROM session_v2 WHERE id = 'ses_c'`).run();
    db.close();

    expect(await run()).toMatchObject({ status: 'skipped', reason: 'nothing-missing' });
    expect(query(`SELECT value FROM kv`)).toEqual([{ value: '{"phase":"completed"}' }]);
  });

  it('keeps the migration stamp when 1.x deletes the session while it is being imported', async () => {
    createDatabase();
    seed({ v1: ['ses_c'] });
    const openCode = fakeOpenCode();
    const result = await run(async (copy) => {
      const live = openDb();
      live.prepare(`DELETE FROM session WHERE id = 'ses_c'`).run();
      live.close();
      await openCode(copy);
    });

    expect(result).toEqual({ status: 'imported', missing: 1, imported: 1 });
    expect(query(`SELECT time_updated FROM kv`)).toEqual([{ time_updated: COMPLETED_AT }]);
    expect(await run()).toMatchObject({ status: 'skipped', reason: 'nothing-missing' });
  });

  it('keeps the sessions a stopped run finished, and the next start imports the rest', async () => {
    createDatabase();
    seed({ v1: ['ses_c', 'ses_d'] });
    expect(await run(fakeOpenCode({ limit: 1 }))).toEqual({ status: 'imported', missing: 2, imported: 1 });
    const next = fakeOpenCode();
    expect(await run(next)).toEqual({ status: 'imported', missing: 1, imported: 1 });
    expect(next.saw).toEqual(['ses_d']);
    expect(await run()).toMatchObject({ status: 'skipped', reason: 'nothing-missing' });
  });

  it('adds nothing when OpenCode upgraded the copy past the live schema', async () => {
    createDatabase();
    seed({ v1: ['ses_c'] });
    expect(await run(fakeOpenCode({ schemaUpgrade: true }))).toEqual({ status: 'imported', missing: 1, imported: 0 });
    expect(query('SELECT id FROM session_v2')).toEqual([]);
  });

  it('leaves the database untouched when OpenCode fails', async () => {
    createDatabase();
    seed({ v1: ['ses_c'] });
    const result = await run(async () => {
      throw new Error('spawn opencode ENOENT');
    });
    expect(result).toEqual({ status: 'unavailable', missing: 1, imported: 0, reason: 'import-error' });
    expect(query('SELECT id FROM session_v2')).toEqual([]);
    expect(query(`SELECT value FROM kv`)).toEqual([{ value: '{"phase":"completed"}' }]);
  });
});
