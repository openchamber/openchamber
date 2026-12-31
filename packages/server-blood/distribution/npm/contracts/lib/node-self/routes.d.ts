import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { DispatchOutboxStore } from './outbox.js';
import type { NodeStatus } from './status.js';
import { type MachineIcon } from './machine-icon.js';
import type { NodeProject } from './projects.js';
import type { NodeSidebar } from './sidebar.js';
export declare const NODE_SELF_ROUTE = "/api/openchamber/node";
export interface HubCaller {
    hub: string;
    hubLabel: string;
}
export type ReadAgentsOff = (req: Request) => Promise<boolean | undefined>;
export declare function registerHubAgentGate(app: Application, agentsOff: ReadAgentsOff, parser: Pick<ExpressFactory, 'json'>): void;
export declare function registerNodeSelfRoutes(app: Application, { readStatus, readProjects, readSidebar, chatsRoots, isActiveClientToken, hubOf, agentsOff, outbox, writeSlotSetting, writeIcon }: {
    writeIcon: (icon: MachineIcon) => Promise<void>;
    readStatus: (confirm?: boolean) => Promise<NodeStatus>;
    readProjects: () => Promise<NodeProject[]>;
    readSidebar: () => Promise<NodeSidebar>;
    chatsRoots?: () => readonly string[];
    isActiveClientToken: (token: string, req: Request) => Promise<boolean>;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    agentsOff: ReadAgentsOff;
    outbox: DispatchOutboxStore;
    writeSlotSetting?: (total: number) => Promise<void>;
}): void;
