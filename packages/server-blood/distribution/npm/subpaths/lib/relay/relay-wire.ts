import { Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
import { openRelaySocket } from './relay-socket.js';
import type { TunnelWireSocket } from '../../../contracts/lib/relay/tunnel-client.js';

export function openRelayWire(url: string): TunnelWireSocket {
  const ws = openRelaySocket(url);
  let transport: Socket | undefined;
  ws.once('upgrade', response => { transport = response.socket; });
  const wire: TunnelWireSocket = {
    get readyState() { return ws.readyState; },
    get bufferedAmount() { return ws.bufferedAmount; },
    send(data) { ws.send(data); },
    close(code, reason) { ws.close(code, reason); },
    terminate() {
      if (transport && !transport.destroyed) {
        if (transport instanceof Socket && !(transport instanceof TLSSocket)) {
          try { transport.resetAndDestroy(); } catch { transport.destroy(); }
        } else transport.destroy();
      }
      ws.terminate();
    },
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  ws.on('open', () => wire.onopen?.());
  ws.on('error', () => wire.onerror?.());
  ws.on('close', (code, reason) => wire.onclose?.({ code, reason: reason.toString('utf8') }));
  ws.on('message', (bytes: Buffer, binary) => wire.onmessage?.({ data: binary ? Uint8Array.from(bytes) : bytes.toString('utf8') }));
  return wire;
}
