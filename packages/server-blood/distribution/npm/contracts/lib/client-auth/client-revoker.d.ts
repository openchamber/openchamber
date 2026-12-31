import type { RemoteClient } from './contracts.js';
interface ClientRevokerDependencies {
    remoteClients: {
        listClients: () => Promise<RemoteClient[]>;
        revokeClient: (id: string, denyAccess?: boolean) => Promise<{
            revoked: boolean;
            client?: RemoteClient | undefined;
        }>;
    };
    removeClientPushDevices?: ((clientIds: string[]) => Promise<void>) | undefined;
    reconcileRelay?: (() => Promise<void>) | undefined;
    closeClientConnections?: ((clientId: string) => number) | undefined;
}
interface AccountClientsRevocation {
    accountId: string;
    liveDeviceIds: readonly string[];
}
export declare const createClientRevoker: ({ remoteClients, removeClientPushDevices, reconcileRelay, closeClientConnections, }: ClientRevokerDependencies) => {
    revoke: (ids: readonly string[], reason: string, denyAccess?: boolean) => Promise<RemoteClient[]>;
    revokeAccountClients: ({ accountId, liveDeviceIds }: AccountClientsRevocation) => Promise<string[]>;
    revokeAllAccountClients: (accountId: string) => Promise<string[]>;
    revokeUnprovenAccountClients: () => Promise<string[]>;
    revokeRemovedMemberClients: (accountId: string, liveDeviceIds: ReadonlySet<string>) => Promise<string[]>;
    revokeAccountMachineClients: () => Promise<string[]>;
    closeAccountClientStreams: (accountId: string) => Promise<void>;
};
export type ClientRevoker = ReturnType<typeof createClientRevoker>;
export {};
