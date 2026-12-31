type KeyedItem = {
    id: string;
    clientKey?: string;
};
export declare const isClientKey: (value: string) => boolean;
export declare const parseClientKey: (value: string) => string;
export declare function createEnqueueCancels(): {
    settledItemId: (sessionId: string, clientKey: string, items: KeyedItem[]) => string | null | undefined;
    cancel: <T extends KeyedItem>(sessionId: string, clientKey: string, items: T[], sendingId: string | undefined) => T | null;
    delivered: (sessionId: string, item: KeyedItem) => void;
};
export {};
