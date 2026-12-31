import type { Interval } from './assignments.js';
import type { LeadJournal } from './journal.js';
export declare function intervalIndex(journal: LeadJournal, owner: string): {
    snapshot: (live: ReadonlyMap<string, number>, now: number) => {
        timed: {
            has: (key: string) => boolean;
        };
        intervalsOf: (key: string) => Interval[];
    };
    refresh: (member: string) => void;
    size: () => number;
};
export declare function directionDependencies(): {
    track: (id: string, members: Iterable<string>) => void;
    invalidate: (dirty: Set<string>, member: string) => void;
};
