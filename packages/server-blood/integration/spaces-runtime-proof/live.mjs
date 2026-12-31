import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const image = 'node@sha256:3d27e5c11e5786e309ec3e03f93ae536eb36e6e5eb3714d5eb3300a36157add0';
const binary = resolve(process.argv[2]);
assert.equal(basename(binary), 'server');
const lib = resolve(process.argv[3]);
const owner = `proof-${randomUUID()}`;
const tools = randomBytes(8).toString('hex');
const volume = `openchamber-tools-${owner}-${tools}`;
const auth = `oc_client_desktop_${randomUUID()}`;
process.umask(0o077);
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const tmp = mkdtempSync('/tmp/opencode/space-live-');
const project = `${tmp}/project`;
const env = { PATH: '/usr/bin:/bin', HOME: profile, XDG_CONFIG_HOME: profile, GIT_CONFIG_NOSYSTEM: '1' };
const docker = (...args) => execFileSync('/usr/bin/docker', ['--host', 'unix:///var/run/docker.sock', ...args],
  { env, encoding: 'utf8', timeout: 30000 }).trim();
const owned = kind => docker(kind, 'ls', ...(kind === 'container' ? ['-a'] : []),
  '-q', '--filter', `label=openchamber.space.owner=${owner}`).split('\n').filter(Boolean);

function install() {
  docker('volume', 'create', '--label', 'openchamber.space=true', '--label', 'openchamber.space.role=tools',
    '--label', `openchamber.space.owner=${owner}`, '--label', `openchamber.space.tools.key=${tools}`, volume);
  const launcher = `#!/bin/sh
set -eu
root=/opt/openchamber-tools
mkdir -p /tmp/opencode/oc-profile-inner /tmp/opencode/dist
chmod 700 /tmp/opencode/oc-profile-inner
export OPENCHAMBER_LOCAL_DIRECTORY=$(echo /spaces/*)
export OPENCHAMBER_LOCAL_PROFILE=/tmp/opencode/oc-profile-inner OPENCHAMBER_LOCAL_DIST=/tmp/opencode/dist
export OPENCHAMBER_LOCAL_UI_PASSWORD="$OPENCHAMBER_UI_PASSWORD" OPENCHAMBER_LOCAL_TOKEN="$(node -p 'crypto.randomUUID()')"
export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$root/opencode"
exec "$root/ld-linux-x86-64.so.2" --library-path "$root" "$root/server" --port 27600
`;
  writeFileSync(`${tmp}/openchamber`, launcher, { mode: 0o755 });
  writeFileSync(`${tmp}/opencode`, `#!/usr/local/bin/node
require('node:http').createServer((req,res)=>{
  res.setHeader('content-type','application/json');
  res.end(req.url.startsWith('/api/info') ? '{}' : '{"data":[],"cursor":{"next":null}}');
}).listen(27601,'127.0.0.1',()=>console.log('opencode server listening on http://127.0.0.1:27601'));
`, { mode: 0o755 });
  writeFileSync(`${tmp}/.filled`, tools);
  execFileSync('/bin/bash', ['--norc', '--noprofile', '-euc', `
    set -o pipefail
    tar -chf - -C "$1" server -C "$2" . \
      -C /usr/lib/x86_64-linux-gnu ld-linux-x86-64.so.2 libc.so.6 libm.so.6 \
      -C "$3" openchamber opencode .filled |
    docker --host unix:///var/run/docker.sock run -i --rm --pull=never --network none --read-only \
      --security-opt no-new-privileges --cap-drop ALL --mount "type=volume,src=$4,dst=/tools" \
      "$5" sh -ec 'cd /tools; tar --no-same-owner -xf -; chmod a+rX . * .filled; mkdir -p node_modules/.bin; mv openchamber node_modules/.bin/'
  `, 'tools', dirname(binary), lib, tmp, volume, image],
  { env, timeout: 60000 });
}

async function start(port) {
  mkdirSync(project, { mode: 0o700 });
  mkdirSync(`${tmp}/dist`);
  const git = (...args) => execFileSync('git', args, { env, cwd: project });
  git('init', '-q', '-b', 'main');
  writeFileSync(`${project}/hello`, 'from-host\n');
  git('add', 'hello');
  git('-c', 'user.name=Proof', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Initial');
  const child = spawn(binary, [], { cwd: project, env: { ...env, LD_LIBRARY_PATH: lib,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(port),
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: 'Basic cHJvb2Y6bG9jYWw=',
    OPENCHAMBER_LOCAL_TOKEN: auth, OPENCHAMBER_LOCAL_DIST: `${tmp}/dist`, OPENCHAMBER_LOCAL_DIRECTORY: project,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_SPACES: 'docker-place', OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_SPACE_PROJECT: project, OPENCHAMBER_SPACE_OWNER: owner, OPENCHAMBER_SPACE_TOOLS: tools,
  } });
  const lines = createInterface({ input: child.stderr });
  const deadline = setTimeout(() => child.kill(), 15000);
  for await (const line of lines) {
    const url = line.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    if (url) { clearTimeout(deadline); return { child, url }; }
    console.error(line.slice(0, 130));
  }
  throw new Error('Blood server did not start');
}

const headers = { Authorization: `Bearer ${auth}` };
const route = '/api/openchamber/spaces';
async function preview(url, row, container, api) {
  const port = 31872;
  const directory = encodeURIComponent(`/spaces/${row.id}`);
  const marker = randomUUID();
  const app = `
    const http = require('node:http');
    const {createHash} = require('node:crypto');
    const app = http.createServer((req, res) => res.end('${marker}'));
    app.on('upgrade', (req, stream) => {
      stream.setTimeout(0);
      const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      stream.write('HTTP/1.1 101 Switching Protocols\\r\\nConnection: Upgrade\\r\\nUpgrade: websocket\\r\\nSec-WebSocket-Accept: '+accept+'\\r\\n\\r\\n');
      let data = Buffer.alloc(0);
      stream.on('data', chunk => {
        data = Buffer.concat([data, chunk]);
        while (data.length >= 10) {
          const message = data.subarray(6,10).map((b, i) => b ^ data[2+i%4]);
          if (message.toString() === 'ping') stream.write(Buffer.from([129,4,112,111,110,103]));
          data = data.subarray(10);
        }
      });
    });
    app.listen(${port}, '127.0.0.1');`;
  docker('exec', '-d', '--user', '1000:1000', container, 'node', '-e', app);
  const discovery = `/api/dev-servers?directory=${encodeURIComponent(row.directory)}`;
  const desktop = { Origin: 'openchamber-ui://app' };
  const options = await fetch(url + discovery, { method: 'OPTIONS', headers: {
    ...desktop, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization',
  } });
  assert.equal(options.headers.get('access-control-allow-origin'), desktop.Origin);
  assert.equal(options.status, 200);
  const deniedDesktop = await fetch(url + discovery, { headers: desktop });
  assert.equal(deniedDesktop.status, 401);
  const found = await fetch(url + discovery, { headers: { ...desktop, ...headers } });
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('access-control-allow-origin'), desktop.Origin);
  const list = await found.json();
  assert.ok(list.servers.some(s => s.port === port));
  assert.ok(!list.servers.some(s => [27600, 27601].includes(s.port)));
  const other = await fetch(url + discovery + '&directory=' + encodeURIComponent(project), { headers });
  assert.equal(other.status, 400);
  assert.equal((await other.json()).code, 'directory_outside_space');
  const servers = await api(`/api/dev-servers?directory=${directory}`);
  assert.ok(servers.servers.some(s => s.port === port));
  const tunnel = p => new WebSocket(`${url.replace('http:', 'ws:')}/api/dev-tunnel?directory=${directory}&port=${p}`, { headers });
  const denied = tunnel(27600);
  await once(denied, 'error', { signal: AbortSignal.timeout(10000) });
  const socket = tunnel(port);
  socket.binaryType = 'arraybuffer';
  let buf = Buffer.alloc(0);
  socket.onmessage = event => { buf = Buffer.concat([buf, Buffer.from(event.data)]); };
  async function exchange(data, expected) {
    buf = Buffer.alloc(0);
    socket.send(Buffer.from(data));
    for (let i = 0; i < 200 && !buf.includes(expected); i++) await delay(25);
    assert.ok(buf.includes(expected), 'Missing response inside dev tunnel');
  }
  await once(socket, 'open', { signal: AbortSignal.timeout(10000) });
  await exchange('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n', marker);
  await exchange('GET /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n', '101 Switching Protocols');
  const ping = () => exchange([129,132,1,2,3,4,113,107,109,99], Buffer.from([129,4,112,111,110,103]));
  await ping();
  console.log('Private HTTP preview and nested WebSocket; server port excluded and refused');
  return { socket, ping };
}

async function run(url) {
  async function api(path, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(url + path, { method, headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(180000) });
    const data = await response.json();
    assert.ok(response.ok, `${path}: ${response.status} ${data.message ?? data.error}`);
    return data;
  }
  await api(`${route}/switch`, { enabled: true }, 'PUT');
  const row = await api(route, { name: 'Preview', placeId: 'docker', projectDirectory: project,
    start: 'clean', network: { mode: 'allowlist', domains: [] }, grants: [], setupCommands: [] });
  assert.match(row.id, /^[a-f0-9]{12}$/);
  const container = `openchamber-space-${row.id}-space`;
  const inside = (...args) => docker('exec', '--user', '1000:1000', container, ...args);
  const [inspection] = JSON.parse(docker('inspect', '--type', 'container', container));
  assert.equal(inspection.Config.Labels['openchamber.space.owner'], owner);
  assert.equal(inspection.HostConfig.ReadonlyRootfs, true);
  assert.deepEqual(inspection.HostConfig.CapDrop, ['ALL']);
  assert.ok(inspection.Mounts.every(mount => mount.Type === 'volume'));
  assert.deepEqual(Object.keys(inspection.NetworkSettings.Networks), [`openchamber-space-${row.id}-network`]);
  assert.equal(inside('id', '-u'), '1000');
  assert.equal(inside('node', '-e', `const routes = require('node:fs').readFileSync('/proc/net/route','utf8');
    console.log(routes.split('\\n').some(line => line.split('\\t')[1] === '00000000'))`), 'false');
  assert.equal(inside('cat', `${row.directory}/hello`), 'from-host');
  console.log('Docker space running; transferred tracked file');
  const { socket, ping } = await preview(url, row, container, api);
  const opened = Date.now();
  let closedCode;
  socket.addEventListener('close', event => { closedCode = `${event.code} after ${Date.now()-opened}ms`; });
  if (!process.argv.includes('--preview-only')) {
    const heartbeat = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(Buffer.from([129,132,1,2,3,4,113,107,109,99]));
    }, 1000);
    try {
      await (await import('../spaces-transfer/live.mjs')).proveTransfer({
        request: async (...args) => {
          assert.equal(socket.readyState, WebSocket.OPEN, `Tunnel ended during transfer: ${closedCode}`);
          return api(...args);
        }, project, id: row.id, directory: row.directory, exec: inside,
      });
    } finally { clearInterval(heartbeat); }
  }
  assert.equal(socket.readyState, WebSocket.OPEN, `Tunnel ended before deletion: ${closedCode}`);
  await ping();
  const closed = new Promise(resolve => socket.addEventListener('close', resolve, { once: true }));
  const deletion = await api(`${route}/${row.id}`, undefined, 'DELETE');
  await Promise.race([closed, delay(3000, null, { ref: false })]);
  assert.equal(socket.readyState, WebSocket.CLOSED);
  assert.equal(deletion.removed, true);
  assert.equal(deletion.chats.listed, true);
  assert.deepEqual((await api(route)).spaces, []);
  assert.equal(execFileSync('git', ['for-each-ref', 'refs/openchamber/spaces'], { cwd: project, env }).length, 0);
  assert.deepEqual(owned('container'), []);
  assert.deepEqual(owned('network'), []);
  assert.deepEqual(owned('volume'), [volume]);
  console.log('Space containers, networks and writable volumes removed');
}

let server;
const upstream = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(req.url.startsWith('/api/info') ? '{}' : '{"data":[],"cursor":{"next":null}}');
});
try {
  install();
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  server = await start(upstream.address().port);
  await run(server.url);
} finally {
  upstream.close();
  if (server && server.child.exitCode === null) {
    const exited = once(server.child, 'exit');
    server.child.kill();
    await Promise.race([exited, delay(3000, null, { ref: false })]);
    if (server.child.exitCode === null && !server.child.signalCode) server.child.kill('SIGKILL');
  }
  for (const kind of ['container', 'network', 'volume']) {
    for (const id of owned(kind)) docker(kind, 'rm', ...(kind === 'container' ? ['-f'] : []), id);
  }
  rmSync(tmp, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
