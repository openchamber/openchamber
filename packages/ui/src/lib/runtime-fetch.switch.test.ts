import { afterAll, expect, test } from 'bun:test';
import { installRuntimeFetchBridge, isAnsweredInCurrentVisit, runtimeFetch } from './runtime-fetch';
import { clearRuntimeAuthCredentialProvider, setRuntimeAuthCredentialProvider } from './runtime-auth';
import { isUndeliveredTransportFailure } from './relay/transport-error';
import { adoptRelayTunnel, deactivateRelayTunnel } from './relay/runtime-tunnel';
import { captureRuntimeInstance, initializeRuntimeEndpoint, switchRuntimeEndpoint } from './runtime-switch';
import { configureRuntimeUrlResolver } from './runtime-url';
import { serveTestHttp } from './test-http-server';

const reads = { a: 0, b: 0 };
let projectReads = 0;
let projectAsked: () => void = () => {};
let projectAnswer = Promise.resolve();
const serverA = await serveTestHttp(async (request, response) => {
  if (request.url === '/api/config/providers') reads.a += 1;
  if (request.url === '/api/project') {
    projectReads += 1;
    projectAsked();
    await projectAnswer;
  }
  response.end('a');
});
const serverB = await serveTestHttp((request, response) => {
  if (request.url === '/api/config/providers') reads.b += 1;
  response.end('b');
});
let lanReads = 0;
const serverLan = await serveTestHttp((request, response) => {
  if (request.url === '/api/config/providers') lanReads += 1;
  response.end('lan');
});

// The window is served by server A, as the app's own server is, and fetch
// goes through the installed bridge, as it does in the browser.
const events = new EventTarget();
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    location: { origin: serverA.url.origin, href: serverA.url.toString(), protocol: serverA.url.protocol, host: serverA.url.host },
    fetch: globalThis.fetch,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  },
});
installRuntimeFetchBridge();
globalThis.fetch = window.fetch;
afterAll(() => {
  serverA.close();
  serverB.close();
  serverLan.close();
});

// The window sets up its server only after its first requests have started,
// as the app does on load, so this test runs before any switch below. A
// window for a host it reaches only over a relay sets up under the host's key
// and then restores the host over its relay or its direct address. A read
// started before the setup was meant for the server the window pointed at
// then, so it goes to neither; the window reads again once it is restored.
test('reads prepared while the window sets up its own server reach it, and ones still prepared when the window then restores a host are sent nowhere', async () => {
  reads.a = 0;
  reads.b = 0;
  const relayed: string[] = [];
  const releases: Array<() => void> = [];
  let allAsked: () => void = () => {};
  const asking = new Promise<void>((resolve) => { allAsked = resolve; });
  // Only the reads' first preparations wait; a read routed again prepares its headers again.
  setRuntimeAuthCredentialProvider(async () => {
    if (releases.length === 3) return null;
    const held = new Promise<void>((resolve) => { releases.push(resolve); });
    if (releases.length === 3) allAsked();
    await held;
    return null;
  });
  const outcome = (error: Error) => `${error.name}${isUndeliveredTransportFailure(error) ? ', undelivered' : ''}`;
  try {
    const providers = runtimeFetch('/api/config/providers').then((response) => response.text(), outcome);
    const overRelay = runtimeFetch('/api/fs/home').then((response) => response.text(), outcome);
    const direct = runtimeFetch('/api/config/providers').then((response) => response.text(), outcome);
    await asking;
    configureRuntimeUrlResolver({ apiBaseUrl: serverA.url.origin });
    initializeRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'host:a' });
    releases[0]();
    expect({ answer: await providers, a: reads.a }).toEqual({ answer: 'a', a: 1 });

    switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'host:a' });
    adoptRelayTunnel({ relayUrl: 'wss://relay.test', serverId: 'host:a', hostEncPubJwk: {} }, {
      async fetch(input) {
        const path = new URL(input instanceof Request ? input.url : input, serverA.url).pathname;
        if (path === '/api/fs/home') relayed.push(path);
        return new Response('relay');
      },
      openWebSocket() { throw new Error('no sockets here'); },
      getStatus: () => ({ state: 'connected' }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    });
    releases[1]();
    expect({ answer: await overRelay, relayed }).toEqual({ answer: 'AbortError, undelivered', relayed: [] });

    switchRuntimeEndpoint({ apiBaseUrl: serverB.url.origin, runtimeKey: 'host:a' });
    releases[2]();
    expect({ answer: await direct, b: reads.b }).toEqual({ answer: 'AbortError, undelivered', b: 0 });
  } finally {
    deactivateRelayTunnel();
    clearRuntimeAuthCredentialProvider();
  }
});

// A request whose headers are still being prepared when the window switches
// to another server is sent nowhere and fails as undelivered; after a switch
// away and back, and without a switch, it reaches the server it was for,
// unless its caller asked it to stop with the visit.
for (const route of ['to another server', 'away and back', 'away and back for a caller bound to its visit', 'without a switch'] as const) test(`a request whose headers are prepared ${route === 'without a switch' ? 'without a switch' : `across a switch ${route}`} ${route === 'away and back' || route === 'without a switch' ? 'reaches its own server' : 'is sent nowhere'}`, async () => {
  switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
  reads.a = 0;
  reads.b = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked: () => void = () => {};
  const asking = new Promise<void>((resolve) => { asked = resolve; });
  setRuntimeAuthCredentialProvider(async () => {
    asked();
    await held;
    return null;
  });
  try {
    const answer = runtimeFetch('/api/config/providers', route === 'away and back for a caller bound to its visit' ? { isCurrentVisit: captureRuntimeInstance() } : {}).then((response) => response.text(), (error: Error) => `${error.name}${isUndeliveredTransportFailure(error) ? ', undelivered' : ''}`);
    await asking;
    if (route !== 'without a switch') switchRuntimeEndpoint({ apiBaseUrl: serverB.url.origin, runtimeKey: 'bridge-b' });
    if (route.startsWith('away and back')) switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
    release();
    expect({ answer: await answer, ...reads }).toEqual(route === 'away and back' || route === 'without a switch' ? { answer: 'a', a: 1, b: 0 } : { answer: 'AbortError, undelivered', a: 0, b: 0 });
  } finally {
    clearRuntimeAuthCredentialProvider();
  }
});

// A server the window reaches over a relay can come back without it, also
// with no switch to another server; a request prepared across that goes to
// the server the way the window reaches it now, not into the closed tunnel.
test('a request prepared over its server\'s relay reaches that server directly when the window reconnects without the relay', async () => {
  switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
  reads.a = 0;
  reads.b = 0;
  const relayed: string[] = [];
  adoptRelayTunnel({ relayUrl: 'wss://relay.test', serverId: 'bridge-a', hostEncPubJwk: {} }, {
    async fetch(input) {
      relayed.push(String(input));
      throw new Error('relay tunnel closed');
    },
    openWebSocket() { throw new Error('no sockets here'); },
    getStatus: () => ({ state: 'connected' }),
    subscribeStatus: () => () => undefined,
    retry: () => undefined,
    close: () => undefined,
  });
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked: () => void = () => {};
  const asking = new Promise<void>((resolve) => { asked = resolve; });
  setRuntimeAuthCredentialProvider(async () => {
    asked();
    await held;
    return null;
  });
  try {
    const answer = runtimeFetch('/api/config/providers').then((response) => response.text(), (error: Error) => error.message);
    await asking;
    switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
    release();
    expect({ answer: await answer, relayed: relayed.length, ...reads }).toEqual({ answer: 'a', relayed: 0, a: 1, b: 0 });
  } finally {
    deactivateRelayTunnel();
    clearRuntimeAuthCredentialProvider();
  }
});

// The other way round: the OpenCode SDK addresses a request at the server's
// LAN address; when the window falls back to that server's relay while the
// request prepares its headers, the request goes through the relay.
test('a request addressed at its server\'s LAN address goes through that server\'s relay when the window falls back to it', async () => {
  switchRuntimeEndpoint({ apiBaseUrl: serverLan.url.origin, runtimeKey: 'lan-a' });
  lanReads = 0;
  const relayed: string[] = [];
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked: () => void = () => {};
  const asking = new Promise<void>((resolve) => { asked = resolve; });
  setRuntimeAuthCredentialProvider(async () => {
    asked();
    await held;
    return null;
  });
  try {
    const answer = runtimeFetch(new Request(new URL('/api/config/providers', serverLan.url))).then((response) => response.text(), (error: Error) => error.message);
    await asking;
    switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'lan-a' });
    adoptRelayTunnel({ relayUrl: 'wss://relay.test', serverId: 'lan-a', hostEncPubJwk: {} }, {
      async fetch(input) {
        const path = new URL(input instanceof Request ? input.url : input, serverA.url).pathname;
        if (path === '/api/config/providers') relayed.push(path);
        return new Response('relay');
      },
      openWebSocket() { throw new Error('no sockets here'); },
      getStatus: () => ({ state: 'connected' }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    });
    release();
    expect({ answer: await answer, relayed, lan: lanReads }).toEqual({ answer: 'relay', relayed: ['/api/config/providers'], lan: 0 });
  } finally {
    deactivateRelayTunnel();
    clearRuntimeAuthCredentialProvider();
  }
});

// The bridge would prepare a request's headers again and resolve its URL
// after that, against the server current by then; a request runtimeFetch has
// prepared goes to its own server instead.
test('a prepared request reaches its server when the switch lands while the bridge would prepare it again', async () => {
  switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
  reads.a = 0;
  reads.b = 0;
  let preparations = 0;
  setRuntimeAuthCredentialProvider(async () => {
    preparations += 1;
    if (preparations === 2) switchRuntimeEndpoint({ apiBaseUrl: serverB.url.origin, runtimeKey: 'bridge-b' });
    return null;
  });
  try {
    expect({ answer: await (await runtimeFetch('/api/config/providers')).text(), ...reads }).toEqual({ answer: 'a', a: 1, b: 0 });
  } finally {
    clearRuntimeAuthCredentialProvider();
  }
});

// Two reads of one path share a request only within one visit, and each
// answer keeps the visit it was asked in.
test('a read asked again after a switch away and back sends its own request, and each answer keeps its visit', async () => {
  switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
  projectReads = 0;
  let release: () => void = () => {};
  projectAnswer = new Promise<void>((resolve) => { release = resolve; });
  const asked = new Promise<void>((resolve) => { projectAsked = resolve; });
  const first = runtimeFetch('/api/project');
  await asked;
  switchRuntimeEndpoint({ apiBaseUrl: serverB.url.origin, runtimeKey: 'bridge-b' });
  switchRuntimeEndpoint({ apiBaseUrl: serverA.url.origin, runtimeKey: 'bridge-a' });
  const second = runtimeFetch('/api/project');
  release();
  const [firstAnswer, secondAnswer] = await Promise.all([first, second]);

  expect({ reads: projectReads, first: isAnsweredInCurrentVisit(firstAnswer), second: isAnsweredInCurrentVisit(secondAnswer) })
    .toEqual({ reads: 2, first: false, second: true });
});
