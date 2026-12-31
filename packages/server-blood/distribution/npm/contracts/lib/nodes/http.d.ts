import { type MachineIcon } from '../node-self/machine-icon.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { NodesHost } from './host.js';
import type { activityOf } from '../node-self/resources.js';
import type { PreviewListeners } from './preview-listeners.js';
import type { createDomainPreviews } from './preview-domain.js';
export declare const NODES_ROUTE = "/api/openchamber/nodes";
interface AutoChoice {
    target: {
        kind: 'local';
    } | {
        kind: 'node';
        nodeId: string;
        name: string;
    } | null;
    directory?: string | null;
    reason?: string | null;
    passed: {
        name: string;
        reason: string;
    }[];
}
export declare function registerNodesRoutes(app: Application, { express, getHost, blockedMessage, previews, domainPreviews, isHubCaller, setSlots, setIcon, chooseAuto, localActivity, isHubComputer, localName, renewAccountNode }: {
    setIcon: (nodeId: string, icon: MachineIcon) => Promise<void>;
    express: ExpressFactory;
    localName: () => string;
    getHost: () => NodesHost | null;
    blockedMessage: string;
    previews: PreviewListeners;
    domainPreviews: ReturnType<typeof createDomainPreviews>;
    isHubCaller: (req: Request) => Promise<boolean>;
    setSlots?: (nodeId: string, total: number) => Promise<void>;
    localActivity?: () => Promise<ReturnType<typeof activityOf>>;
    chooseAuto: (directory: string, model: string | null, selected?: {
        id: string;
        directory: string;
    }) => Promise<AutoChoice>;
    isHubComputer: (req: Request) => Promise<boolean>;
    renewAccountNode?: ((id: string, serverId: string) => ReturnType<NodesHost['retry']>) | undefined;
}): void;
export {};
