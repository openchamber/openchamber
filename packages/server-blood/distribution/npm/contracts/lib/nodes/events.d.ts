import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { UpstreamPending } from '../upstreams/event-sources.js';
import type { NodeReach } from './host.js';
import type { TurnEnd } from './push-rule.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { NodeSessions } from './sessions.js';
import type { StreamAnswer, StreamRequest } from './transport.js';
export declare const NODE_EVENT_PATH = "/api/event?origin=own";
export declare const NODE_CONTROL_PATH = "/api/openchamber/events?origin=own";
export declare const NODE_STATUS_EVENT = "openchamber:node.status";
export declare const DISPATCH_OUTBOX_EVENT = "openchamber:dispatch.outbox";
export interface NodeEventsHost {
    known(): Promise<NodeRecord[]>;
    liveOf(nodeId: string): {
        reach: NodeReach;
        route: NodeRoute['kind'] | null;
    };
    isWanted(nodeId: string): boolean;
    request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
    setControlConnected(nodeId: string, connected: boolean): void;
    acceptStatus<Status>(nodeId: string, status: Status): boolean;
    rereadProjects(nodeId: string): void;
    keepRelayProjectsFresh(nodeId: string): void;
    onChange(listener: (nodeId: string, reread: boolean) => void): () => void;
    isBlocked(): boolean;
}
export interface NodeUiEvent {
    type: string;
    properties: {
        [key: string]: JsonValue;
    };
}
export declare function createNodeEventSources({ host, sessions, hub, broadcastUiEvent, project, publishedStatus, seedPending, onOutbox, onTurnEnd, logger, now, stallTimeoutMs, stateStallTimeoutMs, setTimer, clearTimer }: {
    host: NodeEventsHost;
    sessions: Pick<NodeSessions, 'index' | 'forget' | 'invalidate'>;
    hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'injectEvent' | 'subscribeEvent'>;
    broadcastUiEvent: (event: NodeUiEvent) => void;
    project?: (nodeId: string, payload: JsonValue) => JsonValue;
    publishedStatus?: ((nodeId: string, sessionId: string, status: string, readStartedAt: number) => boolean) | undefined;
    seedPending?: (nodeId: string, pending: UpstreamPending, readStartedAt: number) => boolean | void;
    onOutbox?: (nodeId: string) => void;
    onTurnEnd?: (nodeId: string, turnEnd: TurnEnd) => void | Promise<void>;
    logger?: {
        warn?: (message: string) => void;
    };
    now?: () => number;
    stallTimeoutMs?: TimeoutMs | undefined;
    stateStallTimeoutMs?: TimeoutMs | undefined;
    setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setInterval>;
    clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
}): {
    follow: () => Promise<void>;
    has: (nodeId: string) => boolean;
    reread: (nodeId: string) => void;
    close(): void;
};
export type NodeEventSources = ReturnType<typeof createNodeEventSources>;
