import { binding } from '../../native.js';
import type { EventRouting, SseEnvelope, StreamSocket, WsEventFrame, WsHeartbeat } from './contracts.js';

export const MESSAGE_STREAM_GLOBAL_WS_PATH = '/api/global/event/ws';
export const MESSAGE_STREAM_DIRECTORY_WS_PATH = '/api/event/ws';
export const MESSAGE_STREAM_WS_HEARTBEAT_QUERY_PARAM = 'heartbeat';
export const MESSAGE_STREAM_WS_HEARTBEAT_INTERVAL_MS = 15000;
export const MESSAGE_STREAM_WS_MAX_HEARTBEAT_INTERVAL_MS = 30000;
export const MESSAGE_STREAM_WS_MAX_BUFFERED_BYTES = 16 * 1024 * 1024;
export const MESSAGE_STREAM_WS_BACKPRESSURE_WARN_BYTES = 12 * 1024 * 1024;

export const resolveMessageStreamWsHeartbeat = binding<(requested: string | null, interval: number) => WsHeartbeat>('core.heartbeat');
export const parseSseEventEnvelope = binding<(block: string) => SseEnvelope | null>('core.parseSse');

type Socket = StreamSocket | null | undefined;
function disconnect(socket: StreamSocket) {
  try { socket.close(1013, 'Message stream client is too slow'); } catch { return false; }
  return false;
}

export function sendSerializedMessageStreamWsFrame(socket: Socket, text: string) {
  if (socket?.readyState !== 1) return false;
  if ((socket.bufferedAmount ?? 0) > MESSAGE_STREAM_WS_MAX_BUFFERED_BYTES) return disconnect(socket);
  try {
    socket.send(text);
    const bufferedBytes = socket.bufferedAmount ?? 0;
    if (bufferedBytes > MESSAGE_STREAM_WS_MAX_BUFFERED_BYTES) return disconnect(socket);
    const warn = bufferedBytes > MESSAGE_STREAM_WS_BACKPRESSURE_WARN_BYTES;
    if (warn !== Boolean(socket._ocBackpressureWarned)) {
      socket._ocBackpressureWarned = warn;
      if (warn) {
        try {
          socket.send(JSON.stringify({ type: 'backpressure', bufferedBytes, maxBytes: MESSAGE_STREAM_WS_MAX_BUFFERED_BYTES }));
        } catch { return true; }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function serializeMessageStreamWsEvent<T>(payload: T, options: EventRouting = {}) {
  const frame: WsEventFrame<T> = { type: 'event', payload };
  if (options.eventId && options.eventId.length > 0) frame.eventId = options.eventId;
  if (options.directory && options.directory.length > 0) frame.directory = options.directory;
  return JSON.stringify(frame);
}

export function sendMessageStreamWsFrame(socket: Socket, payload: unknown) {
  try { return sendSerializedMessageStreamWsFrame(socket, JSON.stringify(payload)); }
  catch { return false; }
}

export function sendMessageStreamWsEvent(socket: Socket, payload: unknown, options: EventRouting = {}) {
  try { return sendSerializedMessageStreamWsFrame(socket, serializeMessageStreamWsEvent(payload, options)); }
  catch { return false; }
}

export function sendMessageStreamWsHeartbeat(socket: StreamSocket) {
  return sendMessageStreamWsEvent(socket, { type: 'openchamber:heartbeat', timestamp: Date.now() }, { directory: 'global' });
}
