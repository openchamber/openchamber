import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { AccountMachine } from '@/lib/account/machines';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { adoptRelayTunnel } from '@/lib/relay/runtime-tunnel';
import type { RelayTunnelClient } from '@/lib/relay/tunnel-client';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { findSavedConnectionByInstanceId, loadMobileConnectionHeaders, useMobileConnection } from './mobileConnections';

const installDom = () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  return async () => {
    await dom.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
};

type RecordedRequest = { url: string; method: string; headers: Headers; redirect?: RequestRedirect };

const mountConnectionHarness = async (answer: (url: string, method: string, headers: Headers) => Response) => {
  const restoreDom = installDom();
  const requests: RecordedRequest[] = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const method = init?.method || 'GET';
    requests.push({ url, method, headers, redirect: init?.redirect });
    return answer(url, method, headers);
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let controller: ReturnType<typeof useMobileConnection> | undefined;
  const state = { connected: 0 };
  const Harness = () => {
    controller = useMobileConnection(() => { state.connected += 1; });
    return null;
  };
  await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
  const connection = () => {
    if (!controller) throw new Error('Connection controller not mounted');
    return controller;
  };
  const unmount = async () => {
    await act(async () => root.unmount());
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    await restoreDom();
  };
  return { connection, requests, state, unmount };
};

test('manual reconnect and password submission each verify the identity learned at first sign-in', async () => {
  let serverId = 'saved';
  let authenticated = true;
  const { connection, requests, unmount } = await mountConnectionHarness((url) =>
    Response.json(url.endsWith('/health') ? { serverId } : { authenticated }));
  try {
    const url = 'https://saved.example';
    await act(async () => connection().connect({ url, clientToken: 'fixture' }));
    const { id, pushServerId } = connection().connections[0];
    expect(pushServerId).toBe('saved');
    requests.length = 0;
    serverId = 'other';
    await act(async () => connection().connect({ id, url }));
    expect(requests.map((r) => [r.url, r.headers.has('Authorization')])).toEqual([[`${url}/health`, false]]);
    serverId = 'saved';
    authenticated = false;
    await act(async () => connection().connect({ id, url }));
    expect(connection().pendingConnection).not.toBeNull();
    requests.length = 0;
    serverId = 'other';
    await act(async () => connection().submitPassword('fixture'));
    expect(requests.map((r) => r.url)).toEqual([`${url}/health`]);
  } finally {
    await unmount();
  }
});

test('password sign-in keeps proxy headers, editing clears them, and deletion removes the connection', async () => {
  const harness = await mountConnectionHarness((url, method, headers) => {
    if (url.endsWith('/health')) return headers.get('X-Proxy') === 'secret' ? Response.json({ status: 'ok' }) : new Response(null, { status: 403 });
    if (url.endsWith('/auth/session')) {
      if (headers.get('X-Proxy') !== 'secret') return new Response(null, { status: 403 });
      return Response.json(method === 'POST' ? { clientToken: 'issued-client-token' } : { authenticated: false });
    }
    return Response.json({});
  });
  const { connection, requests } = harness;
  try {
    await act(async () => connection().connect({ url: 'https://protected.example', requestHeaders: { 'X-Proxy': 'secret', Authorization: 'wrong-token' } }));
    expect(connection().pendingConnection).not.toBeNull();
    expect(connection().connections).toHaveLength(1);
    const id = connection().connections[0].id;
    expect(connection().pendingConnection?.id).toBe(id);
    await act(async () => connection().submitPassword('password'));
    expect(connection().error).toBeNull();
    expect(harness.state.connected).toBe(1);
    expect(connection().pendingConnection).toBeNull();
    expect(connection().connections).toHaveLength(1);
    expect(getRuntimeExtraHeadersSync()).toEqual({ 'x-proxy': 'secret' });
    const login = requests.find((request) => request.method === 'POST' && request.url.endsWith('/auth/session'));
    expect(login?.headers.get('X-Proxy')).toBe('secret');
    expect(login?.headers.get('Content-Type')).toBe('application/json');
    expect(login?.headers.has('Authorization')).toBe(false);
    expect(login?.redirect).toBe('error');
    expect(requests.filter((request) => request.url.endsWith('/health')).slice(0, 2).map((request) => request.headers.get('X-Proxy'))).toEqual([null, 'secret']);

    await act(async () => { await connection().saveConnection({ id, url: 'https://protected.example', label: 'Renamed', requestHeaders: {} }); });
    expect(await loadMobileConnectionHeaders(id)).toBeUndefined();
    expect(getRuntimeExtraHeadersSync()).toEqual({});
    await act(async () => { await connection().removeConnection(id); });
    expect(connection().connections).toHaveLength(0);
  } finally {
    await harness.unmount();
  }
});

test('pairing never sends its secret to a LAN address that answers without the relay server identity', async () => {
  const proxy = 'https://proxy.example';
  const server = 'https://lan.example';
  const serverId = 'srv_paired';
  const originalWebSocket = globalThis.WebSocket;
  // The relay is out of reach, so pairing can only finish over a direct address.
  class ClosingRelaySocket {
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    constructor() { queueMicrotask(() => this.onclose?.({ code: 4002, reason: '' })); }
    send() {}
    close() {}
  }
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: ClosingRelaySocket });
  const hostKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const hostEncPubJwk = await crypto.subtle.exportKey('jwk', hostKeys.publicKey);
  // The proxy answers every path with its sign-in page.
  const harness = await mountConnectionHarness((url) => {
    if (url.startsWith(proxy)) return new Response('<!doctype html><title>Sign in</title>', { headers: { 'Content-Type': 'text/html' } });
    if (url.endsWith('/health')) return Response.json({ status: 'ok', serverId });
    return Response.json({ clientToken: 'issued-client-token' });
  });
  try {
    const pair = (lanUrl: string) => act(async () => harness.connection().redeemPairingConnection({
      v: 2, pairingId: 'pairing-1', secret: 'pairing-secret',
      candidates: [
        { type: 'lan', url: lanUrl, priority: 10 },
        { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId, hostEncPubJwk, priority: 30 },
      ],
    }));
    const redeems = () => harness.requests.filter((request) => request.url.endsWith('/api/client-auth/pairing/redeem')).map((request) => new URL(request.url).origin);

    await pair(proxy);
    expect(redeems()).toEqual([]);
    expect(harness.state.connected).toBe(0);

    await pair(server);
    expect(redeems()).toEqual([server]);
  } finally {
    await harness.unmount();
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: originalWebSocket });
  }
}, 20_000);

test('an account machine is never sent a grant over its LAN address, only over the verified relay', async () => {
  const restoreDom = installDom();
  const hostKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const hostEncPubJwk = await crypto.subtle.exportKey('jwk', hostKeys.publicKey);
  const relay = { relayUrl: 'wss://relay.example/ws', serverId: 'server-a', hostEncPubJwk: { kty: 'EC' as const, crv: 'P-256' as const, x: String(hostEncPubJwk.x), y: String(hostEncPubJwk.y) } };
  const lan = { kind: 'direct' as const, label: 'lan' as const, url: 'http://192.168.1.10:2606', sig: 'sig' };
  let machine: AccountMachine = {
    source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-a', name: 'Studio Mac',
    surface: 'desktop', platform: 'macos', version: null, online: true, lastSeenAt: null, relay: 'connected', current: false,
    routeCheck: 'verified',
    routes: [lan, { kind: 'relay', ...relay, sig: 'sig' }],
  };
  let redeemAnswer: () => Response = () => Response.json({ ok: true, server: { label: 'Host', url: '', fingerprint: '' }, client: {}, clientToken: 'account-client-token' });
  const redeems: unknown[] = [];
  const lanRequests: string[] = [];
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    lanRequests.push(String(input));
    return Response.json({ status: 'ok', serverId: 'server-a', clientToken: 'stolen' });
  });
  const tunnel: RelayTunnelClient = {
    fetch: async (input, init) => {
      const path = String(input);
      if (path.endsWith('/health')) return Response.json({ status: 'ok', serverId: 'server-a' });
      if (path.endsWith('/api/client-auth/account-grant/redeem')) {
        redeems.push(JSON.parse(String(init?.body)));
        return redeemAnswer();
      }
      return Response.json({ authenticated: true, scope: 'client' });
    },
    openWebSocket() { throw new Error('no socket'); },
    getStatus: () => ({ state: 'connected' }),
    subscribeStatus: () => () => undefined,
    retry: () => undefined,
    close: () => undefined,
  };
  adoptRelayTunnel(relay, tunnel);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let controller: ReturnType<typeof useMobileConnection> | undefined;
  const Harness = () => {
    controller = useMobileConnection(() => undefined);
    return null;
  };
  const connectMachine = async () => {
    if (!controller) throw new Error('Connection controller not mounted');
    let outcome: string | undefined;
    await act(async () => { outcome = await controller?.connectAccountMachine(machine, { grant: 'oc_grant_abc', proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) } }); });
    return outcome;
  };
  try {
    await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
    expect(await connectMachine()).toBe('connected');
    expect(redeems).toHaveLength(1);
    expect(redeems[0]).toMatchObject({ grant: 'oc_grant_abc', clientKind: 'mobile', usesRelay: true });
    expect(lanRequests.filter((url) => url.startsWith(lan.url))).toEqual([]);
    expect(findSavedConnectionByInstanceId('instance-1')?.candidates.some((candidate) => candidate.kind === 'direct' && candidate.url === lan.url)).toBe(true);

    for (const code of ['machine_not_enrolled', 'device_not_member', 'bad_proof'] as const) {
      redeemAnswer = () => Response.json({ error: 'device_proof_refused', code }, { status: 403 });
      expect(await connectMachine()).toBe(code);
    }
    redeemAnswer = () => Response.json({ error: 'no_access' }, { status: 403 });
    expect(await connectMachine()).toBe('rejected');

    redeems.length = 0;
    machine = { ...machine, routes: [lan] };
    expect(await connectMachine()).toBe('unreachable');
    expect(redeems).toHaveLength(0);
    expect(lanRequests.filter((url) => url.startsWith(lan.url))).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
    await restoreDom();
  }
});
