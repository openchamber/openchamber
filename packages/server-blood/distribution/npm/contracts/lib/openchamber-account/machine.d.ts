import type { AccountApiClient, DeviceInfo, HeartbeatBody, PublicJwk } from './api-client.js';
import type { AccountStore, SignedInAccount } from './store.js';
export declare const LEASE_MS: number;
export type HostEndpoints = HeartbeatBody['endpoints'];
export type RelayIdentity = {
    serverId: string;
    publicJwk: PublicJwk;
    sign: (message: string) => string;
};
export type AccountReconcile = {
    accountId: string;
    liveDeviceIds: string[];
    accessEpoch: number;
};
export type AccountLease = {
    accountId: string;
    deviceId: string;
    instanceId: string | null;
    accessEpoch: number;
    liveDeviceIds: string[];
    expiresAt: number;
};
type ActiveApi = {
    apiUrl: string;
    client: AccountApiClient;
};
export declare const ownerOf: (entries: SignedInAccount[], apiUrl: string) => SignedInAccount | null;
export declare const createMachineRuntime: ({ store, now, device, activeApi, getRelayIdentity, onReconcile, onOwnerRevoked, onChange, onSettled }: {
    store: AccountStore;
    now: () => number;
    device: Omit<DeviceInfo, 'installId'>;
    activeApi: () => ActiveApi | null;
    getRelayIdentity: () => Promise<RelayIdentity | null>;
    onReconcile: (reconcile: AccountReconcile) => void;
    onOwnerRevoked: (owner: SignedInAccount) => void;
    onChange: () => void;
    onSettled: () => void;
}) => {
    beat: () => Promise<void>;
    owner: () => {
        apiUrl: string;
        accountId: string;
        deviceId: string;
        siteUrl: string;
        token: string;
        profile: {
            id: string;
            email: string;
            emailVerified: boolean;
            pendingEmail: string | null;
            firstName: string | null;
            lastName: string | null;
            avatarUrl: string | null;
            managed: {
                orgId: string;
                orgName: string;
            } | null;
            createdAt: number;
        };
        avatar: {
            sourceUrl: string;
            contentType: string;
        } | null;
        installId: string | null;
        signedInAt: number;
        checkedAt: number;
        machine: {
            instanceId: string | null;
            relayServerId: string | null;
            relayClaim: "claimed" | "conflict" | "none";
            lastHeartbeatAt: number | null;
            accessEpoch: number | null;
            liveDeviceIds: string[];
            pushDevicesVersion: string | null;
        };
    } | null;
    setHostEndpoints(provider: () => Promise<HostEndpoints>): void;
    lease(): AccountLease | null;
    start(): void;
    stop(): void;
};
export type MachineRuntime = ReturnType<typeof createMachineRuntime>;
export {};
