import type { Item, Pool } from '../pools/contracts.js';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { type BoardItem } from './contracts.js';
import { type ItemDetails } from './render.js';
import type { Run } from './run-items.js';
import type { Team } from './session-items.js';
export declare const taskDetails: (pool: Pool, task: Item, item: BoardItem) => ItemDetails;
export declare const sessionDetails: (database: () => SqliteConnection, owner: string, team: Team, item: BoardItem) => ItemDetails;
export declare const runDetails: (run: Run) => ItemDetails;
