import { z } from 'zod';
import { binding } from '../../native.js';
import { startAlignedInterval } from './aligned-interval.js';
import { createDeltaHold } from './delta-hold.js';
import { sendMessageStreamWsFrame as frame, sendMessageStreamWsHeartbeat as heartbeat,
  sendSerializedMessageStreamWsFrame as write, serializeMessageStreamWsEvent as serialize } from './protocol.js';
import type { StreamSocket, GlobalReadyFrame } from './contracts.js';
import type { createGlobalMessageStreamWsBridge as Create } from '../../../contracts/lib/event-stream/global-ws-bridge.js';
import type { ReplayEntry, GlobalStreamEvent, GlobalMessageStreamHub } from '../../../contracts/lib/event-stream/global-hub.js';
import type { UpstreamError } from '../../../contracts/lib/event-stream/upstream-reader.js';

type Client = { cursor: string; scoped: boolean; ready: boolean; stop: () => void; hold?: ReturnType<typeof createDeltaHold> };
const failure = binding<(error: UpstreamError, urlFailed: boolean) => { message: string; reason: string; health: boolean }>('core.socketError');
const prepare = binding<(hub: GlobalMessageStreamHub, id: string, scoped: boolean) => { frame: GlobalReadyFrame; entries: ReplayEntry[] }>('core.socketReady');
const forward = binding<(event: GlobalStreamEvent, hold: Client['hold'], shared: WeakMap<object, () => string>) => string | undefined>('core.socketForward');
const control = z.object({ type: z.literal('reasoning'), live: z.boolean() });

export const createGlobalMessageStreamWsBridge: typeof Create = ({
  globalHub: hub, ownsGlobalHub, wsClients, processForwardedEventPayload, triggerHealthCheck, heartbeatIntervalMs,
}) => {
  const clients = new Map<StreamSocket, Client>();
  const shared = new WeakMap<object, () => string>();
  function remove(socket: StreamSocket) {
    const client = clients.get(socket);
    clients.delete(socket);
    wsClients.delete(socket);
    client?.stop();
    client?.hold?.flush();
  }
  function send(socket: StreamSocket, text: string) {
    if (write(socket, text)) return true;
    remove(socket);
    return false;
  }
  function ready(socket: StreamSocket, client: Client) {
    if (socket.readyState !== 1) return;
    const replay = prepare(hub, client.cursor, client.scoped);
    if (!frame(socket, replay.frame)) return remove(socket);
    client.ready = true;
    wsClients.add(socket);
    for (const entry of replay.entries) if (!send(socket, entry.serializedFrame)) break;
  }
  const offEvent = hub.subscribeEvent(event => {
    for (const [socket, client] of [...clients]) {
      if (!client.ready || !clients.has(socket)) continue;
      const text = forward(event, client.hold, shared);
      if (text !== undefined) send(socket, text);
    }
    processForwardedEventPayload(event.payload, value => {
      let text: string | undefined;
      for (const [socket, client] of [...clients]) {
        if (client.ready && clients.has(socket)) send(socket, text ??= serialize(value, { directory: 'global' }));
      }
    }, { spaceId: event.spaceId, nodeId: event.nodeId, translated: event.translated });
  }, { remotes: true });
  const offStatus = hub.subscribeStatus(status => {
    if (status.type === 'connect') {
      for (const [socket, client] of [...clients]) {
        if (!client.ready) ready(socket, client);
        else {
          client.hold?.flush();
          if (!frame(socket, { type: 'ready', scope: 'global', cursor: hub.cursor() })) remove(socket);
        }
      }
    } else if (status.type === 'initial-error') {
      const { message, reason, health } = failure(status.error, status.buildUrlFailed);
      for (const socket of [...clients.keys()]) {
        frame(socket, { type: 'error', message });
        try { socket.close(1011, reason); } catch { remove(socket); continue; }
        remove(socket);
      }
      if (health) triggerHealthCheck?.();
      if (ownsGlobalHub) hub.stop();
    } else if (status.type === 'error' && status.error.type === 'stream_error') {
      console.warn('Message stream WS proxy error:', status.error.error);
    }
  });
  return {
    accept(socket, { requestedLastEventId = '', heartbeat: beat, scopedGaps = false, heldDeltas } = {}) {
      const stop = startAlignedInterval(() => {
        if (hub.isConnected()) heartbeat(socket);
        else if (beat?.upstreamAware) frame(socket, { type: 'upstream-unavailable' });
      }, beat?.intervalMs ?? heartbeatIntervalMs);
      const client: Client = { cursor: requestedLastEventId, scoped: scopedGaps, ready: false, stop };
      if (heldDeltas) {
        const hold = createDeltaHold({
          reasoningLive: heldDeltas.reasoningLive,
          emit({ payload, directory, eventId }) {
            if (!clients.has(socket)) return;
            const cached = payload && typeof payload === 'object' ? shared.get(payload) : undefined;
            send(socket, cached?.() ?? serialize(payload, { directory: directory ?? null, eventId }));
          },
        });
        client.hold = hold;
        socket.on('message', data => {
          let value: unknown;
          try { value = JSON.parse(String(data)); } catch { return; }
          const parsed = control.safeParse(value);
          if (parsed.success) hold.setReasoningLive(parsed.data.live);
        });
      }
      socket.on('close', () => {
        remove(socket);
        if (ownsGlobalHub && !clients.size) hub.stop();
      });
      socket.on('error', () => undefined);
      clients.set(socket, client);
      hub.start();
      if (hub.isConnected()) ready(socket, client);
      else if (beat?.upstreamAware && hub.hasConnected()) frame(socket, { type: 'upstream-unavailable' });
    },
    close() {
      offEvent();
      offStatus();
      if (ownsGlobalHub) hub.stop();
      for (const socket of [...clients.keys()]) remove(socket);
    },
  };
};
