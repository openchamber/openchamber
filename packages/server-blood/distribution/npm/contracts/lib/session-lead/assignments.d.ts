import { z } from 'zod';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import type { LeadJournal } from './journal.js';
type Measurement = z.infer<typeof assignmentSchema>;
type Usage = Pick<Measurement, 'tokens' | 'cost' | 'cacheReadTokens'>;
type Span = {
    started: number;
    ended: number;
    running?: boolean;
};
type Worker = Usage & {
    sessionId: string;
    parent: string;
    born?: number | null | undefined;
    idle?: number | undefined;
};
export type Interval = Span & {
    member: string;
};
export declare function assignmentHistory(journal: LeadJournal, owner: string, workers: Map<string, Worker>): ((item: {
    id: string;
    assignmentIds?: string[] | undefined;
    closedAt: number | null;
    poolIds: string[];
}, pools: Set<string>, intervalsOf: (key: string) => Interval[], live: ReadonlyMap<string, number>, now: number, continuing?: ReadonlyMap<string, string>) => {
    scoped: Map<string, Usage>;
    times: {
        member: string;
        started: number;
        ended: number;
    }[];
    active: Set<string>;
    reports: string[];
    missing: Map<string, Set<"cacheReadTokens" | "cost" | "tokens">>;
    unsettled: Set<string>;
    waits: Map<string, {
        since: number;
        children: string[];
    }>;
    sensitive: Set<string>;
    expires: number;
    advances: false;
}) & {
    size: () => number;
    refresh: (member: string, id?: string | undefined) => {
        id: string;
        member: string;
        direction: string | null;
        sent: number;
        superseded: number | null;
        rowid: number;
    } | undefined;
    report: (id: string) => string | undefined;
};
export {};
