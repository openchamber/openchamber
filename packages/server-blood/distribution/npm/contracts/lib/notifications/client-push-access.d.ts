import type { BearerRequest, RemoteClient } from '../client-auth/contracts.js';
interface ClientPushAccessDependencies {
    listClients: () => Promise<RemoteClient[]>;
    removeDevicesOfSessions: ((sessionKeys: string[], keep: Set<string>) => Promise<void>)[];
    authenticateBearerClient: (req: BearerRequest) => Promise<RemoteClient | null>;
    isClientUsable?: (clientId: string) => Promise<boolean>;
}
export declare const createClientPushAccess: ({ listClients, removeDevicesOfSessions, authenticateBearerClient, isClientUsable }: ClientPushAccessDependencies) => {
    invalidSessionKeys: () => Promise<Set<string>>;
    isLocalOnlyRequest: (req: BearerRequest, uiSessionToken: string) => Promise<boolean>;
    removeDevicesOfClients: (clientIds: string[]) => Promise<void>;
    accountDeviceIdsBySession: () => Promise<Map<string, string>>;
};
export {};
