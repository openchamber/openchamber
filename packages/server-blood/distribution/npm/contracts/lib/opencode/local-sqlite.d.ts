export interface LocalSqlite {
    all: (sql: string, params?: (string | number)[]) => unknown[];
    run: (sql: string, params?: (string | number)[]) => void;
    close: () => void;
}
export declare function loadLocalSqlite(): ((file: string) => LocalSqlite) | null;
