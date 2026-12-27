import type { RelayTunnelWebSocket } from './tunnel-client';

export const splitSocketLines = (source: RelayTunnelWebSocket): RelayTunnelWebSocket => {
  const socket: RelayTunnelWebSocket = {
    get readyState() {
      return source.readyState;
    },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => source.send(data),
    close: (code, reason) => source.close(code, reason),
  };
  source.onopen = () => socket.onopen?.();
  source.onerror = () => socket.onerror?.();
  source.onclose = (event) => socket.onclose?.(event);
  source.onmessage = (event) => {
    if (event.data instanceof ArrayBuffer) {
      socket.onmessage?.(event);
      return;
    }
    for (const data of event.data.split('\n')) socket.onmessage?.({ data });
  };
  return socket;
};
