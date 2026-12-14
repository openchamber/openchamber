import { afterEach, describe, expect, test } from 'bun:test';

import type { DirectSocketOpenResult } from '@/lib/direct-desktop-bridge';
import { openDirectSessionWebSocket } from './direct-session-socket';

type SocketBridge = {
  directSocketOpen?: (url: string, protocols: string[]) => DirectSocketOpenResult | null;
  directSocketSend?: (socketId: string, data: string | ArrayBuffer | ArrayBufferView) => void;
  directSocketClose?: (socketId: string, code?: number, reason?: string) => void;
  listen?: (event: string, handler: (evt: { payload?: unknown }) => void) => Promise<() => void>;
};

const originalWindow = globalThis.window;

const installWindow = (apiBaseUrl: string, bridge: SocketBridge): void => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { origin: 'https://app.example', href: 'https://app.example/' },
      __OPENCHAMBER_API_BASE_URL__: apiBaseUrl,
      __OPENCHAMBER_DESKTOP__: bridge,
    },
  });
};

afterEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
});

describe('direct-session renderer socket', () => {
  const base = 'https://direct.example/instance';

  test('opens through the bridge and mirrors open, text, binary and close', () => {
    const opened: Array<{ url: string; protocols: string[] }> = [];
    const sent: unknown[] = [];
    const closed: unknown[] = [];
    let handler: ((evt: { payload?: unknown }) => void) | null = null;
    installWindow(base, {
      directSocketOpen: (url, protocols) => {
        opened.push({ url, protocols });
        return { active: true, socketId: 's1' };
      },
      directSocketSend: (socketId, data) => sent.push({ socketId, data }),
      directSocketClose: (socketId, code, reason) => closed.push({ socketId, code, reason }),
      listen: async (event, next) => {
        expect(event).toBe('openchamber:direct-socket');
        handler = next;
        return () => {};
      },
    });

    const target = 'wss://direct.example/instance/api/terminal/ws?oc_url_token=short';
    const socket = openDirectSessionWebSocket(target, ['pty']);
    expect(socket).not.toBeNull();
    expect(opened).toEqual([{ url: target, protocols: ['pty'] }]);
    expect(socket?.readyState).toBe(0);

    const events: string[] = [];
    const messages: Array<string | ArrayBuffer> = [];
    socket!.onopen = () => events.push('open');
    socket!.onmessage = (event) => messages.push(event.data);
    socket!.onerror = () => events.push('error');
    socket!.onclose = (event) => events.push(`close:${event.code}:${event.reason}`);

    handler!({ payload: { socketId: 's1', type: 'open', protocol: 'pty' } });
    expect(socket?.readyState).toBe(1);
    handler!({ payload: { socketId: 's1', type: 'message', data: 'hello' } });
    const binary = new Uint8Array([1, 2, 3]).buffer;
    handler!({ payload: { socketId: 's1', type: 'message', data: binary } });
    handler!({ payload: { socketId: 'other', type: 'message', data: 'foreign' } });

    socket!.send('out');
    socket!.send(new Uint8Array([4, 5]));
    socket!.close(1000, 'done');
    expect(socket?.readyState).toBe(2);
    handler!({ payload: { socketId: 's1', type: 'close', code: 1000, reason: 'done' } });

    expect(events).toEqual(['open', 'close:1000:done']);
    expect(messages[0]).toBe('hello');
    // SAFETY: The binary message the test sent arrives as its ArrayBuffer.
    expect(new Uint8Array(messages[1] as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(sent[0]).toEqual({ socketId: 's1', data: 'out' });
    // SAFETY: A typed array is sent as the copied Uint8Array of the same bytes.
    expect(new Uint8Array((sent[1] as { data: Uint8Array }).data)).toEqual(new Uint8Array([4, 5]));
    expect(closed).toEqual([{ socketId: 's1', code: 1000, reason: 'done' }]);
    expect(socket?.readyState).toBe(3);
  });

  test('keeps the ordinary browser socket for a host without the opt-in', () => {
    installWindow(base, { directSocketOpen: () => ({ active: false }) });
    expect(openDirectSessionWebSocket(`${base}/api/event/ws`)).toBeNull();
  });

  test('does not ask main about a URL outside the active runtime', () => {
    let called = false;
    installWindow(base, {
      directSocketOpen: () => {
        called = true;
        return { active: true, socketId: 's1' };
      },
    });
    expect(openDirectSessionWebSocket('wss://other.example/api/event/ws')).toBeNull();
    expect(called).toBe(false);
  });

  test('a refusal from main is a failing socket, not a silent success', async () => {
    installWindow(base, { directSocketOpen: () => ({ active: true, error: 'identity-mismatch' }) });
    const socket = openDirectSessionWebSocket(`${base}/api/event/ws`);
    expect(socket).not.toBeNull();
    const events: string[] = [];
    socket!.onerror = () => events.push('error');
    socket!.onclose = (event) => events.push(`close:${event.code}`);
    await Promise.resolve();
    expect(events).toEqual(['error', 'close:1006']);
    expect(socket?.readyState).toBe(3);
  });
});
