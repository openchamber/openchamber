import type { JsonValue } from '../event-stream/contracts.js';
import type { IndexedSession } from '../session-index/index.js';
import type { PendingRequests } from '../opencode/session-runtime.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { createStrategy } from './strategy.js';
import type { createRoster } from './roster.js';
import type { WaitingPageChange } from '../opencode/session-runtime.js';
import type { createPoolRuntime } from '../pools/runtime.js';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { createLeadOverview } from './overview.js';
import { type LeadJournal } from './journal.js';
export interface TeamSources {
    hasLeads?: (() => boolean) | undefined;
    executing?: ReturnType<typeof createPoolRuntime>['executing'] | undefined;
    pendingRequests: () => Readonly<Record<string, PendingRequests>>;
    indexed: (id: string) => IndexedSession | null;
    isQuiet: (id: string) => boolean;
    ready: () => Promise<boolean>;
}
interface Options extends TeamSources {
    assignmentsChanged?: (owner: string, member: string) => void;
    changedOverview?: (owner: string) => void;
    stepped?: (key: string) => void;
    probe?: SessionActivityProbe;
    roster?: ReturnType<typeof createRoster>;
    journal: LeadJournal;
    strategy: ReturnType<typeof createStrategy>;
    overview: ReturnType<typeof createLeadOverview>;
    live: () => Promise<string[]>;
    leads: (signal: AbortSignal) => Promise<{
        id: string;
    }[]>;
}
export declare function createLeadTeam({ journal, strategy, overview, indexed, ready, isQuiet, live, leads, pendingRequests, roster, executing, probe, changedOverview, assignmentsChanged, stepped, hasLeads }: Options): {
    watchWork: (notify: NonNullable<((owner: string, started: boolean, ownResult?: boolean) => void) | undefined>) => void;
    working: (owner: string) => {
        busy: boolean;
        jobs: boolean;
    } | null;
    observe: (event: TranslatedEvent, node?: {
        id: string;
        parent: string | null;
    }) => void;
    onInbox: (value: JsonValue, node?: string) => void;
    poolChanged: (parent: string, delta?: Parameters<typeof overview.syncPools>[1]) => string | null;
    indexChanged: (id?: string) => void;
    disconnect: () => void;
    recover: () => Promise<void>;
    dropNode: (node: string) => void;
    remotePending: (node: string) => void;
    page: ({ sessionId, callId, type }: WaitingPageChange) => void;
    ownerOf: (id: string, track?: string) => string | null;
    forget: (key: string) => void;
    background: {
        recover: () => Promise<void>;
        observe: (payload: JsonValue, node?: string) => void;
        reconcile: (only?: string) => void;
        drop: (node: string) => void;
        connected: (node: string) => void;
        stop: () => void;
        snapshot: (owner: string) => {
            observedBackgroundOwners: number;
            localJobSnapshot: string;
            remoteJobs: string;
        };
        remoteWait: (keys: ReadonlySet<string>, since: number) => "image" | "shell" | undefined;
    } | undefined;
    activity: (owner: string) => {
        observedBackgroundOwners?: number | undefined;
        localJobSnapshot?: string | undefined;
        remoteJobs?: string | undefined;
        waitingForHuman: number;
        executing: number;
    };
    continuing: Map<string, string>;
    isBusy: (key: string) => boolean;
    isHeld: (key: string) => boolean;
};
export {};
