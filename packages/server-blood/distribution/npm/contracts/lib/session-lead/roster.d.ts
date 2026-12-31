import type { LeadJournal } from './journal.js';
import type { summarizeRun } from '../workflows/engine/report.js';
type Remote = {
    born?: number | undefined;
    nodeId: string;
    sessionId: string;
    parentSessionId: string;
    name?: string | undefined;
    title?: string | undefined;
    pool?: string | undefined;
    settled: boolean;
    tokens?: number | undefined;
    cost?: number | undefined;
};
type Invalidation = {
    member(owner: string, key: string): void;
    activity(owner: string, key: string): void;
    reset(): void;
};
export declare function createRoster(journal: LeadJournal, changed: (owner: string) => void, invalidate?: Invalidation): {
    record: (owner: string, entry: Remote) => void;
    workflow: (owner: string, run: ReturnType<typeof summarizeRun>, identity?: {
        id: string;
    }) => void;
    transition: (owner: string, key: string, running: boolean) => void;
    flush: (owner: string) => void;
    pause: (owner: string) => void;
    disconnect: () => void;
    restore: () => void;
    finish: (owner: string, key: string) => void;
    live: (owner: string) => Map<string, number>;
    ready: () => void;
    hasSnapshot: () => boolean;
    observe: (key: string) => void;
    known: (key: string) => boolean;
    parent: (key: string) => string | undefined;
    ancestor: (key: string) => string | undefined;
    drop: (node: string) => void;
};
export {};
