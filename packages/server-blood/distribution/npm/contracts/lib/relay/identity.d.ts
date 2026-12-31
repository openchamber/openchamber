import type { RelaySigningDependencies } from './signing-key.js';
import type { RelayPublicJwk } from './key-store.js';
export interface RelayIdentity {
    serverId: string;
    hostEncPubJwk: RelayPublicJwk;
    hostEncPrivateKey: CryptoKey;
    signingPublicJwk: RelayPublicJwk;
    sign: (message: string) => string;
    signRelayAuth: (role: string, connectionId?: string | null) => {
        ts: number;
        sig: string;
        pk: string;
    };
}
export declare const createRelayIdentityRuntime: (deps: RelaySigningDependencies) => {
    getRelayIdentity: () => Promise<RelayIdentity>;
};
