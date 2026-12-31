import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { binding } from '../../native.js';
import { getOpenCodeDataDir } from './config-files.js';
import { loadLocalSqlite } from './local-sqlite.js';
import { importV1Sessions, runOpenCodeOnCopy, type MigrationDatabase } from './v1-migration-import.js';
import type * as API from '../../../contracts/lib/opencode/v1-migration-topup.js';
export type * from '../../../contracts/lib/opencode/v1-migration-topup.js';

const migrationStateKey = 'migration.v1-v2';
const missing = binding<(db: MigrationDatabase, key: string) => string[] | string>('core.migrationMissing');
const outcome = (status: API.V1MigrationOutcome['status'], reason: string, count = 0) =>
  ({ status, missing: count, imported: 0, reason });
export const topUpV1Migration: typeof API.topUpV1Migration = async options => {
  const { env = process.env, launch, logger = console, runOpenCode = runOpenCodeOnCopy(launch, env) } = options;
  const configured = env.OPENCODE_DB?.trim();
  const dbPath = options.dbPath ?? resolve(getOpenCodeDataDir(env), configured && configured !== ':memory:' ? configured : 'opencode.db');
  const open = loadLocalSqlite();
  if (!open) return outcome('unavailable', 'no-sqlite-runtime');
  if (!existsSync(dbPath)) return outcome('skipped', 'no-database');
  let ids: string[];
  try {
    const db = open(dbPath);
    try {
      const result = missing(db, migrationStateKey);
      if (typeof result === 'string') return outcome('skipped', result);
      ids = result;
    } finally { db.close(); }
  } catch (error) {
    logger.warn('[OpenCode] Could not check the v1 session migration:', error instanceof Error ? error.message : error);
    return outcome('unavailable', 'database-error');
  }
  try {
    const { imported, stoppedAt } = await importV1Sessions({ open, dbPath, ids, runOpenCode, migrationStateKey });
    logger.log(`[OpenCode] Imported ${imported} of ${ids.length} OpenCode 1.x session(s) missing from the v2 database.`);
    if (stoppedAt) logger.warn(`[OpenCode] The 1.x session import stopped at session ${stoppedAt}; the rest are retried on the next start.`);
    return { status: 'imported', missing: ids.length, imported };
  } catch (error) {
    logger.warn('[OpenCode] Could not import the missing v1 sessions:', error instanceof Error ? error.message : error);
    return outcome('unavailable', 'import-error', ids.length);
  }
};
