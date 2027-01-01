import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { get, Server, createServer } from 'node:http';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '@openchamber/web';
import { startWebUiServer } from '@openchamber/web/server/index.js';
import { createDesktopLocalClientToken } from '@openchamber/web/server/lib/client-auth/desktop-local-token.js';
import { compareVersions } from '@openchamber/web/server/lib/version-order.js';

assert.equal(startWebUiServer, api.startWebUiServer);
assert.equal(compareVersions('2.11.3', '2.11.2'), 1);
const home = process.env.HOME;
const windows = process.platform === 'win32';
const observed = new Set();
async function snapshot() {
  if (windows) {
    const ps = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const rows = execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $all = Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID }
      $owners = @(${[process.pid, ...observed].join(',')})
      for ($i = 0; $i -lt $owners.Count; $i++) {
        $owners += @($all | Where-Object { $_.ParentProcessId -eq $owners[$i] -and $_.ProcessId -notin $owners } | Select-Object -ExpandProperty ProcessId)
      }
      $children = @($all | Where-Object { $_.ProcessId -in $owners -and $_.ProcessId -ne ${process.pid} } | Select-Object -ExpandProperty ProcessId)
      $ports = @(Get-NetTCPConnection | Where-Object { $_.State -eq 'Listen' -and $_.OwningProcess -in $owners } | Select-Object -ExpandProperty LocalPort)
      @{ children = $children; ports = $ports } | ConvertTo-Json -Compress
    `], { encoding: 'utf8', timeout: 20000, windowsHide: true });
    const result = JSON.parse(rows);
    for (const pid of result.children) observed.add(pid);
    return result;
  }
  const tcp = await Promise.all(['tcp', 'tcp6'].map(name => readFile(`/proc/net/${name}`, 'utf8')));
  const ports = tcp.flatMap(table => table.trim().split('\n').slice(1))
    .map(line => line.trim().split(/\s+/)).filter(row => row[3] === '0A')
    .map(row => Number.parseInt(row[1].split(':')[1], 16));
  return { ports };
}
async function checkRunning(handle) {
  const { ports, children } = await snapshot();
  if (windows) assert(children.length >= 3, 'Expected the Windows launcher, Blood and Core');
  const known = [handle.getPort(), handle.getOpenCodePort()];
  for (const port of known) assert(ports.includes(port), `Nothing listens on ${port}`);
  // The server opens listeners of its own for extensions and machines. They answer nobody without a key.
  for (const port of ports.filter(port => !known.includes(port))) {
    const refused = await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' }, signal: AbortSignal.timeout(5000) });
    assert.equal(refused.status, 401, `Listener ${port} answers without a key`);
  }
  console.log('TCP listeners: Node and managed Core', ports);
}
async function checkStopped() {
  const { ports, children } = await snapshot();
  assert.deepEqual(ports, []);
  if (windows) assert.deepEqual(children, []);
  observed.clear();
}
assert.equal(process.env.OC_EMBEDDED_TEST_HOME, home);
const project = join(home, 'project');
await mkdir(project, { mode: 0o700 });
process.chdir(project);
const password = randomBytes(32).toString('hex');
const desktopClientToken = createDesktopLocalClientToken();
const args = api.parseArgs(['--port=0', '--host', '127.0.0.1', '--ui-password', password]);
assert.equal(args.port, 0);
assert.equal(args.uiPassword, password);
const occupied = createServer().listen(0, '127.0.0.1');
await once(occupied, 'listening');
try {
  await assert.rejects(startWebUiServer({ port: occupied.address().port }), { code: 'EADDRINUSE' });
} finally {
  await new Promise(resolve => occupied.close(resolve));
}
if (!windows) {
  const shared = join(home, 'shared');
  await mkdir(shared);
  await chmod(shared, 0o775);
  const previous = process.env.OPENCHAMBER_DATA_DIR;
  process.env.OPENCHAMBER_DATA_DIR = join(shared, 'profile');
  try {
    await assert.rejects(startWebUiServer(args), error =>
      error.message.includes(shared) && error.message.includes('write access') && !error.message.includes(password));
    assert.equal((await stat(shared)).mode & 0o777, 0o775);
    await assert.rejects(stat(process.env.OPENCHAMBER_DATA_DIR), { code: 'ENOENT' });
  } finally {
    if (previous === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
    else process.env.OPENCHAMBER_DATA_DIR = previous;
  }
}
const registry = fileURLToPath(import.meta.resolve('@openchamber/web/server/built-in-extensions/registry.json'));
const builtInExtensionsDir = join(home, 'resources');
await mkdir(builtInExtensionsDir);
await writeFile(join(builtInExtensionsDir, 'registry.json'), '{}');
await assert.rejects(startWebUiServer({ ...args, builtInExtensionsDir }));
const ordinary = await startWebUiServer(args);
const ready = async (server) => {
  for (let i = 0; i < 300 && !server.isReady(); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  return server.isReady();
};
try {
  assert(await ready(ordinary));
  const url = `http://127.0.0.1:${ordinary.getPort()}`;
  assert.match((await (await fetch(`${url}/health`)).json()).runtime, /^(desktop|web)$/);
  assert.equal((await fetch(`${url}/api/config/settings`)).status, 401);
  await checkRunning(ordinary);
} finally {
  await ordinary.stop();
}
await checkStopped();
console.log('Ordinary launch without host callbacks passed');
await writeFile(join(builtInExtensionsDir, 'registry.json'), await readFile(registry));
let installResult = { available: false };
let restarts = 0;
const desktopUpdater = {
  async check() { return { available: true, version: '3.0.0' }; },
  async install() { return installResult; },
  async restart() { restarts++; throw new Error('test restart failure'); },
};
const forwarded = [];
let forwardPort = null;
const handle = await api.startWebUiServer({ ...args, desktopClientToken, attachSignals: false, exitOnShutdown: false,
  builtInExtensionsDir, desktopUpdater, desktopSshForward: async id => { forwarded.push(id); return forwardPort; } });
const port = handle.getPort();
const origin = `http://127.0.0.1:${port}`;
const headers = { authorization: `Bearer ${desktopClientToken}` };
const signal = AbortSignal.timeout(windows ? 120000 : 60000);
const read = (path, fields = headers) => fetch(origin + path, { headers: fields, signal });
async function checkChats(server, token, root) {
  const site = `http://127.0.0.1:${server.getPort()}`;
  const auth = { authorization: `Bearer ${token}` };
  assert.equal((await fetch(`${site}/api/fs/home`, { signal })).status, 401);
  const locations = await fetch(`${site}/api/fs/home`, { headers: auth, signal });
  assert.equal(locations.status, 200);
  const { chatsRoot, canonicalChatsRoot } = await locations.json();
  assert.equal(normalize(chatsRoot), root);
  assert.equal(normalize(canonicalChatsRoot), root);
  const directory = `${chatsRoot}/2026-12-30/session-embedded`;
  const created = await fetch(`${site}/api/fs/mkdir`, {
    method: 'POST', signal, headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ path: directory }),
  });
  assert.equal(created.status, 200);
  assert.equal(normalize((await created.json()).path), normalize(directory));
  const file = `/api/fs/read?path=${encodeURIComponent(`${directory}/marker`)}`;
  await writeFile(join(directory, 'marker'), root);
  const opened = await fetch(site + file, { headers: auth, signal });
  assert.equal(opened.status, 200);
  assert.equal(await opened.text(), root);
  console.log('Embedded Chats created and read:', root);
  return file;
}
try {
  assert(handle.httpServer instanceof Server);
  assert.equal(handle.httpServer.address().address, '127.0.0.1');
  assert.equal(handle.httpServer.address().port, port);
  assert(await ready(handle));
  assert(await handle.getManagedOpenCodePreflight());
  const core = handle.getOpenCodePort();
  assert(core && core !== port);
  await checkRunning(handle);
  handle.expressApp.use((_req, res, next) => { res.set('X-Embedded-Test', 'middleware'); next(); });
  handle.expressApp.get('/consumer', (_req, res) => res.json({ embedded: true }));
  assert.deepEqual(await (await read('/consumer')).json(), { embedded: true });
  api.setupProxy(handle.expressApp);
  const health = await read('/health', {});
  assert.equal(health.headers.get('x-embedded-test'), 'middleware');
  assert.match((await health.json()).runtime, /^(desktop|web)$/);
  assert.equal((await read('/', {})).status, 200);
  assert.equal((await read('/api/config/settings', {})).status, 401);
  assert.equal((await read('/api/config/settings', { ...headers, origin: 'https://other.invalid' })).status, 403);
  assert.equal((await read('/api/config/settings')).status, 200);
  assert.equal((await read('/api/dictation/status', {})).status, 401);
  assert.equal((await read('/api/dictation/status')).status, 200);
  await checkChats(handle, desktopClientToken, join(home, '.config/openchamber/chats'));
  assert.equal((await read('/api/guests')).status, 200);
  const check = '/api/openchamber/update-check?appType=web';
  const install = () => fetch(`${origin}/api/openchamber/update-install`, {
    method: 'POST', signal, body: '{}', headers: { ...headers, 'content-type': 'application/json' },
  });
  assert.equal((await read(check, {})).status, 401);
  assert.equal((await (await read(check)).json()).updateOwner, 'electron-updater');
  assert.equal((await install()).status, 400);
  installResult = { available: true, installBlocked: 'desktop-host' };
  assert.equal((await install()).status, 409);
  assert.equal(restarts, 0);
  installResult = { available: true, version: '3.0.0' };
  const installed = await install();
  assert.equal(installed.headers.has('x-openchamber-embedded-restart'), false);
  assert.equal((await installed.json()).version, '3.0.0');
  const status = await read(`${check}&updateStatus=true`);
  assert.equal((await status.json()).code, 'DESKTOP_UPDATE_RESTART_FAILED');
  assert.equal(restarts, 1);
  const nodes = join(home, '.config/openchamber/nodes');
  await mkdir(nodes, { recursive: true, mode: 0o700 });
  const id = '0123456789ab';
  const machine = { id, name: 'test', serverId: 'other', clientId: 'client', source: 'manual', auto: true,
    addedAt: 'today', lastSeenAt: null, last: null, routes: [{ kind: 'forward', hostId: 'test-ssh' }], satellite: [] };
  await writeFile(join(nodes, 'nodes.json'), JSON.stringify({ version: 1, nodes: [machine] }), { mode: 0o600 });
  await writeFile(join(nodes, 'credentials.json'), JSON.stringify({ [id]: {
    token: `oc_client_${randomBytes(32).toString('base64url')}`,
  } }), { mode: 0o600 });
  // The list answers at once and a machine's state follows.
  const machineState = async (done) => {
    for (let i = 0; i < 100; i += 1) {
      const node = (await (await read('/api/openchamber/nodes')).json()).nodes[0];
      if (done(node) || i === 99) return node;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  };
  assert.equal((await machineState(node => node.reach !== 'checking')).errorCode, 'ssh_not_connected');
  assert.equal(forwarded[0], 'test-ssh');
  {
    const peerApi = await import(`${import.meta.resolve('@openchamber/web')}?peer`);
    const peerToken = createDesktopLocalClientToken();
    const relocated = join(home, 'Мої розмови');
    process.env.OPENCHAMBER_CHATS_DIR = `  ${relocated}  `;
    process.env.OPENCHAMBER_DATA_DIR = join(home, 'peer');
    const peer = await peerApi.startWebUiServer({ ...args, desktopClientToken: peerToken,
      desktopSshForward: async () => null, attachSignals: false });
    delete process.env.OPENCHAMBER_DATA_DIR;
    delete process.env.OPENCHAMBER_CHATS_DIR;
    try {
      if (windows) await snapshot();
      const peerMarker = await checkChats(peer, peerToken, relocated);
      assert.equal((await read(peerMarker)).status, 400);
      assert.equal((await read('/api/config/settings')).status, 200);
      assert.equal((await read('/api/config/settings', { authorization: `Bearer ${peerToken}` })).status, 401);
      forwardPort = peer.getPort();
      const { serverId: hubServerId } = await (await read('/health')).json();
      const issued = await fetch(`http://127.0.0.1:${forwardPort}/api/client-auth/clients`, {
        method: 'POST', signal, headers: { authorization: `Bearer ${peerToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ clientKind: 'hub', label: 'peer', hubServerId }),
      });
      assert.equal(issued.status, 201);
      const grant = await issued.json();
      machine.serverId = grant.serverId;
      machine.clientId = grant.client.id;
      await writeFile(join(nodes, 'nodes.json'), JSON.stringify({ version: 1, nodes: [machine] }));
      await writeFile(join(nodes, 'credentials.json'), JSON.stringify({ [id]: { token: grant.token } }));
      const online = await machineState(node => node.reach === 'online');
      assert.equal(online.reach, 'online', online.errorCode);
      assert.equal(online.route, 'ssh');
      console.log('Authenticated remote machine online via SSH forward');
    } finally {
      forwardPort = null;
      await peer.stop();
    }
  }
  console.log('External registry, desktop updates, restart failure and SSH host passed');
  const login = await fetch(`${origin}/auth/session`, {
    method: 'POST', signal, body: JSON.stringify({ password }),
    headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert(cookie?.startsWith(`oc_ui_session_${port}=`));
  assert.equal((await read('/api/config/settings', { cookie, 'sec-fetch-site': 'same-origin' })).status, 200);
  const file = join(home, 'outside.txt');
  await writeFile(file, 'external consumer');
  const grant = await handle.mintOutsideFileGrant(file, ['read', 'stat', 'raw']);
  const query = '?' + new URLSearchParams({ path: file, allowOutsideWorkspace: 'true', outsideFileGrant: grant.outsideFileGrant });
  assert.equal(await (await read(`/api/fs/read${query}`)).text(), 'external consumer');
  assert.equal((await (await read(`/api/fs/stat${query}`)).json()).size, 17);
  assert.equal(await (await read(`/api/fs/raw${query}`)).text(), 'external consumer');
  // The host tells the server about a granted file in this header. From outside it must mean nothing.
  const other = join(home, 'other.txt');
  await writeFile(other, 'another file');
  assert.equal(await (await read(`/api/fs/read${query}`, {
    ...headers, 'x-openchamber-embedded-file': Buffer.from(other).toString('hex'),
  })).text(), 'external consumer');
  console.log('Express, host authentication and scoped grants passed');
  const stream = await read('/api/event', { cookie, 'sec-fetch-site': 'same-origin' });
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.getReader();
  const chunk = await reader.read();
  assert(!chunk.done && chunk.value.length > 0);
  const ws = get(`${origin}/api/global/event/ws`, { headers: {
    ...headers, origin, Connection: 'Upgrade', Upgrade: 'websocket',
    'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
  }, signal });
  ws.on('response', res => ws.destroy(new Error(`WebSocket refused: ${res.statusCode}`)));
  const [response, peer, head] = await once(ws, 'upgrade', { signal });
  assert.equal(response.statusCode, 101);
  const frame = head.length ? head : (await once(peer, 'data', { signal }))[0];
  assert(frame.length > 1);
  assert.equal((await read('/api/config/settings')).status, 200);
  await reader.cancel();
  peer.destroy();
  console.log('Live SSE and WebSocket frames passed');
  await api.restartOpenCode();
  assert(handle.isReady() && handle.getOpenCodePort());
  await checkRunning(handle);
  const replacement = createDesktopLocalClientToken();
  handle.trustDesktopClientToken(replacement);
  assert.equal((await read('/api/config/settings')).status, 401);
  assert.equal((await read('/api/config/settings', { authorization: `Bearer ${replacement}` })).status, 200);
  console.log('Managed restart and token rotation passed');
} finally {
  await api.gracefulShutdown({ exitProcess: false });
  await handle.stop();
}
assert.equal(handle.httpServer.listening, false);
assert.equal(handle.getPort(), null);
assert.equal(handle.isReady(), false);
await assert.rejects(fetch(`${origin}/health`, { signal: AbortSignal.timeout(5000) }),
  error => error.cause?.code === 'ECONNREFUSED');
await checkStopped();
console.log('Shutdown passed');
process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
await assert.rejects(startWebUiServer({ ...args, host: '0.0.0.0' }), /Enterprise mode/);
delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
await assert.rejects(startWebUiServer({ port: 0, host: '0.0.0.0' }), /UI password/);
if (!windows && process.env.OC_EMBEDDED_TEST_ADDRESS) {
  const network = await startWebUiServer({ ...args, host: '0.0.0.0' });
  try {
    assert.equal(network.httpServer.address().address, '0.0.0.0');
    const site = `http://${process.env.OC_EMBEDDED_TEST_ADDRESS}:${network.getPort()}`;
    assert.equal((await fetch(`${site}/api/config/settings`)).status, 401);
    const login = await fetch(`${site}/auth/session`, { method: 'POST', body: JSON.stringify({ password }),
      headers: { origin: site, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' } });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${site}/api/config/settings`, { headers: { cookie, referer: `${site}/`, 'sec-fetch-site': 'same-origin' } })).status, 200);
    console.log('Network policy, password and authenticated session passed', site);
  } finally {
    await network.stop();
  }
}
