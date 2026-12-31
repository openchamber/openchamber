import type { BridgeOptions, StreamSocket, WsHeartbeat } from './contracts.js';
import type { GlobalMessageStreamHub } from './global-hub.js';
interface GlobalBridgeOptions extends BridgeOptions {
    globalHub: GlobalMessageStreamHub;
    ownsGlobalHub: boolean;
}
export declare function createGlobalMessageStreamWsBridge({ globalHub, ownsGlobalHub, wsClients, processForwardedEventPayload, triggerHealthCheck, heartbeatIntervalMs, }: GlobalBridgeOptions): {
    accept: (socket: StreamSocket, { requestedLastEventId, scopedGaps, heartbeat, heldDeltas, }?: {
        requestedLastEventId?: string;
        heartbeat?: WsHeartbeat;
        scopedGaps?: boolean;
        heldDeltas?: {
            reasoningLive: boolean;
        } | null;
    }) => void;
    close: () => void;
};
export {};
