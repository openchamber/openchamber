import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { posix, resolve, win32, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const server = resolve(process.argv[2]);
const need = createRequire(resolve(process.argv[3] ?? server, 'index.js'));
const express = need('express');
const { WebSocket, WebSocketServer } = need('ws');
const load = name => import(pathToFileURL(join(server, 'lib', `${name}.js`)).href);
const seen = {};
const listeners = [];
const listen = async (handler, attach) => {
  const listener = http.createServer(handler);
  attach?.(listener);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  listeners.push(listener);
  return `http://127.0.0.1:${listener.address().port}`;
};
const output = [];
for (const level of ['log', 'warn', 'error']) console[level] = (...args) => output.push([level, ...args.map(item => item instanceof Error ? item.message : item instanceof Promise ? 'promise' : item)]);
const printed = () => output.splice(0);

const gate = await load('server-frame/api-auth-gate');
const id = 'A_b-0123456789abcdefgh';
assert.equal(id.length, 22);
const paths = [
  '/api/notifications/emit', '/api/notifications/emit/', `/api/hooks/${id}`, `/api/hooks/${id}/`, `/api/hooks/${id}x`, `/api/hooks/${id.slice(1)}.`,
  '/api/system/free-port', '/api/system/free-port/', '/API/System/Free-Port', '/api/system/free-port//', '/api/git/repository-credential',
  '/api/guests/a-1/oauth/callback', '/api/guests/1a/oauth/callback', '/api/guests/A/oauth/callback', '/api/guests/a/oauth/callback/', '/api/guests//oauth/callback',
  '/api/tracker/ext-a/oauth/callback', '/api/tracker/ext-/oauth/callback', '/api/tracker/ext--a/oauth/callback', '/api/tracker/linear/oauth/callback',
  '/api/mcp/oauth/a/callback', '/api/mcp/oauth/a_b-c/callback', '/api/mcp/oauth/-a/callback', '/api/mcp/oauth/a_/callback', '/api/mcp/oauth/A/callback', '/api/mcp/oauth/9/callback',
  '/api/fs/preview/t/a', '/api/fs/preview/t/', '/api/fs/preview/t//', '/api/fs/preview//a', '/api/fs/preview/t/a/b', '/api/fs/preview/t',
  '/api/guest-files/t/a', '/api/guest-files/t/', '/api/guest-files//a', '/api/guest-files/t/a/b/', '/api/event', '/api/Event//', '/api/global/event', '/api/openchamber/events', '/api/notifications/stream',
  '/api/events', '/', '', '//', '/api',
];
seen.gate = [];
for (const path of paths) {
  for (const method of ['GET', 'HEAD', 'POST', undefined]) {
    const row = [method ?? null, path];
    for (const originalUrl of [path, `${path}?a=/b`]) {
      const req = Object.assign(new EventEmitter(), { method, originalUrl, path, baseUrl: '', headers: {}, socket: {} });
      row.push(gate.isInboundWebhookRequest(req), gate.isRouteGatedApiRequest(req));
      for (const scope of ['local', 'tunnel', 'unknown-public']) {
        const called = [];
        const next = cause => called.push(cause === undefined ? 'next' : 'cause');
        const admitted = { requireTunnelSession: (...args) => { called.push('tunnel'); args[2](); }, requireAuth: (...args) => { called.push('ui'); args[2](new Error('x')); args[2](); } };
        const res = new EventEmitter();
        await gate.createApiAuthGate({ tunnelAuthController: { classifyRequestScope: () => scope, ...admitted }, uiAuthController: admitted })(req, res, next);
        row.push(called.join(), res.listenerCount('close'));
      }
    }
    seen.gate.push(row.join(' '));
  }
}
const mounted = [];
await gate.createApiAuthGate({ tunnelAuthController: { classifyRequestScope: () => 'local' }, uiAuthController: { requireAuth: () => mounted.push('asked') } })(
  { method: 'GET', baseUrl: '/api', path: '/fs/preview/a/b', originalUrl: undefined }, {}, () => mounted.push('open'));
seen.mounted = mounted;

const { registerCommonRequestMiddleware } = await load('server-frame/common-request-middleware');
const limits = [];
const app = express();
const factory = Object.assign(() => app, { json: options => (_req, _res, next) => { limits.push(options.limit); next(); }, urlencoded: options => (_req, _res, next) => { limits.push(options); next(); } });
registerCommonRequestMiddleware(app, { express: factory, verboseRequestLogs: true, skipBodyParsing: req => req.path === '/skip', authenticateBearerToken: async token => ({ ok: token === 'good' }) });
app.use((req, res) => res.json({ passed: req.path }));
const origin = await listen(app);
const call = (path, headers = {}, method = 'POST') => new Promise((done, fail) => {
  const req = http.request(`${origin}${path}`, { method, headers, agent: false }, async res => {
    let body = '';
    for await (const chunk of res) body += chunk;
    done([res.statusCode, body, limits.splice(0)]);
  });
  req.on('error', fail);
  req.end();
});
seen.bodies = [];
for (const path of [
  '/', '/skip', `/api/hooks/${id}`, '/api', '/apix', '/api/other', '/api/config/themes', '/api/config/themes/a', '/api/config/themesx', '/api/behavior/a', '/api/source-control/x',
  '/api/config/agents/a', '/api/config/skills', '/api/config/compaction', '/api/config/compaction/x', '/api/config/video-model', '/api/config/model-visibility',
  '/api/config/provider-account-switch/a', '/api/config/provider-account-switch/', '/api/config/provider-icon/a/b', '/api/config/provider-icon/a', '/api/openchamber/directory', '/api/openchamber/directory/x',
  '/api/openchamber/tunnel/x', '/api/openchamber/spaces', '/api/openchamber/x', '/api/tts', '/api/text', '/api/goals/a', '/api/projects', '/api/session-folders', '/api/session', '/api/fsx', '/api/voice/a', '/api/providers', '/api/gitx', '/auth/session',
]) seen.bodies.push([path, ...await call(path)]);
seen.origins = [];
for (const headers of [
  { origin: 'http://evil' }, { origin: 'null' }, { host: 'My.Host:9', origin: 'http://my.host:9' }, { host: 'my.host', origin: 'https://my.host' }, { host: 'my.host', origin: 'https://MY.host' },
  { 'x-forwarded-host': ' Front.example , b', origin: 'https://front.example' }, { 'x-forwarded-host': ' , b', host: 'h', origin: 'http://h' }, { 'x-forwarded-host': 'x', host: 'h', origin: 'http://h' },
  { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'cross-site', authorization: 'Bearer good' }, { origin: 'http://evil', authorization: 'Bearer bad' },
  { origin: 'capacitor://localhost' }, { origin: 'http://localhost:5173' },
]) for (const method of ['POST', 'GET', 'DELETE']) seen.origins.push([headers, method, (await call('/x', headers, method)).slice(0, 2)]);
assert(printed().every(([level, line]) => level === 'log' && /^\d{4}-.+Z - (POST|GET|DELETE) \//.test(line)));

const { createServerUtilsRuntime } = await load('server-frame/server-utils-runtime');
seen.paths = [];
for (const [platform, env, login] of [
  ['win32', { Path: 'C:\\a;C:\\b', userprofile: 'D:\\me', AppData: 'D:\\roam', 'ProgramFiles(x86)': 'C:\\x86', BUN_INSTALL: 'C:\\bun', SCOOP: 'C:\\scoop', PNPM_HOME: ' C:\\pnpm ' }, 'C:\\c'],
  ['win32', { PATH: '', VOLTA_HOME: 'C:\\volta', SCOOP_GLOBAL: 'C:\\sg', ProgramData: 'E:\\data', ProgramFiles: 'E:\\programs' }, null],
  ['win32', {}, null], ['linux', { PATH: '/usr/bin:/home/me/.bun/bin' }, '/login:/usr/bin'], ['linux', { PATH: '/usr/bin' }, '/login:/usr/bin'], ['linux', { path: '/lower' }, null], ['linux', undefined, null],
]) {
  const asked = [];
  const runtime = createServerUtilsRuntime({
    fs: { existsSync(path) { asked.push(path); if (path.includes('Volta')) throw new Error('denied'); return !path.includes('Yarn'); } },
    os: { homedir: () => platform === 'win32' ? 'C:\\Users\\me' : '/home/me' }, path: platform === 'win32' ? win32 : posix, process: { platform, env }, getLoginShellPath: () => login,
  });
  seen.paths.push([runtime.buildAugmentedPath(), runtime.buildManagedOpenCodePath(), asked]);
}
let port = null;
const moves = [];
const ports = createServerUtilsRuntime({
  fs: {}, os: {}, path: {}, process: {}, getOpenCodePort: () => port, setOpenCodePortState: value => { port = value; moves.push(value); }, syncToHmrState: () => moves.push('sync'),
  markOpenCodeNotReady: () => moves.push('not ready'), setOpenCodeNotReadySince: at => { assert(Date.now() - at < 5000); moves.push('since'); }, clearLastOpenCodeError: () => moves.push('clear'),
});
await assert.rejects(ports.waitForOpenCodePort(60), { message: 'Timed out waiting for OpenCode port' });
for (const value of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 41.9, 41, 42]) { ports.setOpenCodePort(value); moves.push('|'); }
seen.ports = [moves, await ports.waitForOpenCodePort(), printed()];
port = null;
setTimeout(() => { port = 7; }, 60);
assert.equal(await ports.waitForOpenCodePort(), 7);

const { createServerStartupRuntime } = await load('server-frame/server-startup-runtime');
seen.startup = [];
const modes = { TUNNEL_MODE_QUICK: 'quick', TUNNEL_MODE_MANAGED_LOCAL: 'local', TUNNEL_MODE_MANAGED_REMOTE: 'remote' };
const begin = async (request, extra = {}, start = async () => ({ publicUrl: 'https://t.example/', mode: 'quick' })) => {
  const listener = http.createServer();
  const events = [];
  const runtime = createServerStartupRuntime({
    ...modes, process: extra.process ?? {}, server: listener, crypto: { randomUUID: () => 'uuid' },
    startTunnelWithNormalizedRequest: async value => { events.push(['start', value]); return start(); },
    tunnelAuthController: { setActiveTunnel: value => events.push(['active', value]), issueBootstrapToken: value => { events.push(['issue', value]); return { token: 'a b/c' }; } },
    readSettingsFromDiskMigrated: async () => extra.settings, normalizeTunnelBootstrapTtlMs: value => { events.push(['ttl', value]); return 5; },
  });
  let result;
  try {
    result = await runtime.startListeningAndMaybeTunnel({ port: 0, bindHost: extra.host ?? '127.0.0.1', unauthenticatedLan: extra.lan ?? false, startupTunnelRequest: request, onTunnelReady: extra.quiet ? null : (...args) => events.push(['ready', ...args]) });
    assert.deepEqual(result, { activePort: listener.address().port });
    result = 'listening';
  } catch (error) {
    result = [error.name, error.message, error.code];
  }
  const text = JSON.stringify([result, events, printed()]).replaceAll(String(listener.address()?.port), 'PORT');
  assert.equal(listener.listenerCount('error'), 0);
  if (listener.listening) { listener.close(); await once(listener, 'close'); }
  seen.startup.push(JSON.parse(text));
};
for (const host of ['127.0.0.1', '0.0.0.0', '::', '::1']) await begin(null, { host, lan: host === '::' });
const wanted = { provider: 'p', mode: 'quick', intent: 'i', hostname: 'h', token: 't', configPath: 'c', ignored: 1 };
for (const mode of ['quick', 'local', 'remote', 'odd']) await begin({ ...wanted, mode }, { settings: { tunnelBootstrapTtlMs: mode === 'local' ? null : 9 } });
await begin(wanted, { quiet: true });
await begin(wanted, {}, async () => ({ publicUrl: null, mode: 'quick' }));
await begin(wanted, { quiet: true }, async () => ({ publicUrl: '', mode: 'quick' }));
await begin(wanted, {}, async () => { throw new Error('no tunnel'); });
await begin(wanted, {}, async () => { throw null; });
await begin(null, { process: { connected: false, send() {} } });
await begin(null, { process: { connected: true, send(_message, done) { done(new Error('gone')); } } });
await begin(null, { process: { connected: true, send() { throw new Error('thrown'); } } });
await begin(null, { process: { connected: true, send(message, done) { assert.equal(this.connected, true); assert.equal(message.type, 'openchamber:ready'); done(null); } } });
const signals = new EventEmitter();
let stops = 0;
let attached = false;
const handlers = createServerStartupRuntime({ process: signals, gracefulShutdown: async () => { stops++; }, getSignalsAttached: () => attached, setSignalsAttached: value => { attached = value; }, syncToHmrState() {} });
handlers.attachProcessHandlers({ attachSignals: true });
handlers.attachProcessHandlers({ attachSignals: true });
for (const signal of ['SIGTERM', 'SIGINT', 'SIGQUIT', 'SIGHUP', 'SIGUSR2']) { assert.equal(signals.listenerCount(signal), 1); signals.emit(signal); }
const storm = [stops];
const clock = Date.now;
let now = 1_000_000;
Date.now = () => now;
for (let i = 0; i < 12; i++) { signals.emit('uncaughtException', new Error(`e${i}`)); storm.push(stops); }
now += 60_001;
signals.emit('uncaughtException', new Error('late'));
Date.now = clock;
signals.emit('unhandledRejection', 'why', Promise.resolve());
seen.storm = [storm, stops, printed()];

const { createGracefulShutdownRuntime } = await load('server-frame/shutdown-runtime');
const trace = [];
const step = name => () => { trace.push(name); if (name === 'relay') throw new Error('ignored'); if (name === 'dictation') return Promise.reject(new Error('ignored')); return undefined; };
const names = ['sessionAssistRuntime', 'sessionWorkRuntime', 'sessionGoalRuntime', 'contextObligatoryRuntime', 'sessionWarmingRuntime', 'sessionTodosRuntime', 'usageHistoryRuntime', 'openChamberAccountRuntime', 'autoReviewRuntime', 'prWatchRuntime', 'extensionWaitsRuntime', 'laterPagesRuntime', 'sessionLead', 'mergeFollowRuntime', 'messageQueueRuntime', 'dispatchResultsRuntime', 'messageSearchRuntime', 'scheduledTasksRuntime', 'extensionServiceLifetime', 'extensionSessionEvents', 'openCodeWatcherRuntime', 'chatDirectoryCleanupRuntime'];
const stopping = (overrides = {}) => createGracefulShutdownRuntime({
  ...Object.fromEntries(names.map(name => [name, { stop: step(name) }])), process: { exit: code => trace.push(['exit', code]) }, shutdownTimeoutMs: 1000, getExitOnShutdown: () => true,
  getIsShuttingDown: () => false, setIsShuttingDown: value => trace.push(['shutting', value]), syncToHmrState: step('sync'), sessionRuntime: { dispose: step('sessions') }, workflowRuntime: { shutdown: step('workflows') },
  getHealthCheckInterval: () => 5, clearHealthCheckInterval: value => trace.push(['health', value]), getTerminalRuntime: () => ({ shutdown: limit => { trace.push(['terminal', limit > 15_000 && limit <= 20_500]); } }), setTerminalRuntime: value => trace.push(['set terminal', value]),
  getMessageStreamRuntime: () => ({ close: step('stream') }), setMessageStreamRuntime: value => trace.push(['set stream', value]), shouldSkipOpenCodeStop: () => false, getOpenCodePort: () => 9, getOpenCodeProcess: () => ({ close() { throw new Error('close'); } }),
  setOpenCodeProcess: value => trace.push(['set process', value]), waitForPortRelease: async (...args) => { trace.push(['release', ...args]); return false; }, getServer: () => null, getUiAuthController: () => ({ dispose: step('auth') }), setUiAuthController: value => trace.push(['set auth', value]),
  getActiveTunnelController: () => ({ stop: step('tunnel') }), setActiveTunnelController: value => trace.push(['set tunnel', value]), tunnelAuthController: { clearActiveTunnel: step('clear tunnel') }, beginGuestServiceShutdown: step('guests begin'), stopAllGuestServices: step('guests'),
  getGuestSurfaceRuntime: () => ({ stop: step('surface') }), getRealtimeProxyRuntime: () => ({ stop: step('proxy') }), getDictationRuntime: () => ({ stop: step('dictation') }), getRelayService: () => ({ stop: step('relay') }), getServerAccount: () => ({ dispose: step('account') }), getRelayReconcileTimer: () => null,
  getSpacesHost: () => ({ close: step('spaces') }), stopAccountSync: step('sync account'), stopFolderWatches: step('watches'), stopExecCommands: step('commands'), ...overrides,
});
seen.shutdown = [];
const first = stopping();
const running = first.gracefulShutdown();
assert.equal(first.gracefulShutdown({ exitProcess: false }), running);
assert.equal(await running, undefined);
seen.shutdown.push(trace.splice(0), printed());
await stopping({ getIsShuttingDown: () => true }).gracefulShutdown();
seen.shutdown.push(trace.splice(0), printed());
await stopping({ shouldSkipOpenCodeStop: () => true, getServer: () => ({ close() {} }), getHealthCheckInterval: () => null }).gracefulShutdown({ exitProcess: false });
seen.shutdown.push(trace.splice(0), printed());

const proxy = await load('realtime-proxy');
seen.urls = [proxy.buildRealtimeProxySseUrl('http://a:1', 'https://b/c?d=e&f'), proxy.buildRealtimeProxyWsUrl('https://a', 'wss://b/c'), proxy.buildRealtimeProxyWsUrl('http://a:1/x', 'ws://b')];
const asked = [];
const far = await listen((req, res) => {
  asked.push([req.url, req.headers['x-proxy'], req.headers.accept, req.headers['last-event-id'], req.headers.authorization]);
  if (req.url.includes('fail')) { res.writeHead(503).end(); return; }
  if (req.url.includes('plain')) { res.end('data: plain\n\n'); return; }
  res.writeHead(200, { 'content-type': 'text/event-stream; x=y', 'cache-control': 'no-store', 'x-hidden': '1' });
  res.write('data: 1\n\n');
  res.end('data: 2\n\n');
}, listener => {
  const sockets = new WebSocketServer({ server: listener });
  sockets.on('connection', (socket, req) => {
    asked.push([req.url, req.headers['x-proxy']]);
    socket.on('message', (data, binary) => { if (String(data) === 'bye') socket.close(4001, 'done'); else socket.send(data, { binary }); });
  });
});
let config = { apiBaseUrl: ` ${far}/// `, requestHeaders: { ' X-Proxy ': ' secret ', Authorization: 'no', 'bad:name': 'x', empty: ' ', 'x-lines': 'a\nb', number: 5 } };
let token = 'token';
let allowed = async () => true;
let attachment;
const front = express();
const near = await listen(front, listener => {
  attachment = proxy.attachRealtimeProxy({ app: front, server: listener, getDesktopRuntimeConfig: () => config, getUiAuthController: () => ({ ensureSessionToken: async (_req, res) => { res.setHeader('x-session', '1'); return token; } }), isRequestOriginAllowed: req => allowed(req) });
});
const stream = async (target, headers) => {
  const response = await fetch(proxy.buildRealtimeProxySseUrl(near, target), { headers });
  return [target.replace(far, 'FAR'), response.status, response.headers.get('content-type'), response.headers.get('cache-control'), await response.text()];
};
seen.sse = [];
for (const target of ['/api/event', '/api/global/event?a=1', '/api/openchamber/events', '/api/notifications/stream', '/api/event?plain', '/api/event?fail', '/api/event/', '/api/other', '/api/event/ws']) seen.sse.push(await stream(`${far}${target}`, { accept: 'text/event-stream', 'last-event-id': ' 7 ' }));
for (const target of ['http://127.0.0.1:1/api/event', 'not a url', '', far.replace('http', 'ws') + '/api/event']) seen.sse.push(await stream(target));
const good = config;
for (const changed of [null, {}, { ...good, requestHeaders: {} }, { ...good, requestHeaders: { Authorization: 'x' } }, { ...good, requestHeaders: null }, { ...good, requestHeaders: ['x'] }, { ...good, apiBaseUrl: 'nope' }, { ...good, apiBaseUrl: 5 }]) { config = changed; seen.sse.push(await stream(`${far}/api/event`)); }
config = good;
allowed = () => { throw new Error('origin'); };
seen.sse.push(await stream(`${far}/api/event`));
token = null;
seen.sse.push(await stream(`${far}/api/event`));
const socket = async (target, messages = []) => {
  const client = new WebSocket(proxy.buildRealtimeProxyWsUrl(near, target.replace(/^http/, 'ws')));
  const got = [];
  client.on('message', (data, binary) => { got.push([String(data), binary]); if (got.length === messages.length) client.send('bye'); });
  client.on('open', () => { for (const message of messages) client.send(message); });
  return new Promise(done => {
    client.on('unexpected-response', (_req, res) => { got.push(res.statusCode); client.terminate(); });
    client.on('error', () => {});
    client.on('close', (code, reason) => done([target.replace(far, 'FAR'), got, code, String(reason)]));
  });
};
seen.ws = [await socket(`${far}/api/event/ws`)];
token = 'token';
seen.ws.push(await socket(`${far}/api/event/ws`));
allowed = async () => true;
const space = '0123456789ab';
for (const path of ['/api/event/ws?x=1', '/api/global/event/ws', '/api/terminal/ws', '/api/dictation/ws', `/api/spaces/${space}/terminal/ws`, `/api/spaces/${space}/event/ws`, `/api/spaces/${space}/global/event/ws`, '/api/guests/a-1/surface/ws']) seen.ws.push(await socket(`${far}${path}`, ['text', Buffer.from('bytes')]));
for (const path of ['/api/event', `/api/spaces/${space}0/event/ws`, `/api/spaces/${space.toUpperCase()}/event/ws`, `/api/spaces/${space}/other/ws`, `/api/spaces/${space}/global/x/ws`, '/api/guests/1a/surface/ws', '/api/guests/a/surface/ws/']) seen.ws.push(await socket(`${far}${path}`));
config = { ...good, apiBaseUrl: 'http://127.0.0.1:1' };
seen.ws.push(await socket('http://127.0.0.1:1/api/event/ws'));
config = good;
seen.asked = asked;
attachment.stop();
assert.equal(listeners.at(-1).listenerCount('upgrade'), 0);
assert.deepEqual(Object.keys(proxy.attachRealtimeProxy({ app: null, server: null, getDesktopRuntimeConfig: null })), ['stop']);
for (const listener of listeners) { listener.closeAllConnections(); listener.close(); }
process.stdout.write(`${JSON.stringify(seen, null, 1).replaceAll(far.slice(7), 'FAR')}\n`);
process.exit(0);
