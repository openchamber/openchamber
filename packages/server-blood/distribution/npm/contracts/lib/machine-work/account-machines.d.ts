import { type DeviceKeyAccess } from '../../vendor/account-core/index.js';
import type { MachinesHubAccess } from '../nodes/wiring.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
type AccountMachine = NonNullable<Awaited<ReturnType<OpenChamberAccountRuntime['machines']>>>[number];
export type AccountMachineState = 'connected' | 'connecting' | 'not-connected' | 'offline' | 'needs-keys' | 'failed' | 'removed' | 'no-route' | 'not-a-server';
export interface AccountMachineView {
    deviceId: string;
    instanceId: string | null;
    serverId: string | null;
    name: string;
    surface: AccountMachine['surface'];
    nodeId: string | null;
    state: AccountMachineState;
    error: string | null;
}
export interface AccountMachinesDependencies {
    hub: Pick<MachinesHubAccess, 'addNode' | 'knownNodes' | 'liveOfNode' | 'dataDir'>;
    account: () => Pick<OpenChamberAccountRuntime, 'lease' | 'machines' | 'connectGrant' | 'wake'>;
    keys: () => DeviceKeyAccess | null;
    isBlocked: () => boolean;
    autoConnect: boolean;
    now?: () => number;
    logger?: Pick<Console, 'warn' | 'info'>;
}
export declare function createAccountMachines({ hub, account, keys, isBlocked, autoConnect, now, logger }: AccountMachinesDependencies): {
    start: () => void;
    wake: (serverId: string) => Promise<void>;
    list: () => Promise<AccountMachineView[]>;
    connectNow: (serverId: string) => Promise<AccountMachineView[]>;
    renew: (nodeId: string, serverId: string) => Promise<import("../nodes/host.js").NodeView | null>;
    stop: () => void;
};
export {};
