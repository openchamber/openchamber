export interface ContextObligatoryOptions {
    buildOpenCodeUrl: (path: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    persistContextCursor: (sessionId: string, directory: string, patch: {
        openchamber: {
            context_obligatory_last_compaction_message_id: unknown;
        };
    }) => Promise<StoredMetadata | void>;
    readSessionMetadata: (sessionId: string) => Promise<StoredMetadata | null | undefined>;
}
export interface StoredMetadata {
    openchamber?: unknown;
}
export interface ContextObligatoryEvent {
    type?: string;
    properties?: {
        sessionID?: unknown;
        directory?: string | undefined;
    };
}
export declare const createContextObligatoryRuntime: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, persistContextCursor, readSessionMetadata, }: ContextObligatoryOptions) => {
    processPayload: (payload: ContextObligatoryEvent | null | undefined, directoryHint?: string) => Promise<void> | undefined;
    stop: () => void;
};
