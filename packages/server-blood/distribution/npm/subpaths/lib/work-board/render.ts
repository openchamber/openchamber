import { binding } from '../../native.js';
import { lastReplyExcerpt } from '../dispatch-results/result-text.js';
import type { Board, BoardItem, List } from './contracts.js';
import type { ItemDetails } from '../../../contracts/lib/work-board/render.js';
export type { ItemDetails } from '../../../contracts/lib/work-board/render.js';

export const BOARD_LIMIT = 6000;
const order = {
  oldest: (left: BoardItem, right: BoardItem) => (left.since ?? 0) - (right.since ?? 0),
  newest: (left: BoardItem, right: BoardItem) => (right.since ?? 0) - (left.since ?? 0),
};
const select = binding<<T extends BoardItem>(items: readonly T[], list: List, sort: typeof order) => T[]>('board.list');
const render = binding<(board: Board, sort: typeof order, notes: readonly string[], queue: string, footer: string) => string>('board.render');
const list = binding<(board: Board, sort: typeof order, name: List) => string>('board.listText');
const quote = (text: string) => JSON.stringify(lastReplyExcerpt(text)).replace(/[<>\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu,
  char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
const detail = binding<(item: BoardItem, details: ItemDetails, now: number, escape: typeof quote) => string>('board.itemText');
export const age = binding<(from: number, to: number) => string>('board.age');
export const listOf = <T extends BoardItem>(items: readonly T[], name: List): T[] => select(items, name, order);
export const boardText = (board: Board, notes: readonly string[] = [], queue = '', footer = ''): string =>
  render(board, order, notes, queue, footer);
export const listText = (board: Board, name: List): string => list(board, order, name);
export const itemText = (item: BoardItem, details: ItemDetails, now: number): string => detail(item, details, now, quote);
