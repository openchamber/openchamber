import type { PublicTrackedItemState, ServerTrackedItemState, TrackedItem, TrackedItemRefresh, TrackedItemsServiceOptions } from './contracts.js';
export declare function createTrackedItemsService({ readers, send, isConnectionOpen, persistence, log, }: TrackedItemsServiceOptions): {
    ready: () => Promise<void>;
    setInterest(connectionId: string, items: Map<string, TrackedItem>, { visible }?: {
        visible?: boolean | undefined;
    }): PublicTrackedItemState[];
    setServerInterest(owner: string, items: Map<string, TrackedItem>, { queueRemovals }?: {
        queueRemovals?: boolean;
    }): void;
    subscribe(listener: (states: ServerTrackedItemState[]) => void): () => boolean;
    setPresence(connectionId: string, visible: boolean): void;
    refresh(items: TrackedItem[]): void;
    refreshItem(provider: string, { owner, repo, number, identifier }: TrackedItemRefresh): void;
    refreshProvider(provider: string): void;
    noteTurnFinished(): void;
    dispose(): void;
};
