import { z } from 'zod';

import { getDesktopBridge } from '@/lib/desktop';
import type { DirectSocketOpenResult } from '@/lib/direct-desktop-bridge';
import type { RelayTunnelSocketMessageEvent, RelayTunnelWebSocket } from '@/lib/relay/tunnel-client';
import { runtimeBaseUrl, urlBelongsToRuntime } from './direct-session';

const DIRECT_SOCKET_EVENT = 'openchamber:direct-socket';
const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

const openResultSchema = z.object({
  active: z.boolean().optional(),
  socketId: z.string().optional(),
  error: z.string().optional(),
});

const arrayBufferSchema = z.custom<ArrayBuffer>((value) => Object.prototype.toString.call(value) === '[object ArrayBuffer]');

const socketEventSchema = z.object({
  socketId: z.string(),
  type: z.enum(['open', 'message', 'error', 'close']),
  data: z.union([z.string(), arrayBufferSchema, z.custom<ArrayBufferView>(ArrayBuffer.isView)]).optional().catch(undefined),
  code: z.number().optional().catch(undefined),
  reason: z.string().optional().catch(undefined),
});

const protocolsOf = (value?: string | string[]): string[] => {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
};

const messageData = (value: string | ArrayBuffer | ArrayBufferView): string | ArrayBuffer => {
  if (!ArrayBuffer.isView(value)) return value;
  const source = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  const copy = new ArrayBuffer(source.byteLength);
  new Uint8Array(copy).set(source);
  return copy;
};

const sendableData = (data: string | ArrayBuffer | ArrayBufferView): string | ArrayBuffer | Uint8Array => {
  if (!ArrayBuffer.isView(data)) return data;
  const source = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy;
};

const failedSocket = (): RelayTunnelWebSocket => {
  let readyState = CONNECTING;
  const socket: RelayTunnelWebSocket = {
    get readyState() {
      return readyState;
    },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send() {
      if (readyState === CONNECTING) throw new DOMException('Still in CONNECTING state.', 'InvalidStateError');
    },
    close() {
      readyState = CLOSED;
    },
  };
  queueMicrotask(() => {
    readyState = CLOSED;
    socket.onerror?.();
    socket.onclose?.({ code: 1006, reason: '' });
  });
  return socket;
};

type DirectSocketEvent = RelayTunnelSocketMessageEvent | { data: Blob };
type BridgedSocket = Omit<RelayTunnelWebSocket, 'onmessage'> & {
  onmessage: ((event: DirectSocketEvent) => void) | null;
};

const createBridgedSocket = (socketId: string): RelayTunnelWebSocket => {
  const desktop = getDesktopBridge();
  let readyState = CONNECTING;
  let binaryType: 'blob' | 'arraybuffer' = 'arraybuffer';
  let unlisten: (() => void) | null = null;

  const socket: BridgedSocket = {
    get readyState() {
      return readyState;
    },
    get binaryType() {
      return binaryType;
    },
    set binaryType(value) {
      if (value === 'blob' || value === 'arraybuffer') binaryType = value;
    },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data) {
      if (readyState === CONNECTING) throw new DOMException('Still in CONNECTING state.', 'InvalidStateError');
      if (readyState !== OPEN) return;
      desktop?.directSocketSend?.(socketId, sendableData(data));
    },
    close(code?: number, reason?: string) {
      if (readyState >= CLOSING) return;
      readyState = CLOSING;
      desktop?.directSocketClose?.(socketId, code, reason);
    },
  };

  const handler = (event: { payload?: unknown }): void => {
    const parsed = socketEventSchema.safeParse(event?.payload);
    if (!parsed.success || parsed.data.socketId !== socketId) return;
    const { type, data, code, reason } = parsed.data;
    if (type === 'open') {
      if (readyState !== CONNECTING) return;
      readyState = OPEN;
      socket.onopen?.();
      return;
    }
    if (type === 'message') {
      if (readyState !== OPEN || data === undefined) return;
      const payload = messageData(data);
      if (binaryType === 'blob' && payload instanceof ArrayBuffer) {
        socket.onmessage?.({ data: new Blob([payload]) });
        return;
      }
      socket.onmessage?.({ data: payload });
      return;
    }
    if (type === 'error') {
      readyState = CLOSED;
      socket.onerror?.();
      return;
    }
    readyState = CLOSED;
    unlisten?.();
    unlisten = null;
    socket.onclose?.({ code: code ?? 1006, reason: reason ?? '' });
  };

  const listening = desktop?.listen?.(DIRECT_SOCKET_EVENT, handler);
  if (listening) {
    void listening.then((off) => {
      if (readyState === CLOSED) off();
      else unlisten = off;
    }).catch(() => {});
  }
  return socket;
};

export const openDirectSessionWebSocket = (url: string, protocols?: string[]): RelayTunnelWebSocket | null => {
  const desktop = getDesktopBridge();
  if (!desktop?.directSocketOpen) return null;
  const base = runtimeBaseUrl();
  if (!base || !urlBelongsToRuntime(url, base)) return null;
  let raw: DirectSocketOpenResult | null;
  try {
    raw = desktop.directSocketOpen(url, protocolsOf(protocols));
  } catch {
    return null;
  }
  const opened = openResultSchema.safeParse(raw).data;
  if (!opened || opened.active !== true) return null;
  if (!opened.socketId) return failedSocket();
  return createBridgedSocket(opened.socketId);
};
