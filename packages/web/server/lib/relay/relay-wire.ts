import net from 'node:net';
import type { Socket } from 'node:net';
import tls from 'node:tls';

import { openRelaySocket } from './relay-socket.js';
import type { TunnelWireSocket } from './tunnel-client.js';

const dropTransport = (socket: Socket | null) => {
  if (!socket || socket.destroyed) return;
  if (socket instanceof net.Socket && !(socket instanceof tls.TLSSocket)) {
    try {
      socket.resetAndDestroy();
      return;
    } catch {
      socket.destroy();
      return;
    }
  }
  socket.destroy();
};

export const openRelayWire = (url: string): TunnelWireSocket => {
  const ws = openRelaySocket(url);
  let transport: Socket | null = null;
  ws.once('upgrade', (response) => { transport = response.socket; });
  const wire: TunnelWireSocket = {
    get readyState() {
      return ws.readyState;
    },
    get bufferedAmount() {
      return ws.bufferedAmount;
    },
    send(data) {
      ws.send(data);
    },
    close(code, reason) {
      ws.close(code, reason);
    },
    terminate() {
      dropTransport(transport);
      ws.terminate();
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.on('open', () => wire.onopen?.());
  ws.on('message', (data: Buffer, isBinary) => {
    if (isBinary) wire.onmessage?.({ data: new Uint8Array(data) });
    else wire.onmessage?.({ data: data.toString('utf8') });
  });
  ws.on('close', (code, reason) => wire.onclose?.({ code, reason: reason.toString('utf8') }));
  ws.on('error', () => wire.onerror?.());
  return wire;
};
