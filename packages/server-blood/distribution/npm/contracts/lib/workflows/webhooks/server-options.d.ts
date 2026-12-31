import type nodeCrypto from 'node:crypto';
import type { RelayKeyStore } from '../../relay/key-store.js';
import type { ShareRelaySettings } from '../../share-pages/contracts.js';
import type { GitHubHooksClient } from './runtime.js';
export declare const createWebhookServerOptions: ({ crypto, relayKeyStore, readSettings }: {
    crypto: typeof nodeCrypto;
    relayKeyStore: RelayKeyStore;
    readSettings: () => Promise<ShareRelaySettings | null>;
}) => {
    relay: {
        serverId: () => Promise<string>;
        sync: (base: string, encKey: import("../../relay/key-store.js").RelayPublicJwk, hooks: Array<{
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
    relayBase: () => Promise<string | null>;
    isBlocked: () => boolean;
    forcesReadOnly: () => boolean;
    identity: () => Promise<import("../../relay/identity.js").RelayIdentity>;
    github: (directory: string) => Promise<GitHubHooksClient>;
};
