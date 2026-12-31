import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { binding } from '../../native.js';
import { isOwnOriginClient } from '../upstreams/own-origin.js';
import { isSameMachineRequest } from '../security/client-address.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import { parseRequestPathname } from '../terminal/terminal-ws-protocol.js';
import { createGlobalMessageStreamHub } from './global-hub.js';
import { createGlobalMessageStreamWsBridge } from './global-ws-bridge.js';
import { acceptDirectoryMessageStreamWsConnection } from './directory-ws-bridge.js';
import { createLineSocket } from './line-socket.js';
import {
  MESSAGE_STREAM_DIRECTORY_WS_PATH as directoryPath, MESSAGE_STREAM_GLOBAL_WS_PATH as globalPath,
  MESSAGE_STREAM_WS_HEARTBEAT_INTERVAL_MS, resolveMessageStreamWsHeartbeat as heartbeat,
  sendSerializedMessageStreamWsFrame as send, serializeMessageStreamWsEvent as serialize,
} from './protocol.js';
import type { EventRouting, WsHeartbeat } from './contracts.js';
import type * as API from '../../../contracts/lib/event-stream/runtime.js';
import type { WebSocketServer as StreamServer } from '../shared/websocket-contracts.js';

declare module '../shared/websocket-contracts.js' {
  interface WebSocketServerConstructor {
    new(options: { noServer: true; perMessageDeflate: { threshold: number } }): StreamServer;
  }
}

const broadcast = binding<<Client>(options: API.GlobalUiEventBroadcasterOptions<Client>, payload: unknown, route: EventRouting, local: typeof isOwnOriginClient,
  stringify: typeof serialize, write: typeof send) => void>('core.broadcast');
const parse = binding<(params: URLSearchParams, resolve: typeof heartbeat, interval: number) => {
  requestedDirectory: string; requestedLastEventId: string; scopedGaps: boolean; lines: boolean;
  heldDeltas: { reasoningLive: boolean } | null; heartbeat: WsHeartbeat;
}>('core.streamOptions');
export const createGlobalUiEventBroadcaster: typeof API.createGlobalUiEventBroadcaster = options =>
  (payload, route = {}) => broadcast(options, payload, route, isOwnOriginClient, serialize, send);

export const createMessageStreamWsRuntime: typeof API.createMessageStreamWsRuntime = options => {
  const { server, uiAuthController: auth, rejectWebSocketUpgrade: reject, isRequestOriginAllowed: allowed,
    heartbeatIntervalMs = MESSAGE_STREAM_WS_HEARTBEAT_INTERVAL_MS, globalEventHub } = options;
  const wsServer = new WebSocketServer({ noServer: true });
  const compressed = new WebSocketServer({ noServer: true, perMessageDeflate: { threshold: 128 } });
  const directories = new Set<WebSocket>();
  const hub = globalEventHub ?? createGlobalMessageStreamHub({
    buildOpenCodeUrl: options.buildOpenCodeUrl, getOpenCodeAuthHeaders: options.getOpenCodeAuthHeaders,
    upstreamStallTimeoutMs: options.upstreamStallTimeoutMs, upstreamReconnectDelayMs: options.upstreamReconnectDelayMs,
    fetchImpl: options.fetchImpl ?? fetch,
  });
  const bridge = createGlobalMessageStreamWsBridge({
    ...options, globalHub: hub, ownsGlobalHub: !globalEventHub, heartbeatIntervalMs,
  });
  wsServer.on('connection', (socket: WebSocket, req: IncomingMessage) => {
    const url = typeof req?.url === 'string' ? req.url : globalPath;
    const params = parse(new URL(url, 'http://127.0.0.1').searchParams, heartbeat, heartbeatIntervalMs);
    if (parseRequestPathname(url) === globalPath) {
      bridge.accept(params.lines ? createLineSocket(socket) : socket, params);
      return;
    }
    directories.add(socket);
    socket.on('close', () => directories.delete(socket));
    acceptDirectoryMessageStreamWsConnection({
      ...options, socket, requestedDirectory: params.requestedDirectory, requestedLastEventId: params.requestedLastEventId,
      heartbeatIntervalMs: params.heartbeat.intervalMs, isHiddenPayload: hub.isHiddenPayload,
    });
  });
  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const path = parseRequestPathname(req.url);
    if (path !== globalPath && path !== directoryPath) return;
    try {
      const forbid = () => reject(socket, 403, 'Invalid origin');
      if (isOpaqueOriginRequest(req)) return forbid();
      if (needsSocketAuth(auth?.enabled, req)) {
        if (!await auth?.ensureSessionToken?.(req, null)) return reject(socket, 401, 'UI authentication required');
        if (!await allowed(req)) return forbid();
      } else if (!await isPasswordlessSocketOriginAllowed(req, allowed)) return forbid();
      const target = isSameMachineRequest(req) ? wsServer : compressed;
      target.handleUpgrade(req, socket, head, (client: WebSocket) => {
        client.once('close', trackRequestClientConnection(req, () => client.terminate()));
        wsServer.emit('connection', client, req);
      });
    } catch { reject(socket, 500, 'Upgrade failed'); }
  }
  server.on('upgrade', upgrade);
  return {
    wsServer,
    rebindUpstream() {
      hub.stop();
      hub.start();
      for (const socket of [...directories]) {
        try { socket.close(1012, 'OpenCode upstream restarted'); } catch { continue; }
      }
    },
    async close() {
      server.off('upgrade', upgrade);
      bridge.close();
      try {
        for (const target of [wsServer, compressed]) {
          for (const socket of target.clients ?? []) {
            try { socket.terminate(); } catch { continue; }
          }
          await new Promise<void>(resolve => target.close(() => resolve()));
        }
      } finally { options.wsClients.clear(); }
    },
  };
};
