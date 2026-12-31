import { createRequire } from 'node:module';
import type { BunSqliteModule } from './dependency-contracts.js';
import type { loadLocalSqlite as Load } from '../../../contracts/lib/opencode/local-sqlite.js';

type Open = NonNullable<ReturnType<typeof Load>>;
let cached: Open | null | undefined;
const load = createRequire(import.meta.url);
function connect(): Open | null {
  try {
    const { DatabaseSync }: typeof import('node:sqlite') = process.getBuiltinModule?.('node:sqlite') ?? load('node:sqlite');
    new DatabaseSync(':memory:').close();
    return file => {
      const db = new DatabaseSync(file);
      return {
        all: (sql, params = []) => db.prepare(sql).all(...params),
        run(sql, params = []) { db.prepare(sql).run(...params); },
        close: () => db.close(),
      };
    };
  } catch {
    try {
      const { Database }: BunSqliteModule = load('bun:sqlite');
      new Database(':memory:').close();
      return file => {
        const db = new Database(file);
        return {
          all: (sql, params = []) => db.query(sql).all(...params),
          run(sql, params = []) { db.query(sql).run(...params); },
          close: () => db.close(),
        };
      };
    } catch { return null; }
  }
}
export const loadLocalSqlite: typeof Load = () => {
  if (cached === undefined) cached = connect();
  return cached;
};
