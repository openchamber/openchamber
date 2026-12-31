import { type Board, type BoardItem, type List } from './contracts.js';
export declare const BOARD_LIMIT = 6000;
export declare const listOf: (items: readonly BoardItem[], list: List) => BoardItem[];
export declare const age: (from: number, to: number) => string;
export declare const boardText: (board: Board | import('./wakes.js').UnitBoard, notes?: readonly string[], queue?: string, footer?: string) => string;
export declare const listText: (board: Board, list: List) => string;
export interface ItemDetails {
    lastReply?: string | null;
    attempts: string[];
    reports: string[];
    next: string | null;
}
export declare const itemText: (item: BoardItem, { attempts, reports, next, lastReply }: ItemDetails, now: number) => string;
