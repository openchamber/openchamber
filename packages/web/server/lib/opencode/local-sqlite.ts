import { createRequire } from 'node:module';

import type { BunSqliteModule } from './dependency-contracts.js';

export interface LocalSqlite {
  all: (sql: string, params?: (string | number)[]) => unknown[];
  run: (sql: string, params?: (string | number)[]) => void;
  close: () => void;
}

let openConnection: ((file: string) => LocalSqlite) | null | undefined;

export function loadLocalSqlite() {
  if (openConnection !== undefined) return openConnection;
  const require = createRequire(import.meta.url);
  try {
    const { DatabaseSync }: typeof import('node:sqlite') = process.getBuiltinModule?.('node:sqlite') ?? require('node:sqlite');
    new DatabaseSync(':memory:').close();
    return openConnection = (file) => {
      const db = new DatabaseSync(file);
      return {
        all: (sql, params = []) => db.prepare(sql).all(...params),
        run: (sql, params = []) => { db.prepare(sql).run(...params); },
        close: () => db.close(),
      };
    };
  } catch { void 0; }
  try {
    const { Database }: BunSqliteModule = require('bun:sqlite');
    new Database(':memory:').close();
    return openConnection = (file) => {
      const db = new Database(file);
      return {
        all: (sql, params = []) => db.query(sql).all(...params),
        run: (sql, params = []) => { db.query(sql).run(...params); },
        close: () => db.close(),
      };
    };
  } catch {
    return openConnection = null;
  }
}
