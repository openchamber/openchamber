import type { BearerRequest, ClientInput, CreatedClient, RemoteClient, RemoteClientDependencies } from './contracts.js';
export declare const isActiveClient: (client: Pick<RemoteClient, 'revokedAt' | 'expiresAt'>, now?: number) => boolean;
type AccountMachineIdentity = Pick<RemoteClient, 'clientKind' | 'authMethod' | 'accountDeviceKind' | 'accountId' | 'proofDeviceId'>;
type ClientAuthentication = {
    ok: boolean;
    clientId: string;
    sessionToken: string;
    client?: RemoteClient;
    hubServerId?: string | null;
};
export declare const isAccountMachineIdentity: (client: AccountMachineIdentity) => boolean;
export declare const createRemoteClientAuthRuntime: ({ fsPromises, path, crypto, storePath, accountAccessHolds, accountAccessPending, accountHubsAllowed, refusesClientKind }: RemoteClientDependencies & {
    refusesClientKind?: (kind: string) => boolean;
}) => {
    accountHubsAllowed: () => boolean;
    authenticateBearerToken: (token: string | null | undefined, req?: BearerRequest) => Promise<ClientAuthentication | null>;
    subscribeRevoked: (listener: (clientId: string) => void) => () => void;
    isClientUsable: (id: string) => Promise<boolean>;
    createClient: ({ label, fallbackLabel, expiresAt, clientKind, dedupeKey, authMethod, pairingId, deviceName, devicePlatform, deviceModel, appVersion, usesRelay, localOnly, accountId, accountDeviceId, accountDeviceKind, proofDeviceId, issuedBy, }?: ClientInput) => Promise<CreatedClient>;
    listClients: (includeUsability?: boolean) => Promise<RemoteClient[]>;
    hasActiveRelayClients: () => Promise<boolean>;
    purgeRevokedClients: () => Promise<{
        purged: number;
    }>;
    revokeClient: (id: string | null | undefined, denyAccess?: boolean) => Promise<{
        revoked: boolean;
        client?: undefined;
    } | {
        revoked: boolean;
        client: RemoteClient;
    }>;
    setAgentsOff: (id: string, agentsOff: boolean) => Promise<RemoteClient | null>;
    hubsWithAgentsOff: () => Promise<string[]>;
    subscribeAgentsOff: (listener: () => void) => () => void;
};
export {};
