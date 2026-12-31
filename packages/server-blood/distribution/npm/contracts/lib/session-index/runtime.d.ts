import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { IndexerSession } from '../message-search/indexer.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { type ArchiveOverlay, type IndexedSession, type SessionIndexChange } from './index.js';
interface SessionIndexRuntimeOptions {
    observeHidden?: (record: JsonValue) => void;
    buildOpenCodeUrl: (route: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeStatus'>;
    readArchiveOverlay: () => Promise<ArchiveOverlay>;
    hiddenSessions: {
        add: (sessionID: string) => void;
        has: (sessionID: string) => boolean;
    };
}
export declare const createSessionIndexRuntime: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, readArchiveOverlay, hiddenSessions, observeHidden, }: SessionIndexRuntimeOptions) => {
    index: {
        rebuild: () => Promise<boolean>;
        created(record: JsonValue): void;
        onUsage(listener: (entry: IndexedSession) => void): () => boolean;
        observe(payload: JsonValue | undefined): void;
        touch(sessionID: string): void;
        markStale(): void;
        settle: () => Promise<void>;
        whenSettled(): Promise<boolean>;
        state: () => import("./index.js").SessionIndexState;
        whenReady: () => Promise<boolean>;
        get: (sessionID: string) => IndexedSession | null;
        currentWalkLink: (sessionID: string) => import("../session-lineage.js").SessionWalkLink | undefined;
        entries: () => Iterable<IndexedSession>;
        tree(root: string): Iterable<IndexedSession>;
        leads: () => Iterable<IndexedSession>;
    };
    subscribe: (listener: (change?: SessionIndexChange) => void) => () => void;
    listLeads: (signal: AbortSignal) => Promise<{
        id: string;
        directory: string;
    }[]>;
    markStale: () => void;
    observeWirePayload: (payload: JsonValue | undefined) => void;
    noteArchiveChange: (sessionID: string) => void;
    sessionHooks: (notifyArchive: (sessionID: string, archivedAt: number | null) => void) => {
        indexCreated: (record: JsonValue) => void;
        onSessionArchived(sessionID: string, archivedAt: number | null): void;
    };
    registerRoutes: (app: Application) => void;
    listRootSessions: () => Promise<IndexerSession[] | null>;
    readInventory: () => Promise<Map<string, string> | null>;
};
export {};
