
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { z } from 'zod';

import { getOpenCodeDataDir } from './config-files.js';
import type { BunSqliteModule } from './dependency-contracts.js';
import { importV1Sessions, runOpenCodeOnCopy } from './v1-migration-import.js';
import type { MigrationDatabase, RunV1Import, V1ImportLaunch } from './v1-migration-import.js';

export interface V1MigrationOptions {
  env?: NodeJS.ProcessEnv;
  dbPath?: string;
  launch: V1ImportLaunch;
  runOpenCode?: RunV1Import;
  fileSystem?: Pick<typeof fs, 'existsSync'>;
  logger?: Pick<Console, 'log' | 'warn'>;
}
export interface V1MigrationOutcome {
  status: 'skipped' | 'imported' | 'unavailable';
  missing: number;
  imported: number;
  reason?: string;
}

const resolveOpenCodeDbPath = (env: NodeJS.ProcessEnv) => {
  const dataDir = getOpenCodeDataDir(env);
  const configured = (env.OPENCODE_DB ?? '').trim();
  if (configured && configured !== ':memory:') return path.resolve(dataDir, configured);
  return path.join(dataDir, 'opencode.db');
};

const MIGRATION_STATE_KEY = 'migration.v1-v2';

const kvRowSchema = z.object({ value: z.string(), time_updated: z.number() });
const idRowSchema = z.object({ id: z.string() });
const nameRowSchema = z.object({ name: z.string() });
const migrationStateSchema = z.object({ phase: z.string() });

let openConnection: ((dbPath: string) => MigrationDatabase) | null | undefined;
const loadSqlite = () => {
  if (openConnection !== undefined) return openConnection;
  const require = createRequire(import.meta.url);
  openConnection = null;
  try {
    const { DatabaseSync }: typeof import('node:sqlite') = process.getBuiltinModule?.('node:sqlite') ?? require('node:sqlite');
    new DatabaseSync(':memory:').close();
    openConnection = (dbPath) => {
      const db = new DatabaseSync(dbPath);
      return {
        all: (sql, params = []) => db.prepare(sql).all(...params),
        run: (sql, params = []) => {
          db.prepare(sql).run(...params);
        },
        close: () => db.close(),
      };
    };
    return openConnection;
  } catch {
    openConnection = null;
  }
  try {
    const { Database }: BunSqliteModule = require('bun:sqlite');
    new Database(':memory:').close();
    openConnection = (dbPath) => {
      const db = new Database(dbPath);
      return {
        all: (sql, params = []) => db.query(sql).all(...params),
        run: (sql, params = []) => {
          db.query(sql).run(...params);
        },
        close: () => db.close(),
      };
    };
  } catch {
    openConnection = null;
  }
  return openConnection;
};

const outcome = (status: V1MigrationOutcome['status'], reason: string | undefined, missing = 0, imported = 0): V1MigrationOutcome =>
  reason === undefined ? { status, missing, imported } : { status, missing, imported, reason };

const firstRow = <Schema extends z.ZodType>(schema: Schema, rows: unknown[]) => {
  const parsed = schema.safeParse(rows[0]);
  return parsed.success ? parsed.data : null;
};

const hasTables = (db: MigrationDatabase, names: string[]) => {
  const rows = db.all(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${names.map(() => '?').join(', ')})`,
    names,
  );
  const found = new Set(
    rows.flatMap((row) => {
      const parsed = nameRowSchema.safeParse(row);
      return parsed.success ? [parsed.data.name] : [];
    }),
  );
  return names.every((name) => found.has(name));
};

const readCompletedMigration = (db: MigrationDatabase) => {
  const row = firstRow(kvRowSchema, db.all('SELECT value, time_updated FROM kv WHERE key = ?', [MIGRATION_STATE_KEY]));
  if (!row) return null;
  let decoded;
  try {
    decoded = JSON.parse(row.value);
  } catch {
    return null;
  }
  const state = migrationStateSchema.safeParse(decoded);
  if (!state.success || state.data.phase !== 'completed') return null;
  return { completedAt: row.time_updated };
};

const findMissingSessions = (db: MigrationDatabase, completedAt: number) =>
  db
    .all('SELECT id FROM session WHERE id NOT IN (SELECT id FROM session_v2) AND time_updated > ? ORDER BY id', [completedAt])
    .flatMap((row) => {
      const parsed = idRowSchema.safeParse(row);
      return parsed.success ? [parsed.data.id] : [];
    });

const readMissingSessions = (open: (dbPath: string) => MigrationDatabase, dbPath: string) => {
  const db = open(dbPath);
  try {
    if (!hasTables(db, ['session', 'session_v2', 'session_message', 'kv'])) return { reason: 'no-v1-sessions', ids: [] };
    const migration = readCompletedMigration(db);
    if (!migration) return { reason: 'migration-not-completed', ids: [] };
    const ids = findMissingSessions(db, migration.completedAt);
    return ids.length === 0 ? { reason: 'nothing-missing', ids } : { reason: undefined, ids };
  } finally {
    db.close();
  }
};

export const topUpV1Migration = async (options: V1MigrationOptions): Promise<V1MigrationOutcome> => {
  const {
    env = process.env,
    dbPath = resolveOpenCodeDbPath(env),
    launch,
    runOpenCode = runOpenCodeOnCopy(launch, env),
    fileSystem = fs,
    logger = console,
  } = options;

  const open = loadSqlite();
  if (!open) return outcome('unavailable', 'no-sqlite-runtime');
  if (!fileSystem.existsSync(dbPath)) return outcome('skipped', 'no-database');

  let missing: string[];
  try {
    const found = readMissingSessions(open, dbPath);
    if (found.reason !== undefined) return outcome('skipped', found.reason);
    missing = found.ids;
  } catch (error) {
    logger.warn('[OpenCode] Could not check the v1 session migration:', error instanceof Error ? error.message : error);
    return outcome('unavailable', 'database-error');
  }

  try {
    const { imported, stoppedAt } = await importV1Sessions({ open, dbPath, ids: missing, runOpenCode, migrationStateKey: MIGRATION_STATE_KEY });
    logger.log(`[OpenCode] Imported ${imported} of ${missing.length} OpenCode 1.x session(s) missing from the v2 database.`);
    if (stoppedAt) logger.warn(`[OpenCode] The 1.x session import stopped at session ${stoppedAt}; the rest are retried on the next start.`);
    return outcome('imported', undefined, missing.length, imported);
  } catch (error) {
    logger.warn('[OpenCode] Could not import the missing v1 sessions:', error instanceof Error ? error.message : error);
    return outcome('unavailable', 'import-error', missing.length);
  }
};
