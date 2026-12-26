import { afterEach, describe, expect, test, vi } from 'bun:test';

import { openRelaySocket, readLiveReasoning } from './held-deltas';
import type { RelayTunnelWebSocket } from './tunnel-client';

const socketWith = (readyState: number) => {
  const sent: string[] = [];
  const socket: Omit<RelayTunnelWebSocket, 'readyState'> & { readyState: number } = {
    readyState, onopen: null, onmessage: null, onerror: null, onclose: null,
    send: (data: string | ArrayBuffer | ArrayBufferView) => { sent.push(String(data)); },
    close: () => undefined,
  };
  return { socket, sent };
};

const openEvents = (readyState = 1) => {
  const opened = socketWith(readyState);
  let path = '';
  const events = openRelaySocket('/api/global/event/ws?heartbeat=30000', (asked) => {
    path = asked;
    return opened.socket;
  });
  return { ...opened, events, path };
};

const live = (value: boolean) => JSON.stringify({ type: 'reasoning', live: value });

describe('live reasoning over the relay', () => {
  afterEach(() => { vi.useRealTimers(); });

  test('asks for held reasoning until a trace is open, and again when the last one closes', () => {
    const { path, sent } = openEvents();
    expect(path).toBe('/api/global/event/ws?heartbeat=30000&lines=1&deltas=visible&reasoning=held');
    const closeFirst = readLiveReasoning();
    const closeSecond = readLiveReasoning();
    expect(sent).toEqual([live(true)]);
    closeFirst();
    closeFirst();
    expect(sent).toEqual([live(true)]);
    closeSecond();
    expect(sent).toEqual([live(true), live(false)]);
  });

  test('a new connection starts with what is on screen', () => {
    const close = readLiveReasoning();
    expect(openEvents().path).toContain('&reasoning=live');
    close();
  });

  test('a trace opened while the socket connects is told once it is open', () => {
    vi.useFakeTimers();
    const { socket, sent } = openEvents(0);
    const close = readLiveReasoning();
    expect(sent).toEqual([]);
    socket.readyState = 1;
    vi.runAllTimers();
    expect(sent).toEqual([live(true)]);
    close();
  });

  test('hands out the frames of one message one by one, and stops when the reader leaves', () => {
    const { socket, events } = openEvents();
    const seen: string[] = [];
    events.onmessage = ({ data }) => {
      seen.push(String(data));
      if (data === '{"b":2}') events.onmessage = null;
    };
    socket.onmessage?.({ data: '{"a":1}' });
    socket.onmessage?.({ data: '{"b":2}\n{"c":3}' });
    expect(seen).toEqual(['{"a":1}', '{"b":2}']);
  });

  test('leaves every other socket alone', () => {
    let path = '';
    openRelaySocket('/api/terminal/ws?a=1', (asked) => {
      path = asked;
      return socketWith(1).socket;
    });
    expect(path).toBe('/api/terminal/ws?a=1');
  });
});
