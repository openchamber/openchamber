import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { type HubStanding } from '../client-auth/hub-clients.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { SettingsReadOptions } from '../settings/settings-runtime.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import type { NodeWorkflowAgentsOptions } from '../node-self/workflow-agents.js';
import type { HubCaller } from '../node-self/routes.js';
import type { PendingStart } from '../node-self/pending-starts.js';
import type { SlotReservation } from '../node-self/slots.js';
import { type SaveMachineIcon } from '../node-self/machine-icon.js';
import type { MachineWork } from '../openchamber-control/remote-children.js';
import { openMachineFilePayload } from '../node-self/file-seal.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
import type { UpstreamPending } from '../upstreams/event-sources.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import type { HubCandidate } from '../upstreams/own-origin.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import { type PrepareMachineFileSeal } from './file-sealing.js';
import type { NodeUiEvent } from './events.js';
import type { NodesHost } from './host.js';
import type { ExternalEnrollRequest } from './enroll.js';
import type { RelayRoute } from './registry.js';
import type { TerminalAdmissionOptions } from '../terminal/socket-upgrade.js';
import type { TurnKind, ViaPatch } from './push-rule.js';
import { createResultDelivery } from './result-delivery.js';
import type { WorkflowAgentResults } from './result-delivery.js';
import type { DesktopForward } from './transport.js';
export declare const readServerLabel: () => string;
export { refusesClientKindByPolicy } from '../client-auth/client-policy.js';
export declare const closeMachinesRuntimes: () => void;
type GlobalEventHub = ReturnType<typeof createGlobalMessageStreamHub>;
type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
type UpgradeAuth = Parameters<typeof createUpgradeAuthorizer>[0] & Pick<TerminalAdmissionOptions, 'tunnelAuthController'>;
type ClientAuthentication = {
    client?: {
        clientKind: string | null;
        label?: string;
        deviceName?: string | null;
        agentsOff?: boolean;
    };
    hubServerId?: string | null;
} | null;
type Metadata = SessionMetadata | undefined;
export declare const hasMachinesForAgents: () => Promise<boolean>;
export declare const machineAwareHostLimit: (limit: number) => number;
export declare const mergeMachineSessions: <Payload>(payload: Payload, limit?: number, machineId?: string) => Promise<Payload | unknown[] | MergedSessionList>;
export declare const openMachineFetch: (remoteKey: string) => ((url: string | URL, { method, signal }?: {
    method?: string;
    signal?: AbortSignal | null;
}) => Promise<Response>) | null;
export declare const nameMachineProject: (remoteKey: string, directory: string) => Promise<string>;
export declare const nameMachine: (remoteKey: string) => Promise<string>;
export declare const gateMachinePush: <Stamp>(sessionId: string, remoteKey: string | null, stamp: Stamp, kind: TurnKind, replyId: string | null) => Promise<import("./push-rule.js").TurnPush | null>;
export declare const identifyHubCaller: (req: IncomingMessage) => Promise<HubCaller | null>;
export declare const identifyHubStanding: (req: IncomingMessage) => Promise<HubStanding>;
export declare const machineOutbox: () => import("../node-self/outbox.js").DispatchOutboxStore | null;
export declare const setWorkflowAgentResultHandler: (handler: WorkflowAgentResults | null) => void;
export declare const setSatelliteHooks: (hooks: SatelliteHooks) => void;
export interface SatelliteHooks {
    stateOf: (nodeId: string, identity: string) => string | null;
}
export declare const machineWork: MachineWork & {
    reserveSlot: () => Promise<SlotReservation>;
    trackStart: () => Promise<PendingStart>;
};
export interface MachineTurnEnd {
    nodeId: string;
    sessionId: string;
    messageId: string;
    turnId: string;
    kind: TurnKind;
    replyId: string | null;
    announcedAt: number | null;
}
export declare const subscribeMachineTurnEnds: (listener: (turnEnd: MachineTurnEnd) => void) => () => void;
export declare const stampOwnTurn: (payload: JsonValue) => JsonValue;
export interface MachinesHubAccess {
    dataDir: string;
    requestNode: NodesHost['request'];
    isKnownNode: NodesHost['isKnown'];
    knownNodes: NodesHost['known'];
    liveOfNode: NodesHost['liveOf'];
    demandNodeStatus: NodesHost['demandStatus'];
    rereadNodeProjects: NodesHost['rereadProjects'];
    prepareMachineFileSeal: PrepareMachineFileSeal;
    getRelayIdentity: () => Promise<RelayIdentity>;
    openMachineFilePayload: (sealed: string, purpose: string) => ReturnType<typeof openMachineFilePayload>;
    readSessionStates: () => Readonly<Record<string, {
        status: string;
    }>>;
    getServerId: () => Promise<string | null>;
    readServerLabel: () => string;
    readProjectPaths: () => Promise<{
        path: string;
    }[]>;
    addNode: (request: ExternalEnrollRequest) => ReturnType<NodesHost['add']>;
}
export interface MachinesExtension {
    registerRoutes: (app: Application, express: ExpressFactory) => void;
    guard: RequestHandler;
    close?: () => void;
    beforeRelayDial?: (route: RelayRoute) => Promise<void>;
    renewAccountNode?: ((id: string, serverId: string) => ReturnType<NodesHost['retry']>) | undefined;
    hiddenSources?: readonly string[];
}
export declare function createMachinesRuntime<Settings>({ dataDir, pendingWorkflowNodes, watchReports, onSessionReport, version, readSettings, readSessionStates, openCodeClient, getServerId, getRelayIdentity, authenticateClientToken, agentsOff, readSessionMetadata, updateSessionMetadata, globalEventHub, broadcastUiEvent, publishedStatus, seedPendingRequests, isSpaceSessionId, buildOpenCodeUrl, getOpenCodeAuthHeaders, isSessionArchived, writeSlotSetting, updateSettings, desktopForward, subscribeSettingsChanges, saveMachineIcon, chatsRoots, extend }: {
    saveMachineIcon: SaveMachineIcon;
    watchReports?: Parameters<typeof createResultDelivery>[0]['watchReports'];
    onSessionReport?: Parameters<typeof createResultDelivery>[0]['onSessionReport'];
    pendingWorkflowNodes?: () => Promise<Set<string>>;
    updateSettings?: UpdateSettingsFromDisk;
    desktopForward?: DesktopForward | null;
    subscribeSettingsChanges?: (listener: (change: {
        changedKeys: readonly string[];
    }) => void) => () => void;
    isSpaceSessionId?: (sessionId: string) => boolean;
    chatsRoots?: () => readonly string[];
    extend?: (hub: MachinesHubAccess) => MachinesExtension;
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    isSessionArchived?: (sessionId: string) => boolean | Promise<boolean>;
    writeSlotSetting?: (total: number) => Promise<void>;
    authenticateClientToken: (token: string, req: HubCandidate) => Promise<ClientAuthentication>;
    agentsOff?: {
        hubs: () => Promise<string[]>;
        subscribe: (listener: () => void) => () => void;
    };
    dataDir: string;
    version: string;
    readSettings: (options?: SettingsReadOptions) => Promise<Settings>;
    readSessionStates: () => Readonly<Record<string, {
        status: string;
    }>>;
    openCodeClient: () => SessionClient;
    getServerId: () => Promise<string | null>;
    getRelayIdentity: () => Promise<RelayIdentity>;
    readSessionMetadata: (sessionId: string) => Promise<Metadata>;
    updateSessionMetadata: (sessionId: string, decide: (current: Metadata) => ViaPatch | null) => Promise<{
        changed: boolean;
    }>;
    globalEventHub: GlobalEventHub;
    broadcastUiEvent: (event: NodeUiEvent, options: {
        remote: boolean;
    }) => void;
    publishedStatus?: (nodeId: string, sessionId: string, status: string, readStartedAt: number) => boolean;
    seedPendingRequests?: (nodeId: string, pending: UpstreamPending, readStartedAt: number) => boolean | void;
}): {
    registerRoutes: (app: Application, express: ExpressFactory, tunnelScope: {
        classifyRequestScope: (req: Request) => string;
    }, workflow: Pick<NodeWorkflowAgentsOptions, 'sessions' | 'schemaEnabled' | 'holdAnswer' | 'poolMailbox' | 'syncTeam'>) => void;
    teamDelegations: () => {
        sessionId: string;
        nodeId: string;
        parentSessionId: string;
        recipient: {
            kind: "session";
            sessionId: string;
        } | {
            kind: "workflow-agent";
            runId: string;
            agentKey: string;
        };
        title?: string | undefined;
        createdAt: string;
        closedAt: string | null;
        owned?: false | undefined;
        returnResult?: false | undefined;
    }[];
    loadTeam: () => Promise<void>;
    observePending: (listener: (node: string) => void) => void;
    teamParent: (nodeId: string, sessionId: string) => string | null;
    routeRemotes: (spaces: RequestHandler) => RequestHandler;
    routeUpgrades: ({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }: UpgradeAuth, listener: UpgradeListener) => (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
    skipsBodyParsing: (req: Request) => boolean;
    start: () => Promise<void>;
    close: () => void;
};
