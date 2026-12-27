import { chmodSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadSqliteOpener, type SqliteConnection, type SqliteOpener } from '../message-search/sqlite.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { importInlineKnowledge } from '../pools/knowledge.js';
import { areaMapsSchema, budgetSchema, directionSchema, landingSchema, schema } from './schema.js';

const file = 'openchamber.sqlite';
const sources = {
  watch: { path: 'watch/watch.sqlite', prefix: 'watch_', tables: ['subscriptions', 'events', 'deliveries'] },
  lead: { path: 'leads/history.sqlite', prefix: 'lead_', tables: [
    'decisions', 'pending_answers', 'facts', 'quota_cursors', 'clocks', 'strategy', 'reviews', 'pool_snapshots', 'summaries',
  ] },
  pools: { path: 'pools.sqlite', prefix: '', tables: ['pools', 'pool_facts'] },
};
const present = (path: string) => Boolean(statSync(path, { throwIfNoEntry: false }));
export const hasOrchestrator = (directory: string, scope: keyof typeof sources) =>
  present(join(directory, file)) || present(join(directory, sources[scope].path));

function copyTable(from: SqliteConnection, to: SqliteConnection, name: string, target: string) {
  const columns = (db: SqliteConnection, table: string) => db.all(`PRAGMA table_info(${table})`).map(row => String(row.name));
  const fields = columns(to, target);
  if (fields.join() !== columns(from, name).join()) throw new Error(`Unexpected SQLite schema for ${name}`);
  const sequence = name === 'events' || name === 'decisions' || name === 'facts';
  if (!sequence) fields.unshift('rowid');
  const insert = `INSERT INTO ${target}(${fields.join()}) VALUES(${fields.map(() => '?').join()})`;
  for (const row of from.iterate(`SELECT ${fields.join()} FROM ${name} ORDER BY rowid`)) {
    to.run(insert, fields.map(field => row[field] ?? null));
  }
  if (sequence) {
    const high = from.get('SELECT seq FROM sqlite_sequence WHERE name=?', [name]);
    if (high) {
      to.run('DELETE FROM sqlite_sequence WHERE name=?', [target]);
      to.run('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)', [target, high.seq ?? 0]);
    }
  }
}

function migrate(db: SqliteConnection, directory: string, open: SqliteOpener) {
  db.exec(schema);
  for (const source of Object.values(sources)) {
    const path = join(directory, source.path);
    if (!present(path)) continue;
    const legacy = open(path);
    try {
      legacy.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000');
      legacy.transaction(() => {
        const version = legacy.get('PRAGMA user_version')?.user_version;
        if (version !== 0 && !(source === sources.pools && version === 1)) throw new Error(`Unsupported schema in ${source.path}`);
        for (const table of source.tables) {
          if (table === 'pool_facts' && version === 0 && !legacy.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pool_facts'")) continue;
          copyTable(legacy, db, table, source.prefix + table);
        }
        if (source === sources.pools) importInlineKnowledge(db);
      });
    } finally {
      legacy.close();
    }
  }
  db.exec('PRAGMA user_version=1');
}

export function openOrchestrator(directory: string) {
  const open = loadSqliteOpener();
  if (!open) throw new OpenChamberControlError('OpenChamber history requires SQLite', 503);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, file);
  const db = open(path, { immediate: true });
  try {
    chmodSync(path, 0o600);
    db.exec('PRAGMA busy_timeout=3000');
    db.exec('PRAGMA journal_mode=WAL');
    const initialized = () => {
      const version = db.get('PRAGMA user_version')?.user_version;
      if (Number.isInteger(version) && Number(version) >= 0 && Number(version) < 13) return false;
      if (version !== 13) throw new Error('Unsupported openchamber.sqlite version');
      return true;
    };
    if (!initialized()) db.transaction(() => {
      if (initialized()) return;
      if (db.get('PRAGMA user_version')?.user_version !== 12) upgradeToTwelve(db, directory, open);
      db.exec(`${budgetSchema} PRAGMA user_version=13`);
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function upgradeToTwelve(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version !== 11) upgradeToEleven(db, directory, open);
  db.exec(`${landingSchema} PRAGMA user_version=12`);
}

function upgradeToEleven(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version !== 10) upgradeToTen(db, directory, open);
  db.exec(`CREATE TABLE board_marks(owner TEXT NOT NULL,item TEXT NOT NULL,through INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(owner,item));
    PRAGMA user_version=11`);
}

function upgradeToTen(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version !== 9) upgradeToNine(db, directory, open);
  db.exec(`${areaMapsSchema} PRAGMA user_version=10`);
}

function upgradeToNine(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version !== 8) upgradeToEight(db, directory, open);
  db.exec(`CREATE TABLE pool_artifacts(
          id TEXT PRIMARY KEY, pool TEXT NOT NULL, task TEXT NOT NULL, metadata TEXT NOT NULL, content BLOB NOT NULL);
        CREATE INDEX pool_artifact_owner ON pool_artifacts(pool);
        CREATE TABLE pool_artifact_revocations(pool TEXT PRIMARY KEY);
        CREATE TRIGGER pool_artifact_cleanup AFTER DELETE ON pools BEGIN
          DELETE FROM pool_artifacts WHERE pool=OLD.id;
          DELETE FROM pool_artifact_revocations WHERE pool=OLD.id;
        END;
        PRAGMA user_version=9`);
}

function upgradeToEight(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version !== 7) upgradeToSeven(db, directory, open);
  db.exec(`CREATE INDEX lead_measurements ON lead_facts(owner,json_extract(body,'$.assignment.ended'),sequence)
        WHERE json_extract(body,'$.assignment') IS NOT NULL;
        CREATE INDEX lead_worker_member ON lead_workers(member);
        CREATE TABLE pool_schedule(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, plan TEXT NOT NULL, queue TEXT NOT NULL);
        CREATE TABLE lead_pool_rows(owner TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,id));
        INSERT INTO lead_pool_rows SELECT owner,json_extract(j.value,'$.poolId'),j.value
          FROM lead_pool_snapshots,json_each(lead_pool_snapshots.body) j ORDER BY j.key DESC;
        DROP TABLE lead_pool_snapshots;
        PRAGMA user_version=8`);
}

function upgradeToSeven(db: SqliteConnection, directory: string, open: SqliteOpener) {
  if (db.get('PRAGMA user_version')?.user_version === 0) migrate(db, directory, open);
  if (db.get('PRAGMA user_version')?.user_version === 1) db.exec(directionSchema);
  const version = db.get('PRAGMA user_version')?.user_version;
  if (version !== 4 && version !== 5 && version !== 6) {
    if (version !== 3) db.exec('CREATE TABLE lead_objectives(owner TEXT PRIMARY KEY,brief TEXT NOT NULL)');
    db.exec('ALTER TABLE lead_strategy ADD COLUMN windowStart INTEGER');
  }
  if (version !== 5 && version !== 6) db.exec('ALTER TABLE lead_summaries ADD COLUMN basis TEXT');
  if (version !== 6) db.exec('CREATE TABLE lead_publications(owner TEXT NOT NULL, anchor TEXT NOT NULL, mark INTEGER NOT NULL, PRIMARY KEY(owner,anchor))');
  db.exec(`CREATE TABLE lead_assignments(owner TEXT NOT NULL,id TEXT NOT NULL,member TEXT NOT NULL,
    direction TEXT, sent INTEGER NOT NULL, superseded INTEGER, PRIMARY KEY(owner,id))`);
  db.exec('CREATE INDEX lead_assignment_member ON lead_assignments(member) WHERE superseded IS NULL');
  db.exec('ALTER TABLE lead_workers ADD COLUMN born INTEGER');
}
