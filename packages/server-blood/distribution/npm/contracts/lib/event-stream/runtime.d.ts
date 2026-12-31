import type { Server } from 'node:http';
import type { RequestOriginChecker, createRequestSecurityRuntime } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { BridgeOptions, EventRouting, StreamSocket, UpstreamConnection } from './contracts.js';
import type { GlobalMessageStreamHub } from './global-hub.js';
export interface GlobalUiEventBroadcasterOptions<SseClient> {
    sseClients: Set<SseClient>;
    wsClients: Set<StreamSocket>;
    writeSseEvent: <Payload>(res: SseClient, payload: Payload, serializedPayload: string | undefined) => void;
}
export interface MessageStreamWsRuntimeOptions extends UpstreamConnection, Omit<BridgeOptions, 'heartbeatIntervalMs'> {
    server: Pick<Server, 'on' | 'off'>;
    uiAuthController?: Partial<Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'ensureSessionToken'>> | null;
    isRequestOriginAllowed: RequestOriginChecker;
    rejectWebSocketUpgrade: ReturnType<typeof createRequestSecurityRuntime>['rejectWebSocketUpgrade'];
    heartbeatIntervalMs?: number;
    globalEventHub?: GlobalMessageStreamHub | null;
}
export declare function createGlobalUiEventBroadcaster<SseClient>({ sseClients, wsClients, writeSseEvent, }: GlobalUiEventBroadcasterOptions<SseClient>): <Payload>(payload: Payload, options?: EventRouting) => void;
export declare function createMessageStreamWsRuntime({ server, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, buildOpenCodeUrl, getOpenCodeAuthHeaders, processForwardedEventPayload, wsClients, triggerHealthCheck, heartbeatIntervalMs, upstreamStallTimeoutMs, upstreamReconnectDelayMs, fetchImpl, globalEventHub, }: MessageStreamWsRuntimeOptions): {
    wsServer: any;
    rebindUpstream(): void;
    close(): Promise<void>;
};
