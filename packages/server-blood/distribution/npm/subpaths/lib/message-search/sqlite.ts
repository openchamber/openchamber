import { createRequire } from 'node:module';
import type { SQLInputValue } from 'node:sqlite';
import type { SqliteConnection, SqliteOpener } from '../../../contracts/lib/message-search/sqlite.js';
export type { SqliteConnection, SqliteOpener } from '../../../contracts/lib/message-search/sqlite.js';

type Row = NonNullable<ReturnType<SqliteConnection['get']>>;
type Statement = {
  get(...args: SQLInputValue[]): Row | null | undefined;
  all(...args: SQLInputValue[]): Row[];
  iterate(...args: SQLInputValue[]): IterableIterator<Row>;
  run(...args: SQLInputValue[]): void;
};
type Connection = Pick<SqliteConnection, 'close' | 'exec'>;
type BunDatabase = new (path: string) => Connection & { query(sql: string): Statement };
const load = createRequire(import.meta.url);
let opener: SqliteOpener | null | undefined;

function connect<T extends Connection>(Database: new (path: string) => T, prepare: (db: T, sql: string) => Statement): SqliteOpener {
  new Database(':memory:').close();
  return (path, options) => {
    const db = new Database(path);
    const immediate = options?.immediate;
    const cache = new Map<string, Statement>();
    function statement(sql: string) {
      const cached = cache.get(sql);
      if (cached) return cached;
      const query = prepare(db, sql);
      cache.set(sql, query);
      return query;
    }
    return {
      exec: sql => db.exec(sql),
      all: (sql, args = []) => statement(sql).all(...args),
      get: (sql, args = []) => statement(sql).get(...args) ?? null,
      iterate: (sql, args = []) => statement(sql).iterate(...args),
      run(sql, args = []) { statement(sql).run(...args); },
      transaction(work) {
        db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN');
        try {
          const value = work();
          db.exec('COMMIT');
          return value;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      close() {
        cache.clear();
        db.close();
      },
    };
  };
}
export function loadSqliteOpener(): SqliteOpener | null {
  if (opener !== undefined) return opener;
  opener = null;
  try {
    const { DatabaseSync }: typeof import('node:sqlite') = process.getBuiltinModule?.('node:sqlite') ?? load('node:sqlite');
    opener = connect(DatabaseSync, (db, sql) => db.prepare(sql));
  } catch {
    try {
      const { Database }: { Database: BunDatabase } = load('bun:sqlite');
      opener = connect(Database, (db, sql) => db.query(sql));
    } catch { return null; }
  }
  return opener;
}
