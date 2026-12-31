import type { MetadataDecider, SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
export declare const HANDOVER_NOTE_SOURCE = "openchamber-lead-handover";
interface LeadHandoverOptions {
    resolveSessionDirectory: (sessionId: string) => Promise<string | null>;
    readSessionMetadata: (sessionId: string, options: {
        directory: string;
    }) => Promise<SessionMetadata | null | undefined>;
    updateMetadata: (sessionId: string, decide: MetadataDecider, directory: string) => Promise<{
        changed: boolean;
    }>;
    openCode: (directory: string) => SessionClient;
    isBusy: (sessionId: string) => Promise<boolean>;
    registerResult: (entry: {
        parentSessionId: string;
        sessionId: string;
        dispatchedAt: number;
        afterIdleId?: string | null;
    }) => Promise<{
        id: string;
    }>;
    createError: (message: string, status: number) => Error;
    warn?: (...args: unknown[]) => void;
    now?: () => number;
}
export declare const handoverText: ({ title, sessionId, running }: {
    title: string;
    sessionId: string;
    running: boolean;
}) => string;
export declare const createLeadHandover: ({ resolveSessionDirectory, readSessionMetadata, updateMetadata, openCode, isBusy, registerResult, createError, warn, now, }: LeadHandoverOptions) => {
    handOver: (sessionId: string, leadId: string) => Promise<{
        sessionId: string;
        leadId: string;
    }>;
};
export {};
