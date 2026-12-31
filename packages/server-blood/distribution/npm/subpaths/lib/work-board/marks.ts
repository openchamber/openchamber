import { binding } from '../../native.js';
import type { BoardItem } from './contracts.js';
import type { SqliteConnection } from '../message-search/sqlite.js';

export const canJudge = binding<(item: BoardItem) => boolean>('board.canJudge');
export const applyMark = binding<(item: BoardItem, through: number | undefined) => BoardItem>('board.applyMark');
export function createMarks(database: () => SqliteConnection) {
  return {
    read(owner: string) {
      const rows = database().all('SELECT item,through FROM board_marks WHERE owner=?', [owner]);
      return new Map(rows.map(row => [String(row.item), Number(row.through)]));
    },
    save(owner: string, items: readonly BoardItem[], at: number) {
      const db = database();
      db.transaction(() => {
        for (const item of items) {
          db.run(`INSERT INTO board_marks(owner,item,through,at) VALUES (?,?,?,?)
            ON CONFLICT(owner,item) DO UPDATE SET through=excluded.through,at=excluded.at`,
          [owner, item.id, item.resultAt ?? at, at]);
        }
      });
    },
  };
}
