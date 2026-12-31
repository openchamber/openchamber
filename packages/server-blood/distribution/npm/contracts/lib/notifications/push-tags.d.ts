import type { createApnsRuntime } from './apns-runtime.js';
import type { JsonValue } from './contracts.js';
export interface PushClaim {
    sessionId: string;
    spaceId?: string;
    cause: JsonValue;
    native: boolean;
    nativeNid?: JsonValue;
    nid: JsonValue;
    skipTurnStart?: boolean;
}
interface PushTagsState {
    open: [JsonValue, PushClaim][];
    cleared: [JsonValue, JsonValue][];
}
export interface PushTagsStore {
    read: () => Promise<JsonValue>;
    write: (state: PushTagsState) => Promise<void>;
}
export declare const createDiskPushTagsStore: (filePath: string) => PushTagsStore;
export declare const OPEN_PUSH_TAGS_LIMIT = 500;
export declare const isPluginTag: (tag: JsonValue) => tag is string;
export declare const keepNewest: <Key, Value>(map: Map<Key, Value>, limit: number) => void;
export declare const createPushTags: (store: PushTagsStore | null, clearApnsNotifications: ReturnType<typeof createApnsRuntime>['clearApnsNotifications'] | null) => {
    open: Map<JsonValue, PushClaim>;
    restored: Promise<void>;
    persist: () => void;
    claimTag: (tag: string, input: {
        sessionId: string;
        cause?: JsonValue;
        spaceId?: string | null;
    }) => Promise<PushClaim>;
    claimRestoredTag: (tag: string, { sessionId, cause, spaceId }: {
        sessionId: string;
        cause?: JsonValue;
        spaceId?: string | null;
    }) => PushClaim;
    isCurrent: (tag: string, claim: PushClaim) => boolean;
    release: (tag: string, claim: PushClaim) => void;
    clear: (tags: JsonValue[], viewed?: ReadonlyMap<JsonValue, PushClaim>) => void;
    clearTag: (tag: string, cause?: JsonValue) => Promise<void>;
    recordDelivery: (claim: PushClaim, native: boolean) => void;
    nextNotificationId: () => string;
    detach: (tag: string) => void;
    clearPendingBadge: () => void;
    countBadge: (tag: string) => number;
    clearEntriesForPush: (tag: string, native: boolean) => JsonValue[];
};
export {};
