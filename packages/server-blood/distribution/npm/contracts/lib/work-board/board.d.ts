import type { SqliteConnection } from '../message-search/sqlite.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { type Board } from './contracts.js';
import { type Run } from './run-items.js';
import { type Team } from './session-items.js';
import { type Squad } from './squad-items.js';
export interface BoardSources {
    readLastReply?: (sessionId: string, assignmentId: string) => Promise<string | null>;
    readTeam: (owner: string) => Promise<Team>;
    readSquads: (owner: string, id?: string) => {
        squads: Squad[];
        closedTasks: number;
        followUps: ReadonlySet<string>;
        unread?: string[];
    };
    readRuns: (owner: string) => Promise<readonly Run[]>;
}
interface Options extends BoardSources {
    judged?: ((owner: string) => void) | undefined;
    database: () => SqliteConnection;
    createError: (message: string, status: number) => Error;
    now?: () => number;
}
type Input = Pick<ControlInput, 'item' | 'judged'>;
export declare const createWorkBoard: ({ readTeam, readSquads, readRuns, readLastReply, judged: onJudged, database, createError, now }: Options) => {
    execute: (owner: string, input: Input, wakes?: import('./wakes.js').Wakes) => Promise<{
        item: string;
        board?: undefined;
    } | {
        item?: undefined;
        board: string;
    }>;
    items: (owner: string) => Promise<Board>;
    units: (owner: string) => Promise<import('./wakes.js').UnitBoard>;
    batches: (owner: string) => Map<string, string>;
};
export type WorkBoard = ReturnType<typeof createWorkBoard>;
export {};
