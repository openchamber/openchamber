import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

import { deactivateRelayTunnel } from '@/lib/relay/runtime-tunnel';
import { getRuntimeBearerTokenSync, getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { getSafeSessionStorage } from '@/stores/utils/safeStorage';
import { startContextWindowOwner } from './owner';
import { startContextWindowPanel } from './panel';
import { openContextWindowChannel, type ContextWindowMessage } from './protocol';
import * as role from './role';
import { applyContextWindowRuntimeState, contextWindowRuntimeStateMatches, readContextWindowRuntimeState } from './runtime';
import { useContextWindowStore } from './store';

const OWNER_ID = 'owner-window-1234';

const withDom = async (run: (dom: Window) => Promise<void> | void) => {
  const dom = new Window({ url: 'http://context.test/' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: dom.CustomEvent });
  try {
    await run(dom);
  } finally {
    deactivateRelayTunnel();
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'local' });
    useContextWindowStore.setState({ detached: false });
    getSafeSessionStorage().removeItem('openchamber.window-id');
    getSafeSessionStorage().removeItem('openchamber.context-window.detached');
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', originalCustomEvent);
    else Reflect.deleteProperty(globalThis, 'CustomEvent');
    await dom.happyDOM.close();
  }
};

const nextMessage = (channel: BroadcastChannel, kind: ContextWindowMessage['kind']) => (
  new Promise<ContextWindowMessage>((resolve) => {
    const listener = (event: MessageEvent) => {
      if (event.data?.kind !== kind) return;
      channel.removeEventListener('message', listener);
      resolve(event.data);
    };
    channel.addEventListener('message', listener);
  })
);

test('runtime state carries the endpoint, credentials, headers, relay and SSH flag', async () => {
  await withDom(() => {
    const relay = {
      relayUrl: 'wss://relay.test/ws',
      serverId: 'server-1',
      hostEncPubJwk: { kty: 'EC' as const, crv: 'P-256' as const, x: 'public-x', y: 'public-y' },
    };
    switchRuntimeEndpoint({
      apiBaseUrl: 'https://page.test',
      clientToken: 'relay-token',
      requestHeaders: { 'X-Host': 'one' },
      runtimeKey: 'host:relay-1',
      relay,
      sshForwarded: true,
    });

    const state = readContextWindowRuntimeState();
    expect(state).toEqual({
      apiBaseUrl: 'https://page.test',
      clientToken: 'relay-token',
      requestHeaders: { 'X-Host': 'one' },
      runtimeKey: 'host:relay-1',
      relay,
      sshForwarded: true,
    });
    expect(contextWindowRuntimeStateMatches(state, { ...state, requestHeaders: { 'X-Host': 'one' } })).toBe(true);
    expect(contextWindowRuntimeStateMatches(state, { ...state, clientToken: 'other' })).toBe(false);
    expect(contextWindowRuntimeStateMatches(state, { ...state, relay: { ...relay, serverId: 'server-2' } })).toBe(false);

    applyContextWindowRuntimeState({
      apiBaseUrl: 'http://192.168.1.8:3000',
      clientToken: 'direct-token',
      requestHeaders: { 'X-Host': 'two' },
      runtimeKey: 'host:direct-1',
      relay: null,
      sshForwarded: false,
    });
    expect(getRuntimeKey()).toBe('host:direct-1');
    expect(getRuntimeApiBaseUrl()).toBe('http://192.168.1.8:3000');
    expect(getRuntimeBearerTokenSync()).toBe('direct-token');
    expect(getRuntimeExtraHeadersSync()).toEqual({ 'X-Host': 'two' });
    expect(readContextWindowRuntimeState().relay).toBeNull();
  });
});

test('a runtime switch in the owner sends the new runtime to the panel instead of closing it', async () => {
  await withDom(async () => {
    const storage = getSafeSessionStorage();
    storage.setItem('openchamber.window-id', OWNER_ID);
    storage.setItem('openchamber.context-window.detached', '1');
    const ownerChannel = openContextWindowChannel();
    if (!ownerChannel) throw new Error('BroadcastChannel is required');
    const messages: ContextWindowMessage[] = [];
    ownerChannel.onmessage = (event: MessageEvent<ContextWindowMessage>) => {
      const message = event.data;
      if (!message) return;
      messages.push(message);
      if (message.kind === 'owner-hello') {
        ownerChannel.postMessage({ kind: 'panel-hello', ownerId: OWNER_ID } satisfies ContextWindowMessage);
      }
    };
    const ownerRole = spyOn(role, 'isContextWindow');
    ownerRole.mockReturnValue(false);
    const stopOwner = startContextWindowOwner();
    try {
      const firstRuntime = nextMessage(ownerChannel, 'runtime');
      await nextMessage(ownerChannel, 'owner-hello');
      expect((await firstRuntime).kind).toBe('runtime');

      const nextRuntime = nextMessage(ownerChannel, 'runtime');
      switchRuntimeEndpoint({
        apiBaseUrl: 'http://host-b.test:3000',
        clientToken: 'token-b',
        requestHeaders: { 'X-Host': 'b' },
        runtimeKey: 'host:b',
        sshForwarded: false,
      });
      const message = await nextRuntime;
      expect(message).toMatchObject({
        kind: 'runtime',
        ownerId: OWNER_ID,
        state: {
          apiBaseUrl: 'http://host-b.test:3000',
          clientToken: 'token-b',
          requestHeaders: { 'X-Host': 'b' },
          runtimeKey: 'host:b',
          relay: null,
          sshForwarded: false,
        },
      });
      expect(messages.some((entry) => entry.kind === 'close')).toBe(false);
    } finally {
      stopOwner();
      ownerRole.mockRestore();
      ownerChannel.close();
    }
  });
});

test('the panel window switches its runtime in place when the owner sends a new one', async () => {
  await withDom(async () => {
    const ownerChannel = openContextWindowChannel();
    if (!ownerChannel) throw new Error('BroadcastChannel is required');
    const panelRole = spyOn(role, 'contextWindowOwnerId');
    panelRole.mockReturnValue(OWNER_ID);
    const stopPanel = startContextWindowPanel();
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'http://host-a.test:3000', runtimeKey: 'host:a', clientToken: 'token-a' });
      const switched = new Promise<void>((resolve) => {
        const listener = () => {
          if (getRuntimeKey() !== 'host:b') return;
          window.removeEventListener('openchamber:runtime-endpoint-changed', listener);
          resolve();
        };
        window.addEventListener('openchamber:runtime-endpoint-changed', listener);
      });
      ownerChannel.postMessage({
        kind: 'runtime',
        ownerId: OWNER_ID,
        state: {
          apiBaseUrl: 'http://host-b.test:3000',
          clientToken: 'token-b',
          requestHeaders: { 'X-Host': 'b' },
          runtimeKey: 'host:b',
          relay: null,
          sshForwarded: false,
        },
      } satisfies ContextWindowMessage);
      await switched;
      expect(getRuntimeApiBaseUrl()).toBe('http://host-b.test:3000');
      expect(getRuntimeBearerTokenSync()).toBe('token-b');
      expect(getRuntimeExtraHeadersSync()).toEqual({ 'X-Host': 'b' });
    } finally {
      stopPanel();
      panelRole.mockRestore();
      ownerChannel.close();
    }
  });
});
