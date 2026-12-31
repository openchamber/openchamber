import type { BridgeOptions, JsonValue, StreamSocket, UpstreamConnection } from './contracts.js';
interface DirectoryBridgeOptions extends BridgeOptions, UpstreamConnection {
    socket: StreamSocket;
    requestedLastEventId: string;
    requestedDirectory: string;
    isHiddenPayload?: (payload: JsonValue) => boolean;
}
export declare function acceptDirectoryMessageStreamWsConnection({ socket, requestedLastEventId, requestedDirectory, buildOpenCodeUrl, getOpenCodeAuthHeaders, processForwardedEventPayload, wsClients, triggerHealthCheck, heartbeatIntervalMs, upstreamStallTimeoutMs, upstreamReconnectDelayMs, fetchImpl, isHiddenPayload, }: DirectoryBridgeOptions): void;
export {};
