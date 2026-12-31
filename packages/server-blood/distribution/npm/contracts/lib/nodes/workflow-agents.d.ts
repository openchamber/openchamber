import type { DeliveredTurn } from '../workflows/contracts.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { AutoSources } from './auto.js';
import type { Delegation } from './delegation.js';
import type { NodeRecord } from './registry.js';
import type { WorkflowAgentResults } from './result-delivery.js';
export declare const machineAgentPort: () => MachineAgentPort | null;
export declare const attachMachineAgentPort: (next: MachineAgentPort | null) => void;
export declare const workflowAgentResults: (receive: (turn: DeliveredTurn) => Promise<boolean>) => WorkflowAgentResults;
type LegacyOptions = {
    host: Pick<AutoSources, 'liveOf'> & {
        known(): Promise<NodeRecord[]>;
        isBlocked(): boolean;
    };
    delegation: Pick<Delegation, 'resolveNodeForAgents' | 'callerIdentity' | 'projectsOf' | 'matchingFolders' | 'callJson'>;
    autoSources: Omit<AutoSources, 'nodes' | 'liveOf'>;
    localName: () => string;
    drain: (nodeId: string) => void;
};
type CurrentOptions = Omit<LegacyOptions, 'autoSources' | 'localName'> & { askStatus: AutoSources['askStatus'] };
type CurrentPort = MachineAgentPort & {
    requireCoordinator(ref: string): Promise<void>;
    candidates(input: Parameters<MachineAgentPort['candidates']>[0] & { coordinator?: boolean }): ReturnType<MachineAgentPort['candidates']>;
    call(nodeId: string, request: Parameters<MachineAgentPort['call']>[1] & { input: { coordinator?: boolean } }): ReturnType<MachineAgentPort['call']>;
};
export declare function createMachineAgentPort(options: CurrentOptions): CurrentPort;
export declare function createMachineAgentPort(options: LegacyOptions): MachineAgentPort;
