import { getActiveRelayTunnel } from './runtime-tunnel';
import { openRelaySocket } from './held-deltas';
import { wsUrlToTunnelPath } from './tunnel-payloads';
import { wrapBrowserWebSocket, type RelayTunnelWebSocket } from './tunnel-client';
import { isCapacitorApp } from '@/lib/platform';
import { getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { expectedRuntimeServer, isRuntimeServerConfirmed, recheckRuntimeServer } from '@/lib/runtime-server-identity';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { nativeWebSocketHeaders, openNativeWebSocket } from './native-websocket';

export const openRuntimeWebSocket = (url: string, protocols?: string[]): RelayTunnelWebSocket => {
  const relay = getActiveRelayTunnel();
  if (relay) {
    return openRelaySocket(wsUrlToTunnelPath(url), (path) => relay.openWebSocket(path, protocols));
  }
  const headers = getRuntimeExtraHeadersSync();
  if (Object.keys(headers).length > 0 && isCapacitorApp()) {
    const scopedHeaders = nativeWebSocketHeaders(url, getRuntimeUrlResolver().api('/'), headers);
    if (scopedHeaders) {
      if (!isRuntimeServerConfirmed()) throw new Error('The saved machine is not confirmed.');
      return openNativeWebSocket(url, scopedHeaders, protocols);
    }
  }
  const socket = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
  if (expectedRuntimeServer()) socket.addEventListener('close', ({ wasClean }) => { if (!wasClean) recheckRuntimeServer(); });
  return wrapBrowserWebSocket(socket);
};
