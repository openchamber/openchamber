import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { loadSqliteOpener } from './sqlite.js';
import { buildSnippet, openMessageSearchStore, toMatchExpression } from './store.js';

const open = loadSqliteOpener();
const temporaryDirectories = [];

const createLegacyFile = ({ partial = false } = {}) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'message-search-migration-'));
  temporaryDirectories.push(directory);
  const file = path.join(directory, 'message-search.sqlite');
  const connection = open(file);
  connection.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, directory TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, revert_id TEXT, user_cursor TEXT, assistant_cursor TEXT, user_anchor TEXT, assistant_anchor TEXT, synced_updated_at INTEGER${partial ? ', archived_at INTEGER' : ''});
    CREATE TABLE messages (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, message_id TEXT NOT NULL, session_id TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL, text TEXT NOT NULL);
    CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='messages', content_rowid='seq', tokenize='trigram');
    CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN INSERT INTO messages_fts (rowid, text) VALUES (new.seq, new.text); END;
    CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.seq, old.text); END;
    CREATE TRIGGER messages_au AFTER UPDATE OF text ON messages BEGIN INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.seq, old.text); INSERT INTO messages_fts (rowid, text) VALUES (new.seq, new.text); END;`);
  connection.run("INSERT INTO meta (key, value) VALUES ('schema', '3')");
  connection.run("INSERT INTO sessions (id, directory, title, user_cursor) VALUES ('a', '/repo/a', 'A', 'cursor')");
  connection.run("INSERT INTO messages (id, message_id, session_id, role, created_at, text) VALUES ('m', 'm', 'a', 'user', 1, 'legacy searchable')");
  connection.close();
  return file;
};

const seedSession = (store, id, { directory = `/repo/${id}`, archivedAt = null, lifecycleKnown = true } = {}) => {
  store.upsertSession({ id, directory, title: id.toUpperCase(), archivedAt, lifecycleKnown });
};

const groupedPage = (store, before = null, options = {}) => store.searchSessions({
  match: toMatchExpression('common'),
  before,
  limit: 2,
  ...options,
});

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe.skipIf(!open)('message search store', () => {
  it('returns unchecked SQLite column values and leaves snippet failure to the reader', () => {
    const connection = open(':memory:');
    const store = openMessageSearchStore(connection);
    try {
      seedSession(store, 'a');
      store.putMessages([{ id: 'm', sessionId: 'a', role: 'user', createdAt: 1, text: 'common needle' }]);
      const cursor = new Uint8Array([1, 2, 3]);
      connection.run('UPDATE sessions SET user_cursor = ?, synced_updated_at = ? WHERE id = ?', [cursor, 'unchecked', 'a']);
      connection.run('UPDATE messages SET created_at = ? WHERE id = ?', ['unchecked', 'm']);

      const session = store.readSession('a');
      expect(Array.from(session.user_cursor)).toEqual([1, 2, 3]);
      expect(session.synced_updated_at).toBe('unchecked');
      expect(store.search({ match: toMatchExpression('common'), limit: 1 })[0].createdAt).toBe('unchecked');

      connection.run('UPDATE messages SET text = ? WHERE id = ?', [new TextEncoder().encode('common needle'), 'm']);
      const hit = store.search({ match: toMatchExpression('common'), limit: 1 })[0];
      expect(Array.from(hit.text)).toEqual(Array.from(new TextEncoder().encode('common needle')));
      expect(() => buildSnippet(hit.text, ['common'])).toThrow(TypeError);
    } finally {
      store.close();
    }
  });

  it('pages globally newest session representatives without duplicates, including timestamp ties', () => {
    const connection = open(':memory:');
    const bodies = [];
    const track = (row) => {
      if (row?.text !== undefined) bodies.push(row.text);
      return row;
    };
    const store = openMessageSearchStore({
      ...connection,
      *iterate(...args) {
        for (const row of connection.iterate(...args)) yield track(row);
      },
      all: (...args) => connection.all(...args).map(track),
      get: (...args) => track(connection.get(...args)),
    });
    for (const id of ['a', 'b', 'c', 'd', 'e']) seedSession(store, id);
    store.putMessages([
      { id: 'a100', sessionId: 'a', role: 'user', createdAt: 100, text: 'common newest' },
      { id: 'b90', sessionId: 'b', role: 'user', createdAt: 90, text: 'common term' },
      { id: 'a70', sessionId: 'a', role: 'user', createdAt: 70, text: 'common duplicate' },
      { id: 'c60', sessionId: 'c', role: 'user', createdAt: 60, text: 'common term' },
      { id: 'd60', sessionId: 'd', role: 'user', createdAt: 60, text: 'common term' },
      { id: 'e60', sessionId: 'e', role: 'user', createdAt: 60, text: 'common term' },
    ]);

    const first = groupedPage(store);
    const second = groupedPage(store, { createdAt: first.hits.at(-1).createdAt, sessionId: first.hits.at(-1).sessionId });
    const third = groupedPage(store, { createdAt: second.hits.at(-1).createdAt, sessionId: second.hits.at(-1).sessionId });

    expect(first.hits.map((hit) => hit.sessionId)).toEqual(['a', 'b']);
    expect(first.hits[0]).toMatchObject({ text: 'common newest', matchCount: 2 });
    expect(second.hits.map((hit) => hit.sessionId)).toEqual(['e', 'd']);
    expect(third.hits.map((hit) => hit.sessionId)).toEqual(['c']);
    expect(new Set([...first.hits, ...second.hits, ...third.hits].map((hit) => hit.sessionId)).size).toBe(5);
    expect(bodies.sort()).toEqual(['common newest', ...Array(4).fill('common term')]);
    store.close();
  });

  it('applies lifecycle, directory and role filters before representative paging', () => {
    const store = openMessageSearchStore(open(':memory:'));
    seedSession(store, 'active', { directory: '/wanted' });
    seedSession(store, 'archived', { directory: '/wanted', archivedAt: 123 });
    seedSession(store, 'unknown', { directory: '/wanted', lifecycleKnown: false });
    seedSession(store, 'elsewhere', { directory: '/other' });
    store.putMessages([
      { id: 'active-new-assistant', sessionId: 'active', role: 'assistant', createdAt: 100, text: 'common term' },
      { id: 'active-user', sessionId: 'active', role: 'user', createdAt: 50, text: 'common term' },
      { id: 'archived-user', sessionId: 'archived', role: 'user', createdAt: 90, text: 'common term' },
      { id: 'unknown-user', sessionId: 'unknown', role: 'user', createdAt: 80, text: 'common term' },
      { id: 'elsewhere-user', sessionId: 'elsewhere', role: 'user', createdAt: 70, text: 'common term' },
    ]);

    expect(groupedPage(store, null, { lifecycle: 'active', directories: ['/wanted'], role: 'user' }).hits.map((hit) => hit.rowId)).toEqual(['active-user']);
    expect(groupedPage(store, null, { lifecycle: 'archived', directories: ['/wanted'], role: 'user' }).hits.map((hit) => hit.rowId)).toEqual(['archived-user']);
    expect(groupedPage(store, null, { lifecycle: 'all', directories: ['/wanted'], role: 'user', limit: 10 }).hits.map((hit) => hit.sessionId)).toEqual(['archived', 'unknown', 'active']);
    store.close();
  });

  it('keeps mixed lifecycle, directory and role filters stable across cursors', () => {
    const store = openMessageSearchStore(open(':memory:'));
    for (const id of ['a', 'b', 'c', 'd']) seedSession(store, id, { directory: '/wanted' });
    seedSession(store, 'archived', { directory: '/wanted', archivedAt: 123 });
    seedSession(store, 'elsewhere', { directory: '/other' });
    store.putMessages([
      { id: 'a-assistant', sessionId: 'a', role: 'assistant', createdAt: 110, text: 'common term' },
      { id: 'a-user', sessionId: 'a', role: 'user', createdAt: 70, text: 'common term' },
      { id: 'b-user', sessionId: 'b', role: 'user', createdAt: 100, text: 'common term' },
      { id: 'c-user', sessionId: 'c', role: 'user', createdAt: 90, text: 'common term' },
      { id: 'd-user', sessionId: 'd', role: 'user', createdAt: 80, text: 'common term' },
      { id: 'archived-user', sessionId: 'archived', role: 'user', createdAt: 120, text: 'common term' },
      { id: 'elsewhere-user', sessionId: 'elsewhere', role: 'user', createdAt: 130, text: 'common term' },
    ]);
    const options = { lifecycle: 'active', directories: ['/wanted'], role: 'user' };

    const first = groupedPage(store, null, options);
    const last = first.hits.at(-1);
    const second = groupedPage(store, { createdAt: last.createdAt, sessionId: last.sessionId }, options);

    expect([...first.hits, ...second.hits].map((hit) => hit.sessionId)).toEqual(['b', 'c', 'd', 'a']);
    store.close();
  });

  it('migrates schema 4 to 5 by purging reasoning rows and vacuuming the database', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'message-search-v4-'));
    try {
      const file = path.join(directory, 'message-search.sqlite');
      const legacy = open(file);
      legacy.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE sessions (id TEXT PRIMARY KEY, directory TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, revert_id TEXT, user_cursor TEXT, assistant_cursor TEXT, user_anchor TEXT, assistant_anchor TEXT, synced_updated_at INTEGER, archived_at INTEGER, lifecycle_known INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE messages (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, message_id TEXT NOT NULL, session_id TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL, text TEXT NOT NULL);
        CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='messages', content_rowid='seq', tokenize='trigram');
        CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN INSERT INTO messages_fts (rowid, text) VALUES (new.seq, new.text); END;
        CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.seq, old.text); END;
        CREATE TRIGGER messages_au AFTER UPDATE OF text ON messages BEGIN INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.seq, old.text); INSERT INTO messages_fts (rowid, text) VALUES (new.seq, new.text); END;`);
      legacy.run("INSERT INTO meta (key, value) VALUES ('schema', '4')");
      legacy.run("INSERT INTO meta (key, value) VALUES ('reasoning', '1')");
      legacy.run("INSERT INTO sessions (id, directory, title, lifecycle_known) VALUES ('a', '/repo/a', 'A', 1)");
      legacy.run("INSERT INTO messages (id, message_id, session_id, role, created_at, text) VALUES ('reply', 'reply', 'a', 'assistant', 2, 'kept answer')");
      legacy.run("INSERT INTO messages (id, message_id, session_id, role, created_at, text) VALUES ('reply:reasoning', 'reply', 'a', 'reasoning', 2, 'purged thought')");
      legacy.close();

      const migrated = openMessageSearchStore(open(file));
      expect(migrated.search({ match: toMatchExpression('purged'), limit: 20 })).toEqual([]);
      expect(migrated.search({ match: toMatchExpression('kept'), limit: 20 })).toHaveLength(1);
      expect(migrated.counts()).toMatchObject({ sessions: 1, messages: 1 });
      migrated.close();

      const inspected = open(file);
      expect(inspected.get("SELECT value FROM meta WHERE key = 'schema'").value).toBe('5');
      expect(inspected.get("SELECT value FROM meta WHERE key = 'reasoning'")).toBeNull();
      inspected.close();
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rolls back an interrupted schema 3 migration and reopens with rows and cursors intact', () => {
    const file = createLegacyFile();
    const connection = open(file);
    const interrupted = {
      ...connection,
      exec: (sql) => {
        connection.exec(sql);
        if (sql.includes('ADD COLUMN archived_at')) throw new Error('simulated interruption');
      },
    };

    expect(() => openMessageSearchStore(interrupted)).toThrow('simulated interruption');
    connection.close();

    const afterFailure = open(file);
    expect(afterFailure.get("SELECT value FROM meta WHERE key = 'schema'").value).toBe('3');
    expect(afterFailure.all('PRAGMA table_info(sessions)').map((column) => column.name)).not.toContain('archived_at');
    expect(afterFailure.get("SELECT user_cursor FROM sessions WHERE id = 'a'").user_cursor).toBe('cursor');
    afterFailure.close();

    const migrated = openMessageSearchStore(open(file));
    expect(migrated.readSession('a')).toMatchObject({ user_cursor: 'cursor', lifecycle_known: 0 });
    expect(migrated.search({ match: toMatchExpression('searchable'), limit: 20 })).toHaveLength(1);
    migrated.close();
  });

  it('recovers an already-partial schema 3 migration without losing rows or cursors', () => {
    const file = createLegacyFile({ partial: true });
    const migrated = openMessageSearchStore(open(file));

    expect(migrated.readSession('a')).toMatchObject({ user_cursor: 'cursor', archived_at: null, lifecycle_known: 0 });
    expect(migrated.search({ match: toMatchExpression('searchable'), limit: 20 })).toHaveLength(1);
    migrated.close();
  });

  it('checkpoints WAL and runs optimize on close unless skipMaintenance is passed', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'message-search-close-'));
    temporaryDirectories.push(directory);
    const file = path.join(directory, 'message-search.sqlite');
    const connection = open(file);
    const executed = [];
    const tracked = {
      ...connection,
      exec: (sql) => {
        executed.push(sql);
        connection.exec(sql);
      },
    };
    const store = openMessageSearchStore(tracked);
    seedSession(store, 's1');
    const payload = 'searchable '.repeat(400);
    store.putMessages(
      Array.from({ length: 40 }, (_, index) => ({
        id: `m_${index}`,
        sessionId: 's1',
        role: 'user',
        createdAt: index + 1,
        text: `${payload} token_${index}`,
      })),
    );
    store.deleteSession('s1');
    store.optimizeFts();
    executed.length = 0;

    store.close();

    const walSize = fs.existsSync(`${file}-wal`) ? fs.statSync(`${file}-wal`).size : 0;
    expect(walSize).toBe(0);
    expect(executed).toEqual(['PRAGMA wal_checkpoint(TRUNCATE)', 'PRAGMA optimize']);
  });

  describe('giving freed space back to the disk on an idle close', () => {
    const indexFile = () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'message-search-reclaim-'));
      temporaryDirectories.push(directory);
      return path.join(directory, 'message-search.sqlite');
    };
    const fill = (store, sessionId, count) => {
      seedSession(store, sessionId);
      store.putMessages(Array.from({ length: count }, (_, index) => ({
        id: `${sessionId}_${index}`,
        sessionId,
        role: 'user',
        createdAt: index + 1,
        text: `${sessionId} ${index} `.repeat(300),
      })));
    };
    const pragma = (file, name) => {
      const connection = open(file);
      try {
        return Number(connection.get(`PRAGMA ${name}`)[name]);
      } finally {
        connection.close();
      }
    };

    it('shrinks a new index after its sessions are deleted, and keeps what remains searchable', () => {
      const file = indexFile();
      const store = openMessageSearchStore(open(file));
      fill(store, 'kept', 50);
      fill(store, 'dropped', 900);
      store.close();
      const fullSize = fs.statSync(file).size;

      const reopened = openMessageSearchStore(open(file));
      reopened.deleteSession('dropped');
      reopened.optimizeFts();
      reopened.close({ reclaimSpace: true });

      expect(fs.statSync(file).size).toBeLessThan(fullSize / 2);
      const after = openMessageSearchStore(open(file));
      expect(after.search({ match: toMatchExpression('kept'), limit: 200 })).toHaveLength(50);
      after.close();
    });

    it('rewrites an older index once when a quarter of it is free, and leaves it alone below that', () => {
      const file = indexFile();
      const store = openMessageSearchStore(open(file));
      expect(pragma(file, 'auto_vacuum')).toBe(2);
      store.close();
      const plain = open(file);
      plain.exec('PRAGMA auto_vacuum = NONE; VACUUM');
      plain.close();
      expect(pragma(file, 'auto_vacuum')).toBe(0);

      const older = openMessageSearchStore(open(file));
      fill(older, 'kept', 3000);
      fill(older, 'few', 700);
      older.deleteSession('few');
      older.optimizeFts();
      older.close({ reclaimSpace: true });
      expect(pragma(file, 'auto_vacuum')).toBe(0);
      expect(pragma(file, 'freelist_count')).toBeGreaterThan(1024);

      const mostlyFreed = openMessageSearchStore(open(file));
      mostlyFreed.deleteSession('kept');
      mostlyFreed.close({ reclaimSpace: true });
      expect(pragma(file, 'auto_vacuum')).toBe(2);
      expect(pragma(file, 'freelist_count')).toBe(0);
    });
  });

  it('skips close maintenance when skipMaintenance is passed', () => {
    const connection = open(':memory:');
    const executed = [];
    const tracked = {
      ...connection,
      exec: (sql) => {
        executed.push(sql);
        connection.exec(sql);
      },
    };
    const store = openMessageSearchStore(tracked);
    executed.length = 0;
    store.close({ skipMaintenance: true });
    expect(executed).toEqual([]);
  });
});
