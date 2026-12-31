import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [server, reference] = process.argv.slice(2);
const express = createRequire(resolve(server, 'index.js'))('express');
const directory = await realpath(await mkdtemp(join(tmpdir(), 'oc-browser-dev-')));
const outcome = async work => {
  try { return await work(); } catch (error) { return [error.constructor.name, error.name, error.message, error.status]; }
};
const listen = async handler => {
  const host = http.createServer(handler).listen(0, '127.0.0.1');
  await once(host, 'listening');
  return host;
};
const close = async host => {
  host.closeAllConnections();
  host.close();
  await once(host, 'close');
};

function icon(entries) {
  const head = Buffer.alloc(6 + entries.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ width, size, at = offset }, index) => {
    head.writeUInt8(width, 6 + index * 16);
    head.writeUInt32LE(size, 14 + index * 16);
    head.writeUInt32LE(at, 18 + index * 16);
    offset += size;
  });
  return Buffer.concat([head, ...entries.map(({ size, width }) => Buffer.alloc(size, width + 1))]);
}

async function parsing(load) {
  const parse = await load('dev-servers/parse');
  const { extractPageTitle, extractIconHref } = await load('dev-servers/page-probe');
  const lsof = ['p12', 'cnode', 'n*:3000', 'n127.0.0.1:3000->127.0.0.1:9', 'n[::1]:5173', 'px', 'cbad', 'n localhost:80 ', 'n*:0', 'n*:65536',
    'n10.0.0.1:81', 'n:82', 'n[::]:83junk', 'p13', 'c vite ', 'n*:3000', 'nLOCALHOST:0084', 'n::1:85', 'n*:*', 'n[::1:86', 'n*:1e3', 'n'].join('\n');
  const netstat = ['  TCP    0.0.0.0:3000   0.0.0.0:0   LISTENING   44', 'tcp [::]:3001 [::]:0 listening', 'TCP 127.0.0.1:3000 x LISTENING 9',
    'UDP 0.0.0.0:5 x LISTENING 1', 'TCP 10.1.1.1:6 x LISTENING 1', 'TCP 0.0.0.0:7 x ESTABLISHED 1', 'TCP 0.0.0.0:8 x LISTENING pid'].join('\r\n');
  const proc = ['sl local rem st', ' 0: 00000000:0BB8 00000000:0000 0A 0', ' 1: 0100007f:0016 00000000:0000 0A', ' 2: 0200007F:0BB9 0:0 0A',
    ' 3: 00000000000000000000000001000000:1F90 0:0 0A', ' 4: 00000000:0BBA 0:0 01 0A', ' 5: 00000000:0000 0:0 0A', ' 6: 00000000:XYZ 0:0 0A'].join('\n');
  const rows = [22, 80, 5432, 9229, 3000, 4000].map((port, index) => ({ port, pid: index % 2 ? index : null, command: '' }));
  const selected = parse.selectDevServerCandidates(rows, { ownPorts: [4000], ownPids: [1] });
  assert(selected.every(row => rows.includes(row)), 'selection must keep the caller objects');
  const pages = ['<title> a &amp; b\n&#x41;&#66;&bogus;&#0;&#1114112; </title>', '<!-- <title>no</title> --><TITLE x="1">yes</TITLE >', '<script><title>no</title></script>',
    '<title></title>', `<title>${'я'.repeat(200)}</title>`, '<title>open', '<!-- <title>x</title>', '<style><title>1</title></style ><title>2</title>', '', '<title>&NBSP;&LT;&apos;</title>'];
  const links = ['<link rel=icon href=/a.png>', '<link rel="shortcut ICON" href=" /b&amp;c ">', '<link rel=stylesheet href=x><link href=\'/d\' rel=\'icon\'>',
    '<link rel=mask-icon href=no>', '<link rel=icon href=""><link rel=icon href=2>', '<link data-rel=icon href=1>', '<!--<link rel=icon href=1>-->', '<LINK REL = icon HREF = up>'];
  return [
    [null, '', lsof].map(parse.parseLsofListeners), [null, '', netstat].map(parse.parseNetstatListeners), [null, '', proc].map(parse.parseProcNetTcpListeners),
    [null, 'p1\nn/a\nn/b\np2\nnrelative\nn/c d\npx\nn/z'].map(value => [...parse.parseLsofCwds(value)]),
    ['localhost', ' LOCALHOST ', '[::1]', '::', '*', '', null, 'example.com', '127.0.0.2'].map(parse.isLocallyReachableHost),
    selected, parse.selectDevServerCandidates(rows), pages.map(extractPageTitle), links.map(extractIconHref),
  ];
}

async function probing(load) {
  const { probeDevServerPage, createDevServerPageProber } = await load('dev-servers/page-probe');
  const icons = {
    '/fit.ico': icon([{ width: 16, size: 50 }, { width: 48, size: 60 }, { width: 0, size: 70 }]),
    '/heavy.ico': icon([{ width: 32, size: 40000 }, { width: 64, size: 80 }]),
    '/outside.ico': icon([{ width: 32, size: 40, at: 900000 }, { width: 8, size: 10 }]),
    '/broken.ico': Buffer.from('not an icon'),
  };
  const requests = [];
  let body = '';
  let status = 200;
  const host = await listen((req, res) => {
    requests.push([req.url, req.headers.accept]);
    if (icons[req.url]) return res.writeHead(200, { 'content-type': 'image/x-icon; charset=x' }).end(icons[req.url]);
    if (req.url === '/away') return res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
    if (req.url === '/start') return res.writeHead(200, { 'content-type': 'TEXT/HTML; charset=utf-8' }).end(body);
    if (req.url !== '/') return res.writeHead(404).end();
    if (status === 302) return res.writeHead(302, { location: body }).end();
    res.writeHead(status, { 'content-type': 'text/html' }).end(body);
  });
  try {
    const { port } = host.address();
    const results = [];
    for (const [code, content] of [...Object.keys(icons).map(path => [200, `<title>t</title><link rel=icon href=${path}>`]),
      [500, '<title>Broken</title>'], [404, '<title>none</title>'], [302, '/away'], [302, '/'], [200, '<link rel=icon href="data:image/png;base64,AA==">'],
      [200, '<link rel=icon href="data:text/html,x">'], [200, '<link rel=icon href="http://[">']]) {
      status = code;
      body = content;
      results.push(await probeDevServerPage(fetch, port, 3000));
    }
    status = 200;
    body = '<title>one</title>';
    let clock = 0;
    let calls = 0;
    const prober = createDevServerPageProber({ now: () => clock, ttlMs: 10, fetch: (...args) => { calls++; return fetch(...args); }, firstAnswersDeadline: () => new Promise(() => {}) });
    const target = [{ port, pid: 1 }];
    results.push([...(await prober.describe(target))].map(([, page]) => page), calls);
    body = '<title>two</title>';
    results.push([...(await prober.describe(target))].map(([, page]) => page), calls);
    clock = 10;
    results.push([...(await prober.describe(target))].map(([, page]) => page), calls);
    results.push([...(await prober.describe([]))]);
    return [results, requests];
  } finally { await close(host); }
}

async function discovery(load) {
  const { createDevServerScanner, registerDevServerRoutes } = await load('dev-servers/routes');
  const child = spawn(process.execPath, ['-e', `require('node:http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>Real page</title>') })
    .listen(0, '127.0.0.1', function () { console.log(this.address().port) })`], { stdio: ['ignore', 'pipe', 'inherit'], cwd: directory });
  let site;
  try {
    const port = Number(String((await once(child.stdout, 'data'))[0]));
    const commands = [];
    const scanner = createDevServerScanner({ platform: process.platform, spawn: (command, args, options) => {
      commands.push([command, args.map(value => /^[\d,]+$/.test(value) ? 'pids' : value), options]);
      return spawn(command, args, options);
    } });
    const app = express();
    registerDevServerRoutes(app, { scanner, getOwnPorts: () => [], pageProber: undefined });
    site = await listen(app);
    const own = site.address().port;
    const response = await fetch(`http://127.0.0.1:${own}/api/dev-servers`, { signal: AbortSignal.timeout(20000) });
    const { servers } = await response.json();
    const found = servers.find(row => row.port === port);
    assert.equal(found?.page?.title, 'Real page');
    assert.equal(found.url, `http://localhost:${port}/`);
    const again = await scanner.discover({ ownPorts: [port] });
    assert(again.ok && !again.servers.some(row => row.port === port));
    const lost = createDevServerScanner({ platform: 'linux', spawn: () => { throw new Error('none'); }, readFile: async () => { throw new Error('none'); } });
    const failing = [];
    const answer = { status(code) { failing.push(code); return this; }, json: value => failing.push(value) };
    for (const options of [{ scanner: lost, getOwnPorts: () => [] }, { scanner, getOwnPorts: () => { throw new Error('ports'); } }]) {
      let handler;
      registerDevServerRoutes({ get: (path, run) => { failing.push(path); handler = run; } }, options);
      await handler({}, answer);
    }
    return [response.status, { ...found, port: 0, url: '', pid: found.pid === child.pid }, commands, failing, await lost.discover()];
  } finally {
    child.kill();
    if (site) await close(site);
  }
}

async function brokering(load) {
  const { BrowserControlError, createBrowserControlBroker } = await load('browser-control/broker');
  const sent = [];
  const timers = [];
  const cleared = [];
  let count = 1;
  let next = 0;
  const broker = createBrowserControlBroker({
    emitRequest: request => { sent.push(request); return count; }, connectedClientCount: () => 0, createId: () => `r${++next}`,
    setTimer: (callback, delay) => { const timer = { callback, delay }; timers.push(timer); return timer; }, clearTimer: timer => cleared.push(timer),
  });
  const parameters = { url: 'x' };
  const data = { page: 1 };
  const controller = new AbortController();
  const first = broker.request('browser.open', parameters, { signal: controller.signal, timeoutMs: 5, context: { directory: '/d', sessionId: 's' } });
  assert.equal(sent[0].parameters, parameters);
  const trace = [broker.pendingCount, broker.matchesView('r1', 's', 'browser.open'), broker.matchesView('r1', 's', 'other'), broker.claim('r1'), broker.claim('r1'), broker.claim('')];
  trace.push(broker.resolve('r1', { ok: true, data }), broker.resolve('r1', { ok: true }));
  assert.equal(await first, data);
  assert.equal(cleared[0], timers[0]);
  controller.abort();
  const requests = [broker.request('a', undefined, { timeoutMs: 1e9 }), broker.request('b'), broker.request('c', {}, { signal: controller.signal }), broker.request('d'), broker.request('e')];
  const settled = Promise.all(requests.map(work => outcome(() => work)));
  timers[1].callback();
  broker.resolve('r3', { ok: false, error: '' });
  broker.resolve('r5', null);
  broker.rejectAll('closing');
  trace.push(await settled, broker.pendingCount, timers.map(timer => timer.delay), sent);
  count = 0;
  const refused = await broker.request('x').catch(error => error);
  assert(refused instanceof BrowserControlError && refused instanceof Error);
  trace.push(await outcome(() => { throw refused; }), Object.keys(refused), new BrowserControlError('m').status);
  return trace;
}

async function events(load) {
  const { createBrowserClientEvents } = await load('browser-control/client-events');
  const client = (id, capable) => ({ openchamberConnectionId: id, openchamberBrowserCapable: capable });
  const [one, two, plain] = [client('one', true), client('two', true), client('plain', false)];
  const clients = new Set([one, two, plain]);
  const written = [];
  const control = createBrowserClientEvents({ clients, writeEvent: (target, event) => {
    if (target === two && event.properties.requestId === 'gone') throw new Error('closed');
    written.push([target.openchamberConnectionId, event]);
  } });
  const { preferredClient } = control;
  const request = { requestId: 'r', action: 'browser.click', parameters: {}, context: { directory: null, sessionId: null }, timeoutMs: 1 };
  return [preferredClient.current(), preferredClient.markActive('plain'), preferredClient.markActive('one'), preferredClient.markActive('two', 'other'),
    preferredClient.markActive('two', 'one'), control.emitRequest(request), control.emitRequest({ ...request, action: 'browser.open' }),
    control.emitRequest({ ...request, requestId: 'gone' }), control.connectedClientCount(), preferredClient.current(), written];
}

async function providing(load) {
  const { createBrowserControlRouter, isBrowserProviderGuest } = await load('browser-control/provider');
  const { BrowserControlError } = await load('browser-control/broker');
  const { GuestServiceError } = await load('guests/service');
  const service = { command: ['node', 'x'], provides: ['browser'] };
  const guest = { id: 'web', name: 'Web "x"', packageRoot: directory, service, capabilityGrants: ['service', 'browser'], capabilities: [] };
  let selected = 'web';
  let found = guest;
  let user = false;
  let reply = () => ({ status: 200, body: '{"ok":true,"data":{"a":1}}' });
  const seen = [];
  const router = createBrowserControlRouter({
    broker: { request: async (...args) => ['builtin', ...args] }, readSettings: async () => { if (selected === 'fail') throw new Error('disk'); return { browserProvider: selected }; },
    persistSettings: value => { seen.push(value); }, findGuest: async () => { if (found === 'fail') throw new Error('disk'); return found; }, persistPath: '/p', createId: () => 'id',
    emitProviderReset: event => seen.push(event), surfaceControl: { userControls: () => user, noteAgentActivity: id => seen.push(id) },
    proxyServiceRequest: async options => { seen.push({ ...options, packageRoot: '' }); return reply(); },
  });
  const requestedFailure = new TypeError('own');
  const trace = [isBrowserProviderGuest(null), isBrowserProviderGuest({ ...guest, enabled: false }), isBrowserProviderGuest({ ...guest, capabilityGrants: [] }), isBrowserProviderGuest(guest)];
  const act = (action = 'browser.snapshot') => outcome(() => router.request(action, { ref: 'e1' }, {}));
  trace.push(await act(), await act('browser.open'), await act('browser.unknown'));
  for (const answer of [{ status: 500, body: '' }, { status: 200, body: 'x' }, { status: 200, body: '{"ok":false,"error":"no"}' }]) { reply = () => answer; trace.push(await act()); }
  for (const code of ['RESPONSE_TOO_LARGE', 'REQUEST_FAILED', 'CANCELLED', 'SERVICE_FAILED']) {
    reply = () => { throw new GuestServiceError(code, 'why'); };
    trace.push(await act());
    if (trace[3]) assert((await router.request('browser.snapshot').catch(error => error)) instanceof BrowserControlError);
  }
  reply = () => { throw requestedFailure; };
  if (trace[3]) assert.equal(await router.request('browser.snapshot').catch(error => error), requestedFailure);
  user = true;
  trace.push(await act());
  found = 'fail';
  trace.push(await act());
  found = null;
  trace.push(await act(), await router.handleGuestDeactivated({ guestId: 'other', guestName: '' }), await router.handleGuestDeactivated({ guestId: 'web', guestName: '' }));
  selected = 'fail';
  trace.push(await act());
  selected = undefined;
  trace.push(await act(), seen);
  return trace;
}

async function uploading(load) {
  const uploads = await load('browser-control/uploads');
  const { createBrowserControlBroker } = await load('browser-control/broker');
  const { registerBrowserControlRoutes } = await load('browser-control/routes');
  const { createPreferredBrowserClient } = await load('browser-control/preferred-client');
  const { markHubRequest } = await load('upstreams/own-origin');
  const [folder, temporary] = ['session', 'temporary'].map(name => join(directory, name));
  const read = paths => outcome(() => uploads.resolveUploadFiles({ paths, directory: folder, tempDirectory: temporary }));
  const trace = [];
  for (const paths of [['a.txt'], [' a.txt ', join(temporary, 'b')], ['link'], ['../outside'], ['missing'], ['.'], [], 'a.txt', [''], Array(11).fill('a.txt'), ['big', 'big']]) trace.push(await read(paths));
  trace.push(await outcome(() => uploads.resolveUploadFiles({ paths: ['a.txt'], directory: null })));
  const refused = await uploads.resolveUploadFiles({ paths: [], directory: folder }).catch(error => error);
  assert(refused instanceof uploads.UploadRefusedError);
  let clock = 0;
  const store = uploads.createUploadStore({ now: () => clock });
  const files = await uploads.resolveUploadFiles({ paths: ['a.txt'], directory: folder });
  const ticket = store.put(files);
  assert.equal(store.get(ticket.token, 0), files[0]);
  assert.match(ticket.token, /^[\w-]{32}$/);
  trace.push(ticket.files, store.get(ticket.token, 1), store.get(ticket.token, 0.5), store.get('x', 0));

  const broker = createBrowserControlBroker({ emitRequest: () => 1, createId: () => 'r1' });
  const preferredClient = createPreferredBrowserClient({ getClients: () => [{ openchamberConnectionId: 'one', openchamberBrowserCapable: true }], broadcast() {} });
  const app = express();
  app.use((req, _res, next) => { if (req.headers['x-test-hub']) markHubRequest(req); next(); });
  registerBrowserControlRoutes(app, { express, broker, preferredClient });
  uploads.registerUploadRoute(app, { store });
  const site = await listen(app);
  const call = async (path, body, hub = false) => {
    const response = await fetch(`http://127.0.0.1:${site.address().port}/api/browser-control/${path}`, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-hub': hub ? '1' : '' }, body: JSON.stringify(body) });
    return [path.startsWith('uploads') ? 'upload' : path, response.status, response.headers.get('content-type'), response.headers.get('cache-control'), await response.text()];
  };
  try {
    trace.push(await call(`uploads/${ticket.token}/0`), await call(`uploads/${ticket.token}/x`));
    clock = 120000;
    trace.push(await call(`uploads/${ticket.token}/0`));
    trace.push(await call('active', {}), await call('active', { connectionId: ' one ' }), await call('active', { connectionId: 'two' }), await call('claim', {}), await call('result', []));
    const pending = broker.request('browser.capture', {}, { context: { directory: null, sessionId: 's' } });
    const view = { requestId: 'r1', sessionId: 's', action: 'browser.capture' };
    trace.push(await call('claim', { ...view, sessionId: 'z' }, true), await call('claim', view, true), await call('claim', view), await call('result', { ...view, ok: true, data: {} }, true),
      await call('capture-result', { ...view, ok: true, data: { image: 'x' } }, true), await pending, await call('result', view));
  } finally { await close(site); }
  return trace;
}

async function tunnelling(load) {
  const { createDevTunnelRuntime, isDevTunnelPath } = await load('dev-tunnel/runtime');
  const { listenTunnel } = await load('dev-tunnel/client');
  const { WebSocket } = createRequire(resolve(server, 'index.js'))('ws');
  const trace = ['/api/dev-tunnel', '/api/dev-tunnel/?port=1', '/api/dev-tunnel?port=1', 'http://[', undefined].map(isDevTunnelPath);
  assert(listenTunnel instanceof Function);
  const page = await listen((req, res) => { req.pipe(res); });
  const front = http.createServer();
  const warnings = [];
  const { port } = page.address();
  const count = front.listenerCount('upgrade');
  const runtime = createDevTunnelRuntime({
    server: front, discoverDevServers: async () => ({ ok: true, servers: [{ port }] }), uiAuthController: null, isRequestOriginAllowed: async () => true,
    rejectWebSocketUpgrade: (socket, status, reason) => { trace.push([status, reason]); socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`); },
    logger: { warn: message => warnings.push(message.replaceAll(String(port), 'PORT')) },
  });
  front.listen(0, '127.0.0.1');
  await once(front, 'listening');
  const dial = target => new WebSocket(`ws://127.0.0.1:${front.address().port}/api/dev-tunnel?port=${target}`);
  try {
    for (const target of ['abc', '0', '1']) {
      const socket = dial(target);
      const [error] = await once(socket, 'error');
      trace.push(error.message);
    }
    const socket = dial(port);
    let received = '';
    socket.on('message', data => { received += data; });
    await once(socket, 'open');
    const payload = 'x'.repeat(300000);
    socket.send(`POST / HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: ${payload.length}\r\n\r\n`);
    socket.send(payload);
    await once(socket, 'close');
    trace.push(received.startsWith('HTTP/1.1 200'), received.split('x').length - 1);
  } finally {
    runtime.dispose();
    assert.equal(front.listenerCount('upgrade'), count);
    await Promise.all([close(page), close(front)]);
  }
  return [trace, warnings];
}

const suites = { parsing, probing, discovery, brokering, events, providing, uploading, tunnelling };
try {
  for (const name of ['session', 'temporary']) await mkdir(join(directory, name));
  await Promise.all([['session/a.txt', 'a'], ['temporary/b', 'b'], ['outside', 'o'], ['session/big', Buffer.alloc(13 * 1024 * 1024)]].map(([name, data]) => writeFile(join(directory, name), data)));
  await symlink('../outside', join(directory, 'session/link'));
  const from = root => name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  for (const [name, suite] of Object.entries(suites)) {
    const result = await suite(from(server));
    if (reference) assert.deepEqual(result, await suite(from(reference)), name);
    console.log(name);
  }
} finally { await rm(directory, { recursive: true, force: true }); }
