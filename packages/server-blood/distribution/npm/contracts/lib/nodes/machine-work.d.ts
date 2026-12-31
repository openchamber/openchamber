import type { ControlInput } from '../openchamber-control/contracts.js';
import type { MachineAnswer } from '../openchamber-control/remote-children.js';
import type { SlotReservation } from '../node-self/slots.js';
import type { AutoLive, AutoSources } from './auto.js';
import type { Delegation } from './delegation.js';
import type { Delegations } from './delegations.js';
import type { NodeRecord } from './registry.js';
export declare const MACHINE_ACTIONS: Set<string>;
interface MachineWorkContext {
    bindWake?: ((item: string) => void) | undefined;
    contextSessionId: string | null;
    contextDirectory: string | null;
}
type MachineWorkDependencies = {
    host: {
        known(): Promise<NodeRecord[]>;
        liveOf(nodeId: string): AutoLive;
        isBlocked(): boolean;
    };
    delegation: Delegation;
    delegations: Delegations;
    holderOf: (sessionId: string) => string | null | Promise<string | null>;
    isHubSession: (sessionId: string) => Promise<boolean>;
    localName: () => string;
    blockedMessage: string;
    reread: (nodeId: string) => void;
} & ({
    autoSources: Omit<AutoSources, 'nodes' | 'liveOf'>;
    reserveLocalSlot: () => Promise<SlotReservation>;
    agentsOf?: undefined;
    version?: undefined;
} | {
    autoSources?: undefined;
    reserveLocalSlot?: undefined;
    agentsOf?: () => Promise<string | null>;
    version?: string;
});
type Here<Answer> = (input?: ControlInput, chosenByAuto?: true) => Promise<Answer>;
export declare function createMachineWork(dependencies: MachineWorkDependencies): {
    route: <Answer>(action: string, input: ControlInput, context: MachineWorkContext, here: Here<Answer>) => Promise<Answer | MachineAnswer>;
    ownerOf: (sessionId: string) => Promise<string | null | undefined>;
    loadTeam: () => Promise<void>;
};
export {};
