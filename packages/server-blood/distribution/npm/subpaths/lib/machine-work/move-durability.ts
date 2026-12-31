import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type * as API from '../../../contracts/lib/machine-work/move-durability.js';
import { loadLocalSqlite } from '../opencode/local-sqlite.js';

const run = promisify(execFile);
const wal = z.object({ journal_mode: z.literal('wal') });
const pages = z.number().int().nonnegative();
const checkpoint = z.object({ busy: z.literal(0), log: pages, checkpointed: pages });
export const managedMoveDatabase: typeof API.managedMoveDatabase = async ({ binary, args, cwd, env }) => {
  const { stdout } = await run(binary, [...args, 'debug', 'paths', 'db'], {
    cwd, env, timeout: 15000, windowsHide: true, encoding: 'utf8', maxBuffer: 16384,
  });
  const file = stdout.replace(/\r?\n$/, '');
  if (!isAbsolute(file) || /[\r\n\0]/.test(file) || !(await stat(file)).isFile()) {
    throw new Error('OpenCode did not report a database file');
  }
  return file;
};
export const checkpointMoveImport: typeof API.checkpointMoveImport = (file, session, operation, digest) => {
  if (!statSync(file).isFile()) throw new Error('OpenCode database is not a regular file');
  const open = loadLocalSqlite();
  if (!open) throw new Error('SQLite is unavailable in this runtime');
  const db = open(file);
  try {
    for (const setting of ['busy_timeout = 100', 'synchronous = FULL', 'checkpoint_fullfsync = ON']) db.run(`PRAGMA ${setting}`);
    if (!wal.safeParse(db.all('PRAGMA journal_mode')[0]).success) throw new Error('OpenCode is not using a SQLite WAL');
    const imported = db.all(`SELECT id FROM session_v2 WHERE id = ?
      AND json_extract(metadata, '$.openchamber.movedFrom.operation') = ?
      AND json_extract(metadata, '$.openchamber.movedFrom.digest') = ?`, [session, operation, digest]);
    if (imported.length !== 1) throw new Error('The move import is missing from the OpenCode database');
    const result = checkpoint.safeParse(db.all('PRAGMA wal_checkpoint(FULL)')[0]).data;
    if (!result || result.log !== result.checkpointed) throw new Error('OpenCode database checkpoint did not complete');
  } finally { db.close(); }
};
