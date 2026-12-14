import { afterEach, expect, test } from 'bun:test';

import type { DirectSocketOpenResult } from '@/lib/direct-desktop-bridge';
import { openRuntimeWebSocket } from './runtime-socket';

const originalWindow = globalThis.window;
const originalWebSocket = globalThis.WebSocket;

type TestBridge = {
  directSocketOpen?: (url: string, protocols: string[]) => DirectSocketOpenResult | null;
  listen?: () => Promise<() => void>;
};

const installWindow = (bridge: TestBridge): void => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      __OPENCHAMBER_API_BASE_URL__: 'https://direct.example/instance',
      __OPENCHAMBER_DESKTOP__: bridge,
    },
  });
};

afterEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: originalWebSocket });
});

test('the realtime proxy socket is bridged to its real target on an opted-in direct runtime', () => {
  const calls: Array<{ url: string; protocols: string[] }> = [];
  installWindow({
    directSocketOpen: (url: string, protocols: string[]) => {
      calls.push({ url, protocols });
      return { active: true, socketId: 's1' };
    },
    listen: async () => () => {},
  });
  const target = 'wss://direct.example/instance/api/global/event/ws?lastEventId=1&oc_url_token=short';
  const proxy = `ws://127.0.0.1:57123/api/openchamber/realtime-proxy/ws?url=${encodeURIComponent(target)}&oc_url_token=local`;

  const socket = openRuntimeWebSocket(proxy, ['proto']);

  expect(socket).not.toBeNull();
  expect(calls).toEqual([{ url: target, protocols: ['proto'] }]);
});

test('a host without the opt-in keeps its ordinary browser WebSocket', () => {
  installWindow({ directSocketOpen: () => ({ active: false }) });
  const created: string[] = [];
  class FakeWebSocket {
    readyState = 0;
    binaryType = 'blob';
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    constructor(url: string) {
      created.push(url);
    }
    send() {}
    close() {}
  }
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: FakeWebSocket });
  const url = 'wss://direct.example/instance/api/event/ws?oc_url_token=short';
  const socket = openRuntimeWebSocket(url);
  expect(socket).not.toBeNull();
  expect(created).toEqual([url]);
});
