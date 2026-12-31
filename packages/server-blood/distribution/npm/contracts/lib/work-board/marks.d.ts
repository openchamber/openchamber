import type { SqliteConnection } from '../message-search/sqlite.js';
import type { BoardItem } from './contracts.js';
export declare const createMarks: (database: () => SqliteConnection) => {
    read: (owner: string) => Map<string, number>;
    save: (owner: string, items: readonly BoardItem[], at: number) => void;
};
export declare const canJudge: ({ state, settledBy }: BoardItem) => boolean;
export declare const applyMark: (item: BoardItem, through: number | undefined) => BoardItem;
