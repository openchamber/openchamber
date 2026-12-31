import http from 'node:http';
import { normalizeGitCredentialEndpoint } from './credential-resolver.js';
import type { createGitCredentialResolver } from './credential-resolver.js';
type CredentialEndpoint = ReturnType<typeof normalizeGitCredentialEndpoint>;
type HttpsCredential = Extract<Awaited<ReturnType<ReturnType<typeof createGitCredentialResolver>['resolve']>>, {
    transport: 'https';
}>;
interface BrokerOptions {
    capacity?: number;
    ttlMs?: number;
    now?: () => number;
    createServer?: typeof http.createServer;
}
export declare const GIT_CREDENTIAL_NONCE_ENV = "OPENCHAMBER_GIT_CREDENTIAL_NONCE";
export declare const parseGitCredentialQuery: (value: string) => Record<string, string>;
export declare function createGitCredentialBroker({ capacity, ttlMs, now, createServer, }?: BrokerOptions): Readonly<{
    start: () => Promise<void>;
    issue: ({ operationId, credential, endpointAliases }: {
        operationId: string;
        credential: HttpsCredential;
        endpointAliases?: readonly CredentialEndpoint[];
    }) => Readonly<{
        env: Readonly<{
            OPENCHAMBER_GIT_CREDENTIAL_NONCE: string;
        }>;
        gitConfigArgs: readonly string[];
        expiresAt: number;
        redactionSecrets: readonly string[];
        revoke: () => boolean;
    }>;
    revoke: (operationId: string) => boolean;
    cleanup: () => void;
    snapshot: () => Readonly<{
        activeOperations: number;
        capacity: number;
        ttlMs: number;
        listening: boolean;
    }>;
    close: () => Promise<void>;
}>;
export {};
