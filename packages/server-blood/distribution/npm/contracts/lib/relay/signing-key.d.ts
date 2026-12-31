import type { KeyObject } from 'node:crypto';
import type { RelayKeyStore, RelayPublicJwk } from './key-store.js';
export interface RelaySigningDependencies {
    crypto: typeof import('node:crypto');
    relayKeyStore: RelayKeyStore;
}
export interface RelaySigningKeypair {
    privateKey: KeyObject;
    publicJwk: RelayPublicJwk;
}
export declare const getOrCreateRelaySigningKeypair: ({ crypto, relayKeyStore }: RelaySigningDependencies) => Promise<RelaySigningKeypair>;
export declare const canonicalPublicJwkString: (jwk: RelayPublicJwk) => string;
export declare const deriveServerId: ({ crypto }: Pick<RelaySigningDependencies, 'crypto'>, publicJwk: RelayPublicJwk) => string;
export declare const signRelayMessage: ({ crypto }: Pick<RelaySigningDependencies, 'crypto'>, privateKey: KeyObject, message: string) => string;
