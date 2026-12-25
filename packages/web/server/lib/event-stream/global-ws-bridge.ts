import { sendMessageStreamWsFrame, sendMessageStreamWsHeartbeat, sendSerializedMessageStreamWsFrame, serializeMessageStreamWsEvent } from './protocol.js';
import type { BridgeOptions, GlobalReadyFrame, InitialStreamError, StreamSocket, WsHeartbeat } from './contracts.js';
import type { GlobalMessageStreamHub, GlobalStreamEvent, ReplayEntry } from './global-hub.js';
import { startAlignedInterval } from './aligned-interval.js';
import { createDeltaHold } from './delta-hold.js';
import { isJsonObject } from './guards.js';
import { z } from 'zod';
import type { UpstreamResponse } from './upstream-reader.js';

interface GlobalBridgeOptions extends BridgeOptions {
  globalHub: GlobalMessageStreamHub;
  ownsGlobalHub: boolean;
}

const reasoningMessageSchema = z.object({ type: z.literal('reasoning'), live: z.boolean() });

const readReasoningMessage = (data: Buffer | ArrayBuffer | Buffer[]) => {
  try {
    const parsed = reasoningMessageSchema.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

function shouldTriggerUpstreamHealthCheck(upstream: UpstreamResponse | null) {
  if (!upstream) {
    return true;
  }

  if (!upstream.body) {
    return upstream.ok || upstream.status >= 500;
  }

  return upstream.status >= 500;
}

export function createGlobalMessageStreamWsBridge({
  globalHub,
  ownsGlobalHub,
  wsClients,
  processForwardedEventPayload,
  triggerHealthCheck,
  heartbeatIntervalMs,
}: GlobalBridgeOptions) {
  const clients = new Set<StreamSocket>();
  const clientLastEventIds = new Map<StreamSocket, string>();
  const scopedGapClients = new WeakSet<StreamSocket>();
  const readyClients = new Set<StreamSocket>();
  const deltaHolds = new Map<StreamSocket, ReturnType<typeof createDeltaHold>>();

  const removeClient = (socket: StreamSocket) => {
    clients.delete(socket);
    clientLastEventIds.delete(socket);
    readyClients.delete(socket);
    wsClients.delete(socket);
    const hold = deltaHolds.get(socket);
    deltaHolds.delete(socket);
    hold?.flush();
  };

  const sharedFrames = new WeakMap<object, () => string>();

  const sendEvent = (socket: StreamSocket, event: GlobalStreamEvent) => {
    const hold = deltaHolds.get(socket);
    if (hold) {
      if (isJsonObject(event.payload)) sharedFrames.set(event.payload, event.serialize);
      hold.push(event, event.visibility);
      return;
    }
    if (!sendSerializedMessageStreamWsFrame(socket, event.serialize())) removeClient(socket);
  };

  const holdDeltas = (socket: StreamSocket, reasoningLive: boolean) => {
    const hold = createDeltaHold({
      reasoningLive,
      emit: ({ payload, directory, eventId }) => {
        if (!deltaHolds.has(socket)) return;
        const shared = isJsonObject(payload) ? sharedFrames.get(payload) : undefined;
        const frame = shared?.() ?? serializeMessageStreamWsEvent(payload, { directory: directory ?? null, eventId });
        if (!sendSerializedMessageStreamWsFrame(socket, frame)) removeClient(socket);
      },
    });
    deltaHolds.set(socket, hold);
    socket.on('message', (data) => {
      const message = readReasoningMessage(data);
      if (message) hold.setReasoningLive(message.live);
    });
  };

  const replayEvents = (socket: StreamSocket, entries: ReplayEntry[]) => {
    for (const entry of entries) {
      const sent = sendSerializedMessageStreamWsFrame(socket, entry.serializedFrame);
      if (!sent) {
        removeClient(socket);
        return;
      }
    }
  };

  const markReady = (socket: StreamSocket, requestedLastEventId: string) => {
    if (socket.readyState !== 1) {
      return;
    }

    globalHub.flushPending();
    const replay = globalHub.replayAfter(requestedLastEventId, scopedGapClients.has(socket));
    const ready: GlobalReadyFrame = { type: 'ready', scope: 'global' };
    if (replay === null) ready.replayReset = true;
    else if (requestedLastEventId) ready.replayed = true;
    if (!ready.replayed) ready.cursor = globalHub.cursor();
    const sent = sendMessageStreamWsFrame(socket, ready);
    if (!sent) {
      removeClient(socket);
      return;
    }

    readyClients.add(socket);
    wsClients.add(socket);
    if (replay !== null) replayEvents(socket, replay);
  };

  const stopHubIfUnused = () => {
    if (ownsGlobalHub && clients.size === 0) {
      globalHub.stop();
    }
  };

  const closeClientsWithInitialError = ({ message, closeReason = message, triggerHealthCheckFor = null }: InitialStreamError) => {
    for (const socket of Array.from(clients)) {
      sendMessageStreamWsFrame(socket, { type: 'error', message });
      try {
        socket.close(1011, closeReason);
      } catch {
        void 0;
      }
      removeClient(socket);
    }

    if (triggerHealthCheckFor === true || (triggerHealthCheckFor && shouldTriggerUpstreamHealthCheck(triggerHealthCheckFor))) {
      triggerHealthCheck?.();
    }

    if (ownsGlobalHub) {
      globalHub.stop();
    }
  };

  const unsubscribeEvent = globalHub.subscribeEvent((event) => {
    const { payload } = event;
    for (const socket of Array.from(clients)) {
      if (!readyClients.has(socket)) {
        continue;
      }
      sendEvent(socket, event);
    }

    processForwardedEventPayload(payload, (syntheticPayload) => {
      if (readyClients.size === 0) return;
      const serializedFrame = serializeMessageStreamWsEvent(syntheticPayload, { directory: 'global' });
      for (const socket of Array.from(clients)) {
        if (!readyClients.has(socket)) {
          continue;
        }
        const sent = sendSerializedMessageStreamWsFrame(socket, serializedFrame);
        if (!sent) {
          removeClient(socket);
        }
      }
    }, { spaceId: event.spaceId, nodeId: event.nodeId, translated: event.translated });
  }, { remotes: true });

  const unsubscribeStatus = globalHub.subscribeStatus((status) => {
    if (status.type === 'connect') {
      for (const socket of Array.from(clients)) {
        if (!readyClients.has(socket)) {
          markReady(socket, clientLastEventIds.get(socket) ?? '');
          continue;
        }

        deltaHolds.get(socket)?.flush();
        const sent = sendMessageStreamWsFrame(socket, {
          type: 'ready',
          scope: 'global',
          cursor: globalHub.cursor(),
        });
        if (!sent) {
          removeClient(socket);
        }
      }
      return;
    }

    if (status.type === 'initial-error') {
      const error = status.error;
      if (error?.type === 'upstream_unavailable') {
        closeClientsWithInitialError({
          message: `OpenCode event stream unavailable (${error.status})`,
          closeReason: 'OpenCode event stream unavailable',
          triggerHealthCheckFor: error.response,
        });
        return;
      }

      closeClientsWithInitialError({
        message: status.buildUrlFailed ? 'OpenCode service unavailable' : 'Failed to connect to OpenCode event stream',
        closeReason: status.buildUrlFailed ? 'OpenCode service unavailable' : 'Failed to connect to OpenCode event stream',
        triggerHealthCheckFor: !status.buildUrlFailed,
      });
      return;
    }

    if (status.type === 'error' && status.error?.type === 'stream_error') {
      console.warn('Message stream WS proxy error:', status.error.error);
    }
  });

  const sendUpstreamUnavailable = (socket: StreamSocket) => sendMessageStreamWsFrame(socket, { type: 'upstream-unavailable' });

  const accept = (socket: StreamSocket, {
    requestedLastEventId = '',
    scopedGaps = false,
    heartbeat = { intervalMs: heartbeatIntervalMs, upstreamAware: false },
    heldDeltas = null,
  }: { requestedLastEventId?: string; heartbeat?: WsHeartbeat; scopedGaps?: boolean; heldDeltas?: { reasoningLive: boolean } | null } = {}) => {
    if (scopedGaps) scopedGapClients.add(socket);
    if (heldDeltas) holdDeltas(socket, heldDeltas.reasoningLive);
    const stopHeartbeat = startAlignedInterval(() => {
      if (globalHub.isConnected()) {
        sendMessageStreamWsHeartbeat(socket);
      } else if (heartbeat.upstreamAware) {
        sendUpstreamUnavailable(socket);
      }
    }, heartbeat.intervalMs);

    socket.on('close', () => {
      stopHeartbeat();
      removeClient(socket);
      stopHubIfUnused();
    });

    socket.on('error', () => {
      void 0;
    });

    clients.add(socket);
    clientLastEventIds.set(socket, requestedLastEventId);
    globalHub.start();
    if (globalHub.isConnected()) {
      markReady(socket, requestedLastEventId);
    } else if (heartbeat.upstreamAware && globalHub.hasConnected()) {
      sendUpstreamUnavailable(socket);
    }
  };

  const close = () => {
    unsubscribeEvent();
    unsubscribeStatus();
    if (ownsGlobalHub) {
      globalHub.stop();
    }
    for (const socket of Array.from(clients)) {
      removeClient(socket);
    }
  };

  return {
    accept,
    close,
  };
}
