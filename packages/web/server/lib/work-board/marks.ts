import type { SqliteConnection } from '../message-search/sqlite.js';
import type { BoardItem } from './contracts.js';

export const createMarks = (database: () => SqliteConnection) => ({
  read: (owner: string) => new Map(database().all('SELECT item,through FROM board_marks WHERE owner=?', [owner])
    .map(({ item, through }) => [String(item), Number(through)])),
  save: (owner: string, items: readonly BoardItem[], at: number) => {
    const db = database();
    db.transaction(() => {
      for (const { id, resultAt } of items) {
        db.run(`INSERT INTO board_marks(owner,item,through,at) VALUES(?,?,?,?)
          ON CONFLICT(owner,item) DO UPDATE SET through=excluded.through,at=excluded.at`, [owner, id, resultAt ?? at, at]);
      }
    });
  },
});

const JUDGED = new Map<BoardItem['state'], BoardItem['state']>([['submitted', 'landed'], ['stopped', 'dropped'], ['unsubmitted', 'dropped']]);

export const canJudge = ({ state, settledBy, overBudget }: BoardItem) => overBudget === true || (JUDGED.has(state) && !settledBy);

export const applyMark = (item: BoardItem, through: number | undefined): BoardItem => {
  const state = canJudge(item) && (item.overBudget ? 'dropped' : JUDGED.get(item.state));
  return state && through !== undefined && through >= (item.resultAt ?? 0) ? { ...item, state, stuck: false, why: 'judged by you', cause: undefined } : item;
};
