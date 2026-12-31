import type { SqliteOpener } from './sqlite.js';
import type { AsyncMessageSearchStore } from './store.js';
export declare const openMessageSearchWorkerStore: (indexPath: string, fallbackOpener: SqliteOpener, options?: {
    onUnexpectedExit?: (error: Error) => void;
}) => Promise<AsyncMessageSearchStore>;
export declare const createIdleClosingStore: (open: () => Promise<AsyncMessageSearchStore>, { idleMs }: {
    idleMs: number;
}) => Promise<AsyncMessageSearchStore>;
