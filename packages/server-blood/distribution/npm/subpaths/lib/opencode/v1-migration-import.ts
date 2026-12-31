import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasChildProcessExited, stopOpenCodeByClosingStdin } from './managed-process-stop.js';
import type * as API from '../../../contracts/lib/opencode/v1-migration-import.js';
export type * from '../../../contracts/lib/opencode/v1-migration-import.js';

type Options = Parameters<typeof API.importV1Sessions>[0];
type Database = API.MigrationDatabase;
const copy = binding<{
  (db: Database, options: Options, stage: 'build' | 'seed'): void;
  (db: Database, options: Options, stage: 'check'): string[];
  (db: Database, options: Options, stage: 'merge', ids: string[]): void;
}>('core.migrationCopy');
const cursor = binding<(db: Database, key: string) => string | null>('core.migrationCursor');

function transaction(db: Database, write: () => void) {
  db.run('BEGIN IMMEDIATE');
  try {
    write();
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
}
export const importV1Sessions: typeof API.importV1Sessions = async options => {
  const dataHome = mkdtempSync(join(os.tmpdir(), 'openchamber-v1-import-'));
  const dbPath = join(dataHome, 'opencode', 'opencode.db');
  function usingCopy<T>(run: (db: Database) => T) {
    const db = options.open(dbPath);
    try { return run(db); } finally { db.close(); }
  }
  try {
    mkdirSync(dirname(dbPath), { recursive: true });
    usingCopy(db => {
      copy(db, options, 'build');
      transaction(db, () => copy(db, options, 'seed'));
    });
    await options.runOpenCode({ dataHome, dbPath });
    const imported = usingCopy(db => {
      const ids = copy(db, options, 'check');
      if (ids.length) transaction(db, () => copy(db, options, 'merge', ids));
      return ids.length;
    });
    const stoppedAt = usingCopy(db => {
      try { return cursor(db, options.migrationStateKey); } catch { return null; }
    });
    return { imported, stoppedAt };
  } finally { rmSync(dataHome, { recursive: true, force: true }); }
};
const status = z.object({ status: z.string() });
async function finished(origin: string, password: string) {
  try {
    const response = await fetch(new URL('/api/experimental/migration/v1', origin), {
      headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` },
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return response.status === 404;
    const result = status.safeParse(await response.json()).data?.status;
    return result === 'completed' || result === 'error' || result === 'unsupported';
  } catch { return false; }
}
export const runOpenCodeOnCopy: typeof API.runOpenCodeOnCopy = (launch, env) => async ({ dataHome, dbPath }) => {
  const password = randomBytes(24).toString('base64url');
  const child = spawn(launch.binary, [...launch.args ?? [], 'serve', '--stdio', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd: dataHome, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    env: { ...env, ...launch.env, XDG_DATA_HOME: dataHome, OPENCODE_DB: dbPath,
      OPENCODE_PASSWORD: password, OPENCODE_SERVER_PASSWORD: password },
  });
  child.on('error', () => undefined);
  child.stdin.on('error', () => undefined);
  let url: string | undefined;
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    if (url) return;
    output += chunk.toString();
    url = /"url":"(https?:\/\/[^"\s]+)"/.exec(output)?.[1];
  });
  try {
    const deadline = Date.now() + 60000;
    while (child.pid !== undefined && !hasChildProcessExited(child) && Date.now() < deadline) {
      if (url && await finished(url, password)) break;
      await sleep(250);
    }
  } finally { await stopOpenCodeByClosingStdin(child, { forceKillTree: () => child.kill('SIGKILL') }); }
};
