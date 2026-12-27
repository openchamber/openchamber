import { afterDelay } from '../timing/afterDelay';
import { splitSocketLines } from './line-socket';
import type { RelayTunnelWebSocket } from './tunnel-client';

const EVENT_SOCKET_PATH = '/api/global/event/ws';
const EVENT_STREAM_PATH = '/api/event';
const DELTA_HOLD_HEADER = 'x-openchamber-deltas';
const OPENING_RETRY_MS = 200;
const SOCKET_CONNECTING = 0;
const SOCKET_OPEN = 1;

let readers = 0;
let eventSocket: { socket: RelayTunnelWebSocket; reasoningLive: boolean } | null = null;
let cancelRetry: (() => void) | null = null;

const pathnameOf = (pathWithQuery: string): string => pathWithQuery.split('?', 1)[0];

const tellServer = (): void => {
  cancelRetry?.();
  cancelRetry = null;
  const live = readers > 0;
  if (!eventSocket || eventSocket.reasoningLive === live) return;
  const { socket } = eventSocket;
  if (socket.readyState === SOCKET_CONNECTING) {
    cancelRetry = afterDelay(OPENING_RETRY_MS, tellServer);
    return;
  }
  if (socket.readyState !== SOCKET_OPEN) return;
  eventSocket.reasoningLive = live;
  socket.send(JSON.stringify({ type: 'reasoning', live }));
};

export const readLiveReasoning = (): (() => void) => {
  readers += 1;
  tellServer();
  let reading = true;
  return () => {
    if (!reading) return;
    reading = false;
    readers -= 1;
    tellServer();
  };
};

export const openRelaySocket = (
  pathWithQuery: string,
  open: (pathWithQuery: string) => RelayTunnelWebSocket,
): RelayTunnelWebSocket => {
  if (pathnameOf(pathWithQuery) !== EVENT_SOCKET_PATH) return open(pathWithQuery);
  const reasoningLive = readers > 0;
  const socket = open(`${pathWithQuery}${pathWithQuery.includes('?') ? '&' : '?'}lines=1&deltas=visible&reasoning=${reasoningLive ? 'live' : 'held'}`);
  eventSocket = { socket, reasoningLive };
  return splitSocketLines(socket);
};

export const askForHeldDeltas = (pathWithQuery: string, headers: Headers): void => {
  if (pathnameOf(pathWithQuery) === EVENT_STREAM_PATH) headers.set(DELTA_HOLD_HEADER, 'visible');
};
