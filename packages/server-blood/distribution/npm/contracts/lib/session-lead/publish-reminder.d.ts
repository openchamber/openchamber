import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { type ArchiveOverlay } from '../session-index/index.js';
export declare const PUBLISH_REMINDER_SOURCE = "openchamber-publish-reminder";
export declare const isTurnInput: ({ type }: {
    type: string;
}) => boolean;
export declare const isPublishReminder: ({ metadata }: {
    metadata?: unknown;
}) => boolean;
export declare const isFromUser: ({ type, metadata }: {
    type: string;
    metadata?: unknown;
}) => boolean;
export interface UnseenTurn {
    mark: number;
    cards: string[];
    publishes: string[];
}
export interface TurnEnd {
    id: string;
    time?: {
        created?: number | undefined;
    } | undefined;
}
export declare const publishReminderText: (titles: readonly string[], cancelled: boolean) => string;
export declare const createPublishReminder: ({ client, readSessionMetadata, readArchiveOverlay }: {
    client: (directory: string) => SessionClient;
    readSessionMetadata: (sessionId: string, options: {
        directory: string;
    }) => Promise<SessionMetadata | null | undefined>;
    readArchiveOverlay: () => Promise<ArchiveOverlay>;
}) => (sessionID: string, directory: string, end: TurnEnd, turns: readonly UnseenTurn[], stop: AbortSignal) => Promise<void>;
