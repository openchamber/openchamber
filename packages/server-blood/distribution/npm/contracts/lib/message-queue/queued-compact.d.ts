import type { JsonValue } from '../shared/json-values.js';
import type { QueueSendConfig } from './send-config.js';
export interface QueuedCompactFields {
    action?: 'compact';
    actionSelection?: 'captured';
}
export interface QueuedCompactState extends QueuedCompactFields {
    actionId?: string;
}
type QueuedCompactItem = QueuedCompactState & {
    sendConfig: QueueSendConfig;
};
type OpenCodePostBody = {
    model: {
        providerID: string;
        id: string;
        variant?: string;
    };
} | {
    id: string;
    delivery: 'queue';
};
type OpenCodeRequest = (path: string, body?: OpenCodePostBody) => Promise<JsonValue | undefined>;
export declare class UnconfirmedCompactError extends Error {
}
export declare const parseQueuedCompact: (action: string, actionSelection: string, sendConfig: QueueSendConfig | null, hasMessagePayload: boolean) => QueuedCompactFields;
export declare const publicQueuedCompactFields: ({ action, actionSelection }: QueuedCompactFields) => QueuedCompactFields;
export declare const restoredQueuedCompactState: (actionId: string) => Pick<QueuedCompactState, 'actionId'>;
export declare function dispatchQueuedCompact(options: {
    item: QueuedCompactItem;
    sessionId: string;
    now: () => number;
    persist: () => Promise<void>;
    request: OpenCodeRequest;
}): Promise<{
    admittedEarlier: boolean;
}>;
export {};
