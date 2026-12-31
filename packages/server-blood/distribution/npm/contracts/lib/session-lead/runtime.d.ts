import type { LeadBriefStore } from './brief-store.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { LeadDigest } from './metadata.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import type { ArchiveOverlay } from '../session-index/index.js';
export declare const SLEEP_COMPACTION_MIN_TOKENS = 200000;
export interface LeadChild {
    id: string;
    title?: string | undefined;
    status?: {
        type: string;
    } | undefined;
}
export interface LeadModel {
    id: string;
    providerID: string;
    family: string | null;
    modelID: string | null;
    cacheLifetimeMs: number | null;
    window: number | null;
}
export interface SessionLeadRuntimeOptions {
    briefs: Pick<LeadBriefStore, 'read' | 'remove'>;
    readSessionMetadata: (sessionId: string, options: {
        directory: string;
    }) => Promise<SessionMetadata | null | undefined>;
    buildOpenCodeUrl: (route: string, directory: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    readModel: (sessionId: string, directory: string) => Promise<LeadModel | null>;
    readSettings?: (() => Promise<{
        leadsAutoCompact?: unknown;
    }>) | undefined;
    isSessionWarm?: ((sessionId: string, cacheLifetimeMs: number) => boolean) | undefined;
    listChildren: (sessionId: string) => Promise<LeadChild[]>;
    listLeads: (signal: AbortSignal) => Promise<{
        id: string;
        directory: string;
    }[]>;
    readArchiveOverlay: () => Promise<ArchiveOverlay>;
    inboxEmpty: (sessionID: string, directory: string, signal: AbortSignal) => Promise<boolean>;
    runInArchiveQueue: <Result>(sessionId: string, work: () => Promise<Result>) => Promise<Result>;
    clearInherited: (sessionId: string, parentId: string, directory: string) => Promise<{
        changed: boolean;
    }>;
    quiet?: Pick<QuietCompaction, 'mark' | 'unmark'> | undefined;
    fetchImpl?: typeof fetch;
    requestDeadline?: () => AbortSignal;
    now?: () => number;
    setTimer?: typeof setTimeout;
    clearTimer?: typeof clearTimeout;
    warn?: (...args: unknown[]) => void;
}
export declare const sleepSummaryText: ({ sessionId, digest, children }: {
    sessionId: string;
    digest: LeadDigest | undefined;
    children: LeadChild[] | null;
}) => string;
export declare const createSessionLeadRuntime: ({ briefs, readSessionMetadata, buildOpenCodeUrl, getOpenCodeAuthHeaders, readModel, readSettings, isSessionWarm, listChildren, listLeads, readArchiveOverlay, inboxEmpty, runInArchiveQueue, clearInherited, quiet, fetchImpl, requestDeadline, now, setTimer, clearTimer, warn, }: SessionLeadRuntimeOptions) => {
    processPayload: (payload: TranslatedEvent, directory: string) => void;
    resumeSleep: () => Promise<void>;
    pauseResume: () => void;
    sleepSummary: (sessionId: string, directory: string) => Promise<string | null>;
    isBusy: (sessionId: string) => Promise<boolean>;
    stop: () => void;
};
