import type { ShareSigner } from '../../share-pages/relay-client.js';
import type { RelayPublicJwk } from '../../relay/key-store.js';
export declare class HookRelayError extends Error {
    status: number;
    constructor(message: string, status: number);
}
export declare const createHookRelayClient: ({ getSigner, fetchImpl, now }: {
    getSigner: () => Promise<ShareSigner>;
    fetchImpl?: typeof fetch;
    now?: () => number;
}) => {
    serverId: () => Promise<string>;
    sync: (base: string, encKey: RelayPublicJwk, hooks: Array<{
        id: string;
        accepting: boolean;
    }>) => Promise<{
        pending: Record<string, number>;
        dropped: Record<string, number>;
    }>;
    collect: (base: string, want: Record<string, number>) => Promise<{
        id: string;
        hookId: string;
        receivedAt: number;
        blob: string;
    }[]>;
    ack: (base: string, ids: string[]) => Promise<void>;
};
export type HookRelayClient = ReturnType<typeof createHookRelayClient>;
