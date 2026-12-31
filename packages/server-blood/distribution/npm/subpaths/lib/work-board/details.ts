import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import { REPORT_STATES } from '../dispatch-results/report.js';
import { shownId } from '../pools/names.js';
import type { Pool, Item } from '../pools/contracts.js';
import type { SqliteConnection } from '../message-search/sqlite.js';
import type { BoardItem } from './contracts.js';
import type { ItemDetails } from './render.js';
import type { Team } from './session-items.js';
import type { Run } from './run-items.js';

const task = binding<(squad: string, task: Item, item: BoardItem) => ItemDetails>('board.taskDetails');
export const taskDetails = (pool: Pool, entry: Item, item: BoardItem) => task(shownId(pool.poolId), entry, item);
export const runDetails = binding<(run: Run) => ItemDetails>('board.runDetails');
const session = binding<(member: Team['members'][number] | undefined, at: number, item: BoardItem,
  reports: ReturnType<typeof evidenceSchema.parse>[], sent: number[], states: typeof REPORT_STATES) => ItemDetails>('board.sessionDetails');
export function sessionDetails(database: () => SqliteConnection, owner: string, team: Team, item: BoardItem) {
  const member = team.members.find(row => row.sessionId === item.id && row.machine === item.machine);
  const reports = database().all(`SELECT body FROM lead_facts WHERE owner=? AND json_extract(body,'$.source')='session'
    AND json_extract(body,'$.sessionId')=? AND json_extract(body,'$.machineId') IS ? ORDER BY sequence DESC LIMIT ?`,
  [owner, item.id, member?.machineId ?? item.machine, 3]).map(row => evidenceSchema.parse(JSON.parse(String(row.body))));
  const sent = database().all('SELECT sent FROM lead_assignments WHERE owner=? AND (member=? OR member LIKE ?) ORDER BY sent',
    [owner, item.id, `%:${item.id}`]).map(row => Number(row.sent));
  return session(member, team.at, item, reports, sent, REPORT_STATES);
}
