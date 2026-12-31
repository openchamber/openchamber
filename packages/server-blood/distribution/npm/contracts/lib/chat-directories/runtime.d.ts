import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { JsonValue } from '../shared/json-values.js';
export interface ChatDirectoryCleanupOptions<Owner> {
    roots: string[];
    createClient: () => {
        session: Pick<ReturnType<typeof createOpenCodeClient>['session'], 'list' | 'get'>;
    };
    getOwner: () => Owner | null;
    readIndexedInventory?: () => Promise<Map<string, string> | null>;
    logger?: Pick<Console, 'warn'>;
}
export declare const createChatDirectoryCleanupRuntime: <Owner>({ roots, createClient, getOwner, readIndexedInventory, logger }: ChatDirectoryCleanupOptions<Owner>) => {
    onConnected(): Promise<void> | undefined;
    onDisconnected(): void;
    observeWirePayload(payload: JsonValue | undefined): void;
    processPayload(payload: TranslatedEvent | undefined): Promise<void> | undefined;
    stop(): Promise<[void | null, ...(void | undefined)[]]>;
};
