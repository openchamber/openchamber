import { chmodSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { loadSqliteOpener, type SqliteConnection, type SqliteOpener } from '../message-search/sqlite.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { importInlineKnowledge } from '../pools/knowledge.js';
import type * as API from '../../../contracts/lib/orchestrator/database.js';

const database = 'openchamber.sqlite';
const legacy = {
  watch: { path: 'watch/watch.sqlite', prefix: 'watch_', tables: ['subscriptions', 'events', 'deliveries'] },
  lead: { path: 'leads/history.sqlite', prefix: 'lead_', tables: [
    'decisions', 'pending_answers', 'facts', 'quota_cursors', 'clocks', 'strategy', 'reviews', 'pool_snapshots', 'summaries',
  ] },
  pools: { path: 'pools.sqlite', prefix: '', tables: ['pools', 'pool_facts'] },
};
const exists = (file: string) => !!statSync(file, { throwIfNoEntry: false });
export const hasOrchestrator: typeof API.hasOrchestrator = (directory, scope) =>
  exists(join(directory, database)) || exists(join(directory, legacy[scope].path));
const upgrade = binding<(db: SqliteConnection, revision: number, migrate: () => void) => void>('orchestrator.upgrade');
const columns = (db: SqliteConnection, name: string) => db.all(`PRAGMA table_info(${name})`).map(row => String(row.name));
function copy(source: SqliteConnection, db: SqliteConnection, name: string, target: string) {
  const keys = columns(db, target);
  if (keys.join() !== columns(source, name).join()) throw new Error(`Unexpected SQLite schema for ${name}`);
  const sequence = ['events', 'decisions', 'facts'].includes(name);
  if (!sequence) keys.unshift('rowid');
  const fields = keys.join();
  const sql = `INSERT INTO ${target}(${fields}) VALUES(${keys.map(() => '?').join()})`;
  for (const row of source.iterate(`SELECT ${fields} FROM ${name} ORDER BY rowid`)) db.run(sql, keys.map(key => row[key] ?? null));
  if (!sequence) return;
  const high = source.get('SELECT seq FROM sqlite_sequence WHERE name=?', [name]);
  if (!high) return;
  db.run('DELETE FROM sqlite_sequence WHERE name=?', [target]);
  db.run('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)', [target, high.seq ?? 0]);
}
function migrate(directory: string, db: SqliteConnection, open: SqliteOpener) {
  for (const group of Object.values(legacy)) {
    const file = join(directory, group.path);
    if (!exists(file)) continue;
    const source = open(file);
    try {
      source.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000');
      source.transaction(() => {
        const version = source.get('PRAGMA user_version')?.user_version;
        if (version !== 0 && !(version === 1 && group === legacy.pools)) throw new Error(`Unsupported schema in ${group.path}`);
        for (const name of group.tables) {
          if (name === 'pool_facts' && version === 0 && !source.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pool_facts'")) continue;
          copy(source, db, name, group.prefix + name);
        }
        if (group === legacy.pools) importInlineKnowledge(db);
      });
    } finally { source.close(); }
  }
}
function revision(db: SqliteConnection) {
  const version = db.get('PRAGMA user_version')?.user_version;
  if (!Number.isInteger(version) || Number(version) < 0 || Number(version) > 13) throw new Error('Unsupported openchamber.sqlite version');
  return Number(version);
}
export const openOrchestrator: typeof API.openOrchestrator = directory => {
  const open = loadSqliteOpener();
  if (!open) throw new OpenChamberControlError('OpenChamber history requires SQLite', 503);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, database);
  const db = open(path, { immediate: true });
  try {
    chmodSync(path, 0o600);
    db.exec('PRAGMA busy_timeout=3000');
    db.exec('PRAGMA journal_mode=WAL');
    if (revision(db) !== 13) db.transaction(() => upgrade(db, revision(db), () => migrate(directory, db, open)));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};
