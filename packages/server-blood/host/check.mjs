import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createNativeHost } from './controller.mjs';

const binary = process.argv[2];
const digest = createHash('sha256').update(await readFile(binary)).digest('hex');
console.log('HOST', process.platform, process.arch, process.version, digest);
const root = await mkdtemp('/tmp/opencode/host-check-');
const profile = await mkdtemp('/tmp/opencode/oc-profile-');
const directory = `${root}/project`;
const dist = `${root}/dist`;
const events = [];
const handles = [];
const connections = new Set();
const messages = [];
const ipc = { connected: true, send(message, ack) { messages.push(message); ack(null); } };
const config = {
  directory, profile, binary, dist, ipc,
  connectDesktop(callbacks) {
    connections.add(callbacks);
    return () => connections.delete(callbacks);
  },
};
const { startWebUiServer } = createNativeHost(config);
const options = {
  host: '127.0.0.1', port: 0, attachSignals: false, exitOnShutdown: false, apiOnly: false,
  onReady: ({ port }) => events.push(['ready', port]),
  onExit: ({ pid }) => events.push(['exit', pid]),
};
async function launch(overrides) {
  const handle = await startWebUiServer({ ...options, ...overrides });
  handles.push(handle);
  return handle;
}
function gone(pid) {
  assert.ok(pid > 0);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
}
async function released(port) {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(port, '127.0.0.1', resolve);
  });
  await new Promise(resolve => socket.close(resolve));
}
async function checkPasswordErrors() {
  const unreadable = 'OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.';
  const blank = `${root}/blank`;
  await writeFile(blank, ' \t\n');
  for (const [uiPasswordFile, message] of [
    [`${root}/missing`, unreadable], [directory, unreadable], ['  ', unreadable],
    [blank, 'OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.'],
  ]) {
    await assert.rejects(launch({ uiPasswordFile }), { message });
  }
  assert.deepEqual(await readdir(profile), []);
}

async function checkCancelledConnection(port) {
  const controller = new AbortController();
  const trace = [];
  const cancelled = createNativeHost({
    ...config,
    connectDesktop() {
      controller.abort();
      return () => trace.push('disconnect');
    },
    ipc: { connected: true, send(message, ack) { trace.push(message.type); setImmediate(() => ack(null)); } },
  });
  await assert.rejects(cancelled.startWebUiServer({
    ...options, port, signal: controller.signal,
    onReady() { trace.push('ready'); },
    onExit({ pid }) { gone(pid); trace.push('exit'); },
  }), { name: 'AbortError' });
  assert.deepEqual(trace, ['disconnect', 'exit']);
  await released(port);
}

try {
  await mkdir(directory);
  await mkdir(dist);
  await checkPasswordErrors();
  await assert.rejects(launch({ host: '0.0.0.0' }), /Unsupported/);
  await assert.rejects(launch({ signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.deepEqual(events, []);
  const delivered = [];
  const desktop = {
    onDesktopNotification: payload => delivered.push(payload),
    getIsWindowFocused: () => true,
    getDesktopRuntimeConfig: () => ({ local: true }),
    desktopUpdater: { check: async () => 'checked', restart: async () => {}, install: async () => {} },
    desktopSshForward: async () => null,
  };
  const token = randomBytes(32).toString('hex');
  const first = await launch({ ...desktop, desktopClientToken: token });
  const port = first.getPort();
  assert.ok(port > 0);
  assert.deepEqual(events, [['ready', port]]);
  assert.equal(first.isReady(), false);
  assert.deepEqual(first.getOpenCodeProcessInfo(), { managed: false, pid: null });
  const [bridge] = connections;
  assert.equal(bridge.getIsWindowFocused(), true);
  assert.deepEqual(bridge.getDesktopRuntimeConfig(), { local: true });
  assert.equal(await bridge.desktopUpdater.check(), 'checked');
  assert.equal(await bridge.desktopSshForward('fixture'), null);
  bridge.onDesktopNotification({ title: 'fixture' });
  assert.deepEqual(delivered, [{ title: 'fixture' }]);
  await assert.rejects(launch({ port }), { code: 'EADDRINUSE', address: options.host, port, syscall: 'listen' });
  assert.deepEqual(messages, [{ type: 'openchamber:ready', port, unauthenticatedLan: false }]);
  assert.equal(events.length, 2);
  assert.equal(events[1][0], 'exit');
  gone(events[1][1]);
  assert.equal(connections.size, 1);
  const version = await fetch(`http://127.0.0.1:${port}/api/version`, {
    headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  assert.equal(version.status, 200);
  assert.match((await version.json()).runtime, /^(desktop|web)$/);
  const stopped = first.stop({ exitProcess: false });
  assert.equal(first.stop(), stopped);
  assert.equal((await stopped).code, 0);
  gone(first.pid);
  assert.equal(connections.size, 0);
  assert.throws(() => bridge.onDesktopNotification({}), /disconnected/);
  await released(port);
  const service = await launch({ ...desktop, port });
  assert.equal(service.getPort(), port);
  await first.stop();
  process.kill(service.pid, 0);
  assert.deepEqual(events.slice(2), [['exit', first.pid], ['ready', port]]);
  await service.stop();
  gone(service.pid);
  const abort = new AbortController();
  const cli = await launch({ apiOnly: true, signal: abort.signal });
  abort.abort();
  await cli.closed;
  gone(cli.pid);
  assert.equal(events.filter(([kind]) => kind === 'exit').length, 4);
  await assert.rejects(launch({ port, onReady() { throw new Error('Rejected by caller'); } }), /Rejected by caller/);
  gone(events.at(-1)[1]);
  await released(port);
  assert.equal(connections.size, 0);
  ipc.connected = false;
  await assert.rejects(launch({ port }), /IPC channel disconnected/);
  gone(events.at(-1)[1]);
  await released(port);
  ipc.connected = true;
  const pending = new AbortController();
  await assert.rejects(launch({ port, signal: pending.signal, onReady() {
    pending.abort();
    return new Promise(() => {});
  } }), { name: 'AbortError' });
  gone(events.at(-1)[1]);
  await released(port);
  const unexpected = await launch({ port });
  process.kill(unexpected.pid, 'SIGKILL');
  const exit = await unexpected.closed;
  assert.equal(exit.signal, 'SIGKILL');
  assert.equal(exit.stopping, false);
  await unexpected.stop();
  assert.equal(connections.size, 0);
  await released(port);
  const missing = createNativeHost({ ...config, binary: `${root}/missing` });
  await assert.rejects(missing.startWebUiServer(options), { code: 'ENOENT' });
  await checkCancelledConnection(port);
  console.log('HOST passed: ready, callbacks, bind refusal, ownership, stop, relaunch, cancellation, rollback');
} finally {
  await Promise.allSettled(handles.map(handle => handle.stop()));
  await rm(profile, { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
}
