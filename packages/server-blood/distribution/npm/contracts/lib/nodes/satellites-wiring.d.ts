import type { NodeProject } from '../node-self/projects.js';
import type { HubCaller } from '../node-self/routes.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import { type PrepareMachineFileSeal } from './file-sealing.js';
import type { NodesHost, NodeLiveStatus } from './host.js';
import type { NodeRecord } from './registry.js';
export declare const upsertSatelliteProject: (updateSettings: UpdateSettingsFromDisk, directory: string, label: string) => Promise<{
    [x: string]: unknown;
}>;
export declare const satelliteStartDirectory: (directory: string, worktreeRoot: string) => Promise<string>;
export declare function createSatelliteRuntime<Settings>({ dataDir, readSettings, updateSettings, readOwnProjects, known, update, liveOf, prepareMachineFileSeal, getRelayIdentity, request, want, hubOf, onChange }: {
    dataDir: string;
    readSettings: () => Promise<Settings>;
    updateSettings: UpdateSettingsFromDisk;
    readOwnProjects: () => Promise<NodeProject[]>;
    known: () => Promise<NodeRecord[]>;
    update: (nodeId: string, change: (node: NodeRecord) => NodeRecord) => Promise<NodeRecord | null>;
    liveOf: (nodeId: string) => {
        status: NodeLiveStatus | null;
    };
    prepareMachineFileSeal: PrepareMachineFileSeal;
    getRelayIdentity: () => Promise<RelayIdentity>;
    request: NodesHost['request'];
    want: (nodeId: string) => void;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    onChange: () => void;
}): {
    status: () => import("../node-self/satellite.js").SatelliteStatus[];
    observe: (nodeId: string, reconnected?: boolean) => void;
    forget: (nodeId: string) => void;
    views: (node: NodeRecord, reported: import("./satellites.js").SatelliteStatusEntry[] | null | undefined) => import("./satellites.js").SatelliteView[];
    hooks: {
        stateOf: (nodeId: string, identity: string) => "cloning" | "failed" | "files_refused" | "needs_sign_in" | "ready" | "removing" | "sending_files" | "unknown" | null;
    };
    registerRoutes: (app: Application, express: ExpressFactory) => void;
    start: () => Promise<void>;
    close: () => void;
};
