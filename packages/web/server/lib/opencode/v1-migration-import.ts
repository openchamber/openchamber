import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { hasChildProcessExited, stopOpenCodeByClosingStdin } from './managed-process-stop.js';

export interface MigrationDatabase {
  all: (sql: string, params?: (string | number)[]) => unknown[];
  run: (sql: string, params?: (string | number)[]) => void;
  close: () => void;
}
export interface V1ImportLaunch {
  binary: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
}
export type RunV1Import = (copy: { dataHome: string; dbPath: string }) => Promise<void>;

interface ImportV1SessionsOptions {
  open: (dbPath: string) => MigrationDatabase;
  dbPath: string;
  ids: string[];
  runOpenCode: RunV1Import;
  migrationStateKey: string;
}

const IMPORT_TIMEOUT_MS = 60_000;
const IMPORT_POLL_MS = 250;

const sqlRowSchema = z.object({ sql: z.string() });
const idRowSchema = z.object({ id: z.string() });
const parseRows = <Row,>(schema: z.ZodType<Row>, rows: unknown[]) =>
  rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
const migrationStatusSchema = z.object({ status: z.string() });

const inTransaction = (db: MigrationDatabase, write: () => void) => {
  db.run('BEGIN IMMEDIATE');
  try {
    write();
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
};

const buildCopy = ({ open, dbPath, ids, migrationStateKey }: ImportV1SessionsOptions, copyPath: string) => {
  const copy = open(copyPath);
  try {
    copy.run('ATTACH DATABASE ? AS live', [dbPath]);
    const schema = copy.all(
      `SELECT sql FROM live.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'table' DESC`,
    );
    for (const { sql } of parseRows(sqlRowSchema, schema)) copy.run(sql);
    inTransaction(copy, () => {
      copy.run('INSERT INTO migration SELECT * FROM live.migration');
      copy.run('INSERT INTO project SELECT * FROM live.project');
      for (const id of ids) {
        copy.run('INSERT INTO session SELECT * FROM live.session WHERE id = ?', [id]);
        copy.run('INSERT INTO message SELECT * FROM live.message WHERE session_id = ?', [id]);
        copy.run('INSERT INTO part SELECT * FROM live.part WHERE session_id = ?', [id]);
      }
      copy.run('INSERT INTO kv (key, value, time_created, time_updated) VALUES (?, ?, ?, ?)', [
        migrationStateKey,
        JSON.stringify({ phase: 'sessions' }),
        Date.now(),
        Date.now(),
      ]);
    });
  } finally {
    copy.close();
  }
};

const copyImportedSessions = ({ open, dbPath, ids, migrationStateKey }: ImportV1SessionsOptions, copyPath: string) => {
  const copy = open(copyPath);
  try {
    copy.run('ATTACH DATABASE ? AS live', [dbPath]);
    const schemaAhead = copy.all('SELECT id FROM main.migration WHERE id NOT IN (SELECT id FROM live.migration)');
    if (schemaAhead.length > 0) return 0;
    const imported = parseRows(
      idRowSchema,
      copy.all('SELECT id FROM main.session_v2 WHERE id NOT IN (SELECT id FROM live.session_v2)'),
    ).map(({ id }) => id);
    if (imported.length === 0) return 0;
    inTransaction(copy, () => {
      copy.run('INSERT OR IGNORE INTO live.project SELECT * FROM main.project');
      for (const id of imported) {
        copy.run('INSERT INTO live.session_v2 SELECT * FROM main.session_v2 WHERE id = ?', [id]);
        copy.run('INSERT INTO live.session_message SELECT * FROM main.session_message WHERE session_id = ?', [id]);
        copy.run('INSERT OR REPLACE INTO live.event_sequence SELECT * FROM main.event_sequence WHERE aggregate_id = ?', [id]);
      }
      const missing = ids.map(() => '?').join(', ');
      copy.run(
        `UPDATE live.kv SET time_updated = max(time_updated, coalesce((SELECT max(time_updated) FROM live.session WHERE id IN (${missing})), time_updated))
         WHERE key = ? AND NOT EXISTS (
           SELECT 1 FROM live.session WHERE id IN (${missing}) AND id NOT IN (SELECT id FROM live.session_v2)
         )`,
        [...ids, migrationStateKey, ...ids],
      );
    });
    return imported.length;
  } finally {
    copy.close();
  }
};

const migrationRowSchema = z.object({ value: z.string() });
const stopCursorSchema = z.object({ phase: z.literal('sessions'), cursor: z.string() });

const readStopCursor = ({ open, migrationStateKey }: ImportV1SessionsOptions, copyPath: string) => {
  const copy = open(copyPath);
  try {
    const [row] = parseRows(migrationRowSchema, copy.all('SELECT value FROM kv WHERE key = ?', [migrationStateKey]));
    if (!row) return null;
    const state = stopCursorSchema.safeParse(JSON.parse(row.value));
    return state.success ? state.data.cursor : null;
  } catch {
    return null;
  } finally {
    copy.close();
  }
};

export const importV1Sessions = async (options: ImportV1SessionsOptions) => {
  const dataHome = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-v1-import-'));
  try {
    const copyPath = path.join(dataHome, 'opencode', 'opencode.db');
    fs.mkdirSync(path.dirname(copyPath), { recursive: true });
    buildCopy(options, copyPath);
    await options.runOpenCode({ dataHome, dbPath: copyPath });
    return { imported: copyImportedSessions(options, copyPath), stoppedAt: readStopCursor(options, copyPath) };
  } finally {
    fs.rmSync(dataHome, { recursive: true, force: true });
  }
};

const readMigrationStatus = async (url: string, password: string) => {
  try {
    const response = await fetch(new URL('/api/experimental/migration/v1', url), {
      headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` },
      signal: AbortSignal.timeout(2_000),
    });
    if (response.status === 404) return 'unsupported';
    if (!response.ok) return null;
    const parsed = migrationStatusSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.status : null;
  } catch {
    return null;
  }
};

export const runOpenCodeOnCopy =
  (launch: V1ImportLaunch, env: NodeJS.ProcessEnv): RunV1Import =>
  async ({ dataHome, dbPath }) => {
    const password = crypto.randomBytes(24).toString('base64url');
    const child = spawn(launch.binary, [...(launch.args ?? []), 'serve', '--stdio', '--hostname', '127.0.0.1', '--port', '0'], {
      cwd: dataHome,
      env: {
        ...env,
        ...launch.env,
        XDG_DATA_HOME: dataHome,
        OPENCODE_DB: dbPath,
        OPENCODE_PASSWORD: password,
        OPENCODE_SERVER_PASSWORD: password,
      },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    child.on('error', () => {});
    child.stdin?.on('error', () => {});
    let url: string | null = null;
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      url ??= stdout.match(/"url":"(https?:\/\/[^"\s]+)"/)?.[1] ?? null;
    });
    try {
      const deadline = Date.now() + IMPORT_TIMEOUT_MS;
      while (child.pid !== undefined && !hasChildProcessExited(child) && Date.now() < deadline) {
        const status = url ? await readMigrationStatus(url, password) : null;
        if (status === 'completed' || status === 'error' || status === 'unsupported') break;
        await new Promise((resolve) => setTimeout(resolve, IMPORT_POLL_MS));
      }
    } finally {
      await stopOpenCodeByClosingStdin(child, { forceKillTree: () => child.kill('SIGKILL') });
    }
  };
