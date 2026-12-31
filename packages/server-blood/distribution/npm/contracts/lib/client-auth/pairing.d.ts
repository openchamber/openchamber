import type { PairingClientKind, PairingDependencies, PairingInput, PairingSession, RedemptionInput } from './contracts.js';
import type { RequestHandler } from '../shared/http-contracts.js';
export declare const normalizePairingClientKind: (value: string | null | undefined) => PairingClientKind | null;
export declare const refusePairingByPolicy: RequestHandler<Pick<PairingInput, 'allowedClientKinds'> | undefined>;
export declare const createClientPairingRuntime: ({ fsPromises, path, crypto, storePath, remoteClientAuthRuntime, ttlMs, refusesClientKind, }?: PairingDependencies) => {
    createPairingSession: ({ label, clientName, allowedClientKinds, createdByClientId, usesRelay, localOnly }?: PairingInput) => Promise<{
        pairing: {
            id: string;
            createdAt: string;
            expiresAt: string;
            usedAt: string | null;
            cancelledAt: string | null;
            clientId: string | null;
            label: string;
            fingerprint: string;
            allowedClientKinds: PairingClientKind[];
            createdByClientId: string | null;
            usesRelay: boolean;
            localOnly: boolean;
            secret: string;
        };
    }>;
    listPendingSessions: () => Promise<PairingSession[]>;
    hasActiveRelaySession: () => Promise<boolean>;
    cancelPairingSession: (id: string | null | undefined) => Promise<{
        cancelled: boolean;
        pairing?: undefined;
    } | {
        cancelled: boolean;
        pairing: PairingSession;
    }>;
    redeemPairingSession: ({ pairingId, secret, clientLabel, clientKind, deviceName, devicePlatform, deviceModel, appVersion, dedupeKey, hubServerId, }?: RedemptionInput) => Promise<{
        pairing: PairingSession;
        client: import("./contracts.js").RemoteClient;
        token: string;
        replacedClientIds: string[];
    }>;
};
