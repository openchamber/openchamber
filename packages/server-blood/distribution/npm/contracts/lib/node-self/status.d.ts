import type { MachineIcon } from './machine-icon.js';
import type { SlotReservations } from './slots.js';
import type { PendingStarts } from './pending-starts.js';
import type { Resources } from './resources.js';
import type { SatelliteStatus } from './satellite.js';
export declare const NODE_UPDATE_CAPABILITY = "node.update.v1";
export declare const NODE_QUOTA_CAPABILITY = "node.quota.v1";
export declare const NODE_QUOTA_LIMIT_RESETS_CAPABILITY = "node.quota-limit-resets.v1";
export declare const NODE_SECRET_ANSWER_CAPABILITY = "node.secret-answer.v1";
export declare const NODE_SQUAD_CAPABILITY = "node.squad.v1";
export declare const NODE_SQUAD_COORDINATOR = "node.squad.coordinator.v1";
export declare const NODE_SQUAD_COORDINATOR_WAIT = "node.squad.coordinator.v2";
export declare const NODE_SQUAD_PEERS = "node.squad.coordinator.v3";
export declare const NODE_SESSION_MOVE_WORKTREE_CAPABILITY = "node.session-move-worktree.v1";
export declare const NODE_CAPABILITIES: readonly string[];
export interface NodeSlots {
    total: number;
    busy: number;
    free: number;
}
export type LegacySlots = NodeSlots;
export interface NodeStatus {
    icon?: MachineIcon | undefined;
    v: 1;
    serverId: string;
    name: string;
    version: string;
    platform: string;
    capabilities: string[];
    running?: number;
    resources?: Resources | undefined;
    slots: NodeSlots;
    models: string[];
    satellite: SatelliteStatus[];
    agentsOff: string[];
}
export declare const defaultSlotCount: ({ cores, totalMemoryBytes }: {
    cores: number;
    totalMemoryBytes: number;
}) => number;
export interface NodeStatusDependencies {
    readIcon?: () => Promise<MachineIcon | undefined>;
    readServerId: () => Promise<string | null>;
    readName: () => string;
    version: string;
    platform: string;
    readSlotSetting: () => Promise<number | null>;
    machine: () => {
        cores: number;
        totalMemoryBytes: number;
    };
    readSessionStates: () => Readonly<Record<string, {
        status: string;
    }>>;
    readSessionParent: (sessionId: string) => Promise<string | null>;
    readModels: () => Promise<string[]>;
    readSatellite?: () => SatelliteStatus[];
    readAgentsOff?: () => Promise<string[]>;
    reservations?: SlotReservations;
}
type ResourceDependencies = Omit<NodeStatusDependencies, 'readSlotSetting' | 'machine' | 'reservations' | 'readModels'> & {
    reservations?: PendingStarts;
    readModels: (confirm?: boolean) => Promise<string[]>;
} & ({ readSlotSetting?: never; readResources?: (confirm?: boolean) => Promise<Resources> }
    | { readSlotSetting?: NodeStatusDependencies['readSlotSetting']; readResources: (confirm?: boolean) => Promise<Resources> }
    | { readSlotSetting?: NodeStatusDependencies['readSlotSetting']; machine?: NodeStatusDependencies['machine']; readResources?: never;
        reservations: PendingStarts });
export declare function createNodeStatusReader(dependencies: ResourceDependencies): {
    read(confirm?: boolean): Promise<NodeStatus & { running: number }>;
    readLoad(): Promise<{ running: number; load: number }>;
    trackStart: PendingStarts['reserve'];
};
export declare function createNodeStatusReader(dependencies: NodeStatusDependencies): {
    read: () => Promise<NodeStatus>;
    readSlots: () => Promise<NodeSlots>;
    reserveSlot: () => Promise<import("./slots.js").SlotReservation>;
};
