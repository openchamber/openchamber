import type { AccountDevice, AccountInstance, PublicJwk } from './api-client.js';
export type MachineRoute = {
    kind: 'direct';
    label: 'lan';
    url: string;
    sig: string | null;
} | {
    kind: 'relay';
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: PublicJwk;
    sig: string | null;
};
export type AccountMachine = {
    source: 'account';
    id: string;
    instanceId: string | null;
    serverId: string | null;
    name: string;
    surface: 'desktop' | 'server' | 'mobile' | 'browser';
    platform: string | null;
    version: string | null;
    online: boolean;
    lastSeenAt: number | null;
    relay: 'connected' | 'claimed' | 'none';
    current: boolean;
    routes: MachineRoute[];
};
export declare const toMachineList: (instances: AccountInstance[], devices: AccountDevice[], selfDeviceId: string) => AccountMachine[];
