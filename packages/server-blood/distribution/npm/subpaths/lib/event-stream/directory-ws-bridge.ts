import { binding } from '../../native.js';
import { sendMessageStreamWsEvent as send, sendMessageStreamWsFrame as frame, sendMessageStreamWsHeartbeat as heartbeat } from './protocol.js';
import { createUpstreamSseReader } from './upstream-reader.js';
import type { EventRouting, SseEnvelope } from './contracts.js';
import type { acceptDirectoryMessageStreamWsConnection as Accept } from '../../../contracts/lib/event-stream/directory-ws-bridge.js';

const route = binding<(directory: string, envelope: SseEnvelope) => EventRouting>('core.socketRoute');
const failure = binding<(error: import('../../../contracts/lib/event-stream/upstream-reader.js').UpstreamError,
  urlFailed: boolean) => { message: string; reason: string; health: boolean }>('core.socketError');

export const acceptDirectoryMessageStreamWsConnection: typeof Accept = options => {
  const { socket, requestedDirectory, wsClients } = options;
  const controller = new AbortController();
  let ready = false;
  let connected = false;
  let urlFailed = false;
  const timer = setInterval(() => { if (connected) heartbeat(socket); }, options.heartbeatIntervalMs);
  function release() {
    clearInterval(timer);
    controller.abort();
    wsClients.delete(socket);
  }
  socket.on('close', release);
  socket.on('error', () => undefined);
  const reader = createUpstreamSseReader({
    signal: controller.signal, initialLastEventId: options.requestedLastEventId,
    stallTimeoutMs: options.upstreamStallTimeoutMs, reconnectDelayMs: options.upstreamReconnectDelayMs,
    fetchImpl: options.fetchImpl, getHeaders: options.getOpenCodeAuthHeaders,
    buildUrl() {
      urlFailed = false;
      try {
        const url = new URL(options.buildOpenCodeUrl('/api/event', ''));
        if (requestedDirectory) url.searchParams.set('directory', requestedDirectory);
        return url;
      } catch {
        urlFailed = true;
        throw new Error('OpenCode service unavailable');
      }
    },
    onConnect() {
      if (!ready) frame(socket, { type: 'ready', scope: 'directory' });
      ready = connected = true;
    },
    onDisconnect() { connected = false; },
    onEvent({ payload, envelope }) {
      if (options.isHiddenPayload?.(payload)) return;
      send(socket, payload, route(requestedDirectory, envelope));
      options.processForwardedEventPayload(payload, value => send(socket, value, { directory: 'global' }));
    },
    onError(error) {
      if (controller.signal.aborted) return;
      if (ready) {
        if (error.type === 'stream_error') console.warn('Message stream WS proxy error:', error.error);
        return;
      }
      const { message, reason, health } = failure(error, urlFailed);
      frame(socket, { type: 'error', message });
      socket.close(1011, reason);
      if (health) options.triggerHealthCheck?.();
      release();
    },
  });
  void reader.start().catch(error => {
    if (controller.signal.aborted) return;
    console.warn('Message stream WS proxy error:', error);
    const message = 'Message stream proxy error';
    frame(socket, { type: 'error', message });
    socket.close(1011, message);
  }).finally(() => {
    release();
    try { if (socket.readyState === 0 || socket.readyState === 1) socket.close(); } catch { return; }
  });
};
