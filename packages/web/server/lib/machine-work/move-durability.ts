import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import { loadLocalSqlite } from '../opencode/local-sqlite.js';
import type { ManagedOpenCodeLaunch } from '../opencode/launch-contract.js';

const checkpointResult = z.object({ busy: z.literal(0), log: z.number().int().nonnegative(), checkpointed: z.number().int().nonnegative() });
const walMode = z.object({ journal_mode: z.literal('wal') });

const execute = promisify(execFile);

export async function managedMoveDatabase({ binary, args, cwd, env }: ManagedOpenCodeLaunch) {
  const { stdout } = await execute(binary, [...args, 'debug', 'paths', 'db'], {
    cwd, env, encoding: 'utf8', timeout: 15_000, maxBuffer: 16 * 1024, windowsHide: true,
  });
  const file = stdout.replace(/\r?\n$/, '');
  if (!path.isAbsolute(file) || /[\r\n\0]/.test(file) || !(await fs.promises.stat(file)).isFile()) {
    throw new Error('OpenCode did not report a database file');
  }
  return file;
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
