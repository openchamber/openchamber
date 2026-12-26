import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import { updateProjectEnvironment, updateUserEnvironment, fetchUserEnvironment } from '@/lib/environmentApi';
import { desktopSideRelay } from '@/lib/desktopSideRelay';
import { exportPublicKeyJwk, generateEcdhKeyPair } from '@/lib/relay/crypto';
import { findSideRelay, provideSideRelay, sendOverSideRelay, SideRelayError, type SideRelayFailure } from '@/lib/relay/side-relay';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { answerSecretRequest, readSecretConnection } from '@/lib/secretRequestAnswer';
import { serveTestHttp } from '@/lib/test-http-server';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
// The real relay host and tunnel, behind a loopback broker.
import { startRelayFixture } from '../../../web/server/lib/relay/relay-fixture.test-support';
import { createSecretStand } from '../../../web/server/lib/openchamber-control/secret-stand.test-support';

import { secureTokenKeyOf, upsertMobileConnection, type MobileRelayConfig, type MobileTransportCandidate } from './mobileConnections';
import { mobileSideRelay } from './mobileSideRelay';

const FAKE_VALUE = 'fake-secret-value-for-tests';
const MACHINE_DIRECTORY = '/nodes/a1b2c3d4e5f6/home/me/app';
const PROXY_HEADER = 'x-proxy-secret';

type Seen = { method: string; path: string; body: string; token: string | undefined; proxy: string | undefined };

const originalWindow = globalThis.window;
const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
let lan: Seen[];
let relayed: Seen[];
let onRelayAnswer: (response: ServerResponse) => void;
let relayToken: string;
let close: (() => void)[];
let lanUrl: string;
let relay: MobileRelayConfig;
let refuseClients: number | null;
let relayClients: URL[];
let onPolicy: (response: ServerResponse) => void;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const record = async (log: Seen[], request: IncomingMessage) => {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  const proxy = request.headers[PROXY_HEADER];
  const seen = { method: request.method ?? '', path: request.url ?? '', body, token: request.headers.authorization, proxy: Array.isArray(proxy) ? proxy.join() : proxy };
  log.push(seen);
  return seen;
};
const reply = (response: ServerResponse, status: number, body: { [key: string]: Json }) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};

type Pair = (candidates: MobileTransportCandidate[]) => Promise<void>;
const endpoint = () => ({ apiBaseUrl: lanUrl, clientToken: 'client-token', requestHeaders: { [PROXY_HEADER]: 'proxy' } });
const pairPhone: Pair = async (candidates) => {
  provideSideRelay(mobileSideRelay);
  await upsertMobileConnection({ label: 'Home', candidates, clientToken: 'client-token' });
  switchRuntimeEndpoint({ ...endpoint(), runtimeKey: secureTokenKeyOf({ candidates }) });
};
const pairDesktop: Pair = async (candidates) => {
  provideSideRelay(desktopSideRelay);
  const saved = candidates.find((candidate) => candidate.kind === 'relay');
  const hosts = [{ id: 'host-1', label: 'Home', url: lanUrl, apiUrl: lanUrl, clientToken: 'client-token', requestHeaders: { [PROXY_HEADER]: 'proxy' }, relay: saved?.relay }];
  Object.assign(window, { __OPENCHAMBER_ELECTRON__: { runtime: 'electron' }, __OPENCHAMBER_DESKTOP__: { runtime: 'electron', invoke: async (command: string) => (command === 'desktop_hosts_get' ? { hosts, defaultHostId: 'local' } : null) } });
  switchRuntimeEndpoint({ ...endpoint(), runtimeKey: 'host:host-1' });
};
const carried = (log: Seen[]) => log.filter((entry) => entry.body.includes(FAKE_VALUE)).map(({ method, path, token }) => [method, path, token]);
const answer = async (directory = '/project') => answerSecretRequest({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_VALUE }, directory, await readSecretConnection(8_000));
const failureOf = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => error);
const relayFailure = (reason: SideRelayFailure) => ({ name: 'Error', reason });
const policyOf = (relayBlocked: boolean) => ({ enterpriseMode: true, source: 'policy-file', organization: null, policyError: null, relayBlocked });

beforeEach(async () => {
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { protocol: 'https:', origin: 'https://phone.test', href: 'https://phone.test/' },
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => { stored.set(key, value); },
        removeItem: (key: string) => { stored.delete(key); },
      },
    }),
  });
  lan = [];
  relayed = [];
  relayToken = 'Bearer client-token';
  refuseClients = null;
  onRelayAnswer = (response) => reply(response, 200, { status: 'saved' });
  onPolicy = (response) => reply(response, 404, { error: 'Not Found' });
  const direct = await serveTestHttp((request, response) => {
    void record(lan, request).then(({ path }) => {
      if (path === '/api/openchamber/enterprise-policy') return onPolicy(response);
      if (path.startsWith('/api/openchamber/secret/connection')) return reply(response, 200, { canSendValues: false });
      if (path.startsWith('/api/environment')) return reply(response, 200, { names: [], command: null, secrets: [], status: null, canSaveSecrets: false });
      return reply(response, 200, { status: 'saved' });
    });
  });
  const fixture = await startRelayFixture((request: IncomingMessage, response: ServerResponse) => {
    void record(relayed, request).then(({ method, path, token }) => {
      if (path === '/health') return reply(response, 200, { status: 'ok' });
      if (path === '/auth/session') return reply(response, token === relayToken ? 200 : 401, { authenticated: token === relayToken, scope: 'client' });
      if (path.startsWith('/api/environment')) return reply(response, 200, { names: [], command: null, secrets: method === 'PUT' ? ['API_TOKEN'] : [], status: null, canSaveSecrets: true });
      return onRelayAnswer(response);
    });
  }, { onClient: (socket) => { if (refuseClients !== null) socket.close(refuseClients); } });
  lanUrl = direct.url.toString().replace(/\/$/, '');
  const { relayUrl, serverId, hostEncPubJwk } = fixture.route;
  relay = { relayUrl, serverId, hostEncPubJwk };
  relayClients = fixture.clientUrls;
  close = [direct.close, fixture.close];
});

afterEach(() => {
  provideSideRelay(async () => null);
  useEnterprisePolicyStore.getState().resetForRuntime();
  switchRuntimeEndpoint(original);
  for (const stop of close) stop();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
});

for (const [device, pair] of [['phone', pairPhone], ['desktop', pairDesktop]] as const) describe(device, () => {
  test('a window on its plain-HTTP home address sends a typed secret over its relay, once, with its own token, and everything else stays on the home address', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    await answer();
    expect(carried(relayed)).toEqual([['POST', '/api/openchamber/secret/answer', 'Bearer client-token']]);
    expect(relayed.some((entry) => entry.proxy !== undefined)).toBe(false);
    expect(carried(lan)).toEqual([]);
    expect(getRuntimeApiBaseUrl()).toBe(lanUrl);

    await answer(MACHINE_DIRECTORY);
    expect(carried(relayed)[1]).toEqual(['POST', '/api/openchamber/nodes/a1b2c3d4e5f6/secret/answer', 'Bearer client-token']);

    await answerSecretRequest({ sessionId: 'ses_1', callId: 'call_1', declined: true }, '/project', await readSecretConnection(8_000));
    expect(lan.at(-1)).toMatchObject({ method: 'POST', path: '/api/openchamber/secret/answer', body: JSON.stringify({ sessionId: 'ses_1', callId: 'call_1', declined: true }) });
    expect(carried(lan)).toEqual([]);
  });

  test('Settings saves a secret over the relay too, and the list still knows the home address takes none', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    const read = await fetchUserEnvironment();
    const saved = await updateUserEnvironment({ secrets: { API_TOKEN: FAKE_VALUE }, onlyNewSecrets: true }, read);
    expect(saved).toMatchObject({ secrets: ['API_TOKEN'], canSaveSecrets: false, sideRelay: { kind: 'relay' } });
    await updateProjectEnvironment('path_a', { secrets: { API_TOKEN: FAKE_VALUE } }, saved);
    expect(carried(relayed).map(([method, path]) => [method, path])).toEqual([['PUT', '/api/environment'], ['PUT', '/api/environment/projects/path_a']]);
    expect(carried(lan)).toEqual([]);
  });

  test('a relay that does not know the device or drops the answer sends nothing typed over the home address', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);

    relayToken = 'Bearer another';
    expect(await failureOf(answer())).toMatchObject(relayFailure('pair-again'));
    const read = await fetchUserEnvironment();
    expect(await failureOf(updateUserEnvironment({ secrets: { API_TOKEN: FAKE_VALUE } }, read))).toMatchObject(relayFailure('pair-again'));
    expect(carried(relayed)).toEqual([]);
    relayToken = 'Bearer client-token';

    onRelayAnswer = (response) => void response.destroy();
    expect(await failureOf(answer())).toMatchObject(relayFailure('unconfirmed'));
    expect(carried(relayed)).toHaveLength(1);

    onRelayAnswer = (response) => reply(response, 404, { error: 'This request is no longer waiting for a secret' });
    expect(await failureOf(answer())).toMatchObject({ message: 'This request is no longer waiting for a secret' });

    expect(carried(lan)).toEqual([]);
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: { kind: 'relay' } });
  });

  test('a relay that is out of reach or holds another host key gets nothing typed, and neither does the home address', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    refuseClients = 4029;
    expect(await failureOf(answer())).toMatchObject(relayFailure('unsent'));
    refuseClients = null;

    const otherKey = await exportPublicKeyJwk((await generateEcdhKeyPair()).publicKey);
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay: { ...relay, hostEncPubJwk: otherKey } }]);
    expect(await failureOf(answer())).toMatchObject(relayFailure('unsent'));
    expect([...carried(relayed), ...carried(lan)]).toEqual([]);
  }, 30_000);

  test('a window that moves to another server while the relay opens sends the typed secret nowhere', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    const connection = await readSecretConnection(8_000);
    const sending = failureOf(answerSecretRequest({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_VALUE }, '/project', connection));
    switchRuntimeEndpoint({ apiBaseUrl: lanUrl, clientToken: 'other-token', runtimeKey: 'server:other' });
    expect(await sending).toBeInstanceOf(SideRelayError);
    expect([...carried(relayed), ...carried(lan)]).toEqual([]);
  });

  test('a device paired for the home network, or whose administrator turned the relay off, is told it has none and sends nothing typed', async () => {
    await pair([{ kind: 'direct', url: lanUrl }]);
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: { kind: 'none' } });
    expect(await failureOf(answer())).toBeInstanceOf(Error);

    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    const beforePolicy = await readSecretConnection(8_000);
    onPolicy = (response) => reply(response, 200, policyOf(true));
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: { kind: 'none' } });
    expect(await failureOf(answerSecretRequest({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_VALUE }, '/project', beforePolicy))).toBeInstanceOf(SideRelayError);
    expect([...carried(relayed), ...carried(lan)]).toEqual([]);
  });

  test('a relay the policy turned off is never contacted and never offered, though the window has not read its policy yet', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    onPolicy = (response) => reply(response, 200, policyOf(true));
    expect(useEnterprisePolicyStore.getState().status).toBe('unknown');
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: { kind: 'none' } });
    expect((await fetchUserEnvironment()).sideRelay).toEqual({ kind: 'none' });
    expect(await failureOf(answer())).toBeInstanceOf(Error);
    expect(relayClients).toEqual([]);
  });

  test('while the policy cannot be read the relay stays unoffered, and it is offered once the policy allows it', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    onPolicy = (response) => reply(response, 503, { error: 'starting' });
    expect(await readSecretConnection(8_000)).toBeNull();
    expect((await fetchUserEnvironment()).sideRelay).toEqual({ kind: 'unknown' });
    expect(relayClients).toEqual([]);

    onPolicy = (response) => reply(response, 200, policyOf(false));
    expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: { kind: 'relay' } });
  });

  test('a relay that takes the request and never answers leaves the send unconfirmed', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    onRelayAnswer = () => undefined;
    const found = await findSideRelay();
    if (found?.kind !== 'relay') throw new Error('no relay was found');
    const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: FAKE_VALUE }) };
    expect(await failureOf(sendOverSideRelay(found, '/api/openchamber/secret/answer', post, 1_500))).toMatchObject(relayFailure('unconfirmed'));
    expect(carried(relayed)).toHaveLength(1);
  });

  test('the server takes one relayed answer for a waiting call and refuses a second one', async () => {
    const { app, requests, directory, waitForCard } = await createSecretStand();
    const server = await startRelayFixture((request, response) => {
      if (request.url === '/health') return reply(response, 200, { status: 'ok' });
      if (request.url === '/auth/session') return reply(response, 200, { authenticated: true, scope: 'client' });
      return app(request, response);
    });
    close.push(server.close);
    try {
      const { relayUrl, serverId, hostEncPubJwk } = server.route;
      await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay: { relayUrl, serverId, hostEncPubJwk } }]);
      const waiting = waitForCard();
      const pending = requests.request({ label: 'Staging API token', reason: 'To log in to the staging API.' }, { sessionId: 'ses_1', callId: 'call_1', directory });
      await waiting;
      await answer();
      expect(await pending).toMatchObject({ answer: { status: 'saved' } });
      const second = await failureOf(answer());
      expect(second instanceof SideRelayError).toBe(false);
      expect(second).toMatchObject({ message: 'This request is no longer waiting for a secret' });
      expect(await fs.readdir(path.join(directory, 'secrets'))).toHaveLength(1);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  test('a relay route found on one server is never used after the window moved to another', async () => {
    await pair([{ kind: 'direct', url: lanUrl }, { kind: 'relay', relay }]);
    const connection = await readSecretConnection(8_000);
    switchRuntimeEndpoint({ apiBaseUrl: lanUrl, clientToken: 'other-token', runtimeKey: 'server:other' });
    expect(await failureOf(answerSecretRequest({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_VALUE }, '/project', connection))).toBeInstanceOf(SideRelayError);
    expect([...relayed, ...carried(lan)]).toEqual([]);
  });
});

test('a window on an address nobody saved keeps the general note and sends nothing typed', async () => {
  provideSideRelay(desktopSideRelay);
  switchRuntimeEndpoint(endpoint());
  expect(await readSecretConnection(8_000)).toMatchObject({ canSendValues: false, relay: null });
  expect(await failureOf(answer())).toBeInstanceOf(Error);
  expect(carried(lan)).toEqual([]);
});
