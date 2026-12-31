import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
type SqliteRow = Record<string, SQLOutputValue>;
export interface SqliteConnection {
    exec(sql: string): void;
    all(sql: string, params?: SQLInputValue[]): SqliteRow[];
    iterate(sql: string, params?: SQLInputValue[]): IterableIterator<SqliteRow>;
    get(sql: string, params?: SQLInputValue[]): SqliteRow | null;
    run(sql: string, params?: SQLInputValue[]): void;
    transaction<T>(work: () => T): T;
    close(): void;
}
export type SqliteOpener = (dbPath: string, options?: {
    immediate?: boolean;
}) => SqliteConnection;
export declare const loadSqliteOpener: () => SqliteOpener | null;
export {};
