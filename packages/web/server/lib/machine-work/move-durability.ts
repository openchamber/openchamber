import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { loadLocalSqlite } from '../opencode/local-sqlite.js';

const checkpointResult = z.object({ busy: z.literal(0), log: z.number().int().nonnegative(), checkpointed: z.number().int().nonnegative() });
const walMode = z.object({ journal_mode: z.literal('wal') });

export function managedMoveDatabase(env: NodeJS.ProcessEnv | null) {
  if (!env || env.OPENCODE_DB === ':memory:') return null;
  if (env.OPENCODE_DB && path.isAbsolute(env.OPENCODE_DB)) return env.OPENCODE_DB;
  const home = (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir();
  const xdg = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  if (!path.isAbsolute(xdg)) return null;
  return path.resolve(xdg, 'opencode', env.OPENCODE_DB ?? 'opencode.db');
}

export function checkpointMoveImport(file: string, sessionId: string, operation: string, digest: string) {
  if (!fs.statSync(file).isFile()) throw new Error('OpenCode database is not a regular file');
  const open = loadLocalSqlite();
  if (!open) throw new Error('SQLite is unavailable in this runtime');
  const db = open(file);
  try {
    db.run('PRAGMA busy_timeout = 100');
    db.run('PRAGMA synchronous = FULL');
    db.run('PRAGMA checkpoint_fullfsync = ON');
    if (!walMode.safeParse(db.all('PRAGMA journal_mode')[0]).success) throw new Error('OpenCode is not using a SQLite WAL');
    const witness = db.all(`
      SELECT id FROM session_v2
      WHERE id = ?
        AND json_extract(metadata, '$.openchamber.movedFrom.operation') = ?
        AND json_extract(metadata, '$.openchamber.movedFrom.digest') = ?
    `, [sessionId, operation, digest]);
    if (witness.length !== 1) throw new Error('The move import is missing from the OpenCode database');
    const result = checkpointResult.safeParse(db.all('PRAGMA wal_checkpoint(FULL)')[0]);
    if (!result.success || result.data.log !== result.data.checkpointed) throw new Error('OpenCode database checkpoint did not complete');
  } finally {
    db.close();
  }
}
