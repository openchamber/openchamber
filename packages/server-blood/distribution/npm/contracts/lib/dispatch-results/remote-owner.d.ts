import { z } from 'zod';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { DispatchResultMessage } from './message.js';
import type { DispatchEntry } from './runtime.js';
export declare const remoteEntryOwnerSchema: z.ZodObject<{
    hub: z.ZodString;
    hubLabel: z.ZodString;
}, z.core.$strip>;
export type RemoteEntryOwner = z.infer<typeof remoteEntryOwnerSchema>;
export interface DispatchOutbox {
    write(entry: OutboxEntry): Promise<void>;
}
interface OwnedEntry {
    parentSessionId: string;
    remoteOwner?: RemoteEntryOwner | undefined;
}
export declare const ownerKeyOf: (entry: OwnedEntry) => string;
export declare const ownerKeyOfSession: (session: {
    metadata?: unknown;
    time?: {
        archived?: number | null | undefined;
    } | undefined;
}) => string | null;
export declare const takeoverMessage: (entry: Pick<DispatchEntry, 'sessionId' | 'held'>, title: string, machine: string) => DispatchResultMessage;
export declare const writeToOutbox: (outbox: DispatchOutbox | null, entry: OwnedEntry & {
    sessionId: string;
    messageId?: string | undefined;
    silent?: boolean | undefined;
    closing?: true | undefined;
}, message: DispatchResultMessage, at: number) => Promise<void>;
export declare const createTakeoverReporter: ({ outbox, machineLabel, now, hasFollower }: {
    outbox: () => DispatchOutbox | null;
    machineLabel: () => string;
    now: () => number;
    hasFollower: (sessionId: string, ownerKey: string) => Promise<boolean>;
}) => (sessionId: string, before: SessionMetadata | undefined, after: SessionMetadata) => Promise<(() => Promise<void>) | undefined>;
export {};
