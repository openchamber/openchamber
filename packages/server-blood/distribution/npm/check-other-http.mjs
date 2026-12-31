import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { matchesProviderAction, isProviderLogoWrite, providerLogoId } = await load('appearance/provider-logo-id');
  assert.equal(providerLogoId.parse('  local  '), 'local');
  const actions = ['name', 'local%20name', 'a%2Fb', '%5C', '..', '%2E', '%', 'a'.repeat(129)].map(id => {
    const url = `/api/provider/${id}/logo`;
    return [matchesProviderAction(url, 'auth'), isProviderLogoWrite('PUT', url), isProviderLogoWrite('GET', url)];
  });
  const { sessionCookieNameForRequest } = await load('ui-auth/session-cookie');
  const cookies = ['localhost:4100', 'host:0', '[::1]:001', '[::1]', 'localhost', 'bad:x'].map(host =>
    sessionCookieNameForRequest({ headers: { host } }));
  cookies.push(sessionCookieNameForRequest({ headers: { 'x-forwarded-host': ' first:34, next:56', host: 'local:78' } }, 'test'));
  const { onOpenCodeStreamStatus } = await load('server-frame/open-code-stream-status');
  const events = [];
  for (const type of ['connect', 'error', 'disconnect', 'other']) {
    const status = { type };
    const callbacks = {
      sessionLead: { onStreamStatus(input) { assert.equal(this, callbacks.sessionLead); assert.equal(input, status); events.push(input.type); } },
      watchRuntime: { reconcile() { events.push('reconcile'); } },
      openCodeTrust: { followLocations(value) { events.push(value); } },
      quietCompaction: { reset() { events.push('reset'); } },
      sessionGoalRuntime: { recoverActiveGoals() { events.push('recover'); }, cancelRecovery() { events.push('cancel'); } },
    };
    onOpenCodeStreamStatus(status, callbacks);
  }
  const { serverCompatibility } = await load('server-frame/server-compatibility');
  const compatibility = await Promise.all([true, false, undefined].map(supported =>
    serverCompatibility({ openCodeRunning: true }, async () => supported)));
  const { directoryReachability, directoryUnreachableError } = await load('directory-reachability/index');
  const { directoryGate } = await load('directory-reachability/gate');
  const original = directoryReachability.check;
  const seen = [];
  try {
    directoryReachability.check = async dir => {
      seen.push(dir);
      return dir === '/missing' ? 'unreachable' : 'available';
    };
    for (const path of ['/fs/mkdir', '/fs/raw', '/fs/exec/id', '/config/themes', '/git/status/batch', '/openchamber/sessions', '/other']) {
      const req = { path, get: () => '%2Fmissing', query: { cwd: ['/test', '/test'] } };
      await directoryGate(req, {
        status(code) { assert.equal(code, 503); return this; },
        json(body) { assert.equal(body.error, directoryUnreachableError('/missing').message); seen.push(body); },
      }, error => { assert.ifError(error); seen.push('next'); });
    }
  } finally {
    directoryReachability.check = original;
  }
  const { registerFreePortRoute } = await load('server-frame/free-port-route');
  const auth = () => {};
  let handler;
  registerFreePortRoute({ app: { get(route, gate, fn) {
    assert.equal(route, '/api/system/free-port');
    assert.equal(gate, auth);
    handler = fn;
  } }, requireAuth: auth });
  const { port } = await handler({}, { json: result => result });
  assert.ok(port > 0);
  const { publishDockerHealthTarget } = await load('server-frame/docker-health-target');
  const dir = await mkdtemp(join(tmpdir(), 'target-'));
  const server = createServer();
  try {
    const file = join(dir, 'health');
    const instanceId = publishDockerHealthTarget(server, file);
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { port, instanceId, address: '127.0.0.1' });
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
  const { summarizeStartError, registerHealthRoute } = await load('server-frame/health-route');
  const summaries = [null, '  ', 'OpenCode process exited before serving with code -9: private',
    'OpenCode process exited before serving with signal SIGTERM: private',
    'Configured OpenCode binary is not executable: private', 'private ENOENT', 'private EACCES',
    'private did not identify itself as OpenCode 2.x', 'private', 'Timeout waiting for OpenCode to start: private',
  ].map(summarizeStartError);
  assert.ok(!JSON.stringify(summaries).includes('private'));
  const snapshots = [];
  for (const snapshot of [{}, {
    openCodeRunning: true, isOpenCodeReady: false, openCodePort: 4096, opencodeBinarySource: 'shared-service',
    openCodeWatchShortage: { missing: 'instances', limit: 32, text: 'private' },
    lastOpenCodeError: 'private ENOENT', openCodeProxy: { state: 'running', internal: 'private' },
    lastOpenCodeHealthFailure: { class: 'timeout', at: 'now', trace: 'private' },
    lastOpenCodeRestartDiagnostics: { at: 'now', busySessionCount: 2, ids: ['private'] },
  }, {
    openCodeRunning: 'yes', isOpenCodeReady: null, openCodePort: -2.5, opencodeBinarySource: 'private',
    openCodeWatchShortage: { missing: 'files', limit: 123 },
    lastOpenCodeError: 'private', openCodeProxy: { state: 'up', nodeVersion: 4 },
    lastOpenCodeHealthFailure: { class: 'private', at: 1 },
    lastOpenCodeRestartDiagnostics: { at: false, busySessionCount: -2 },
  }]) {
    let get;
    registerHealthRoute({
      app: { get(route, fn) { assert.equal(route, '/health'); get = fn; } },
      getHealthSnapshot: () => snapshot, resolveServerId: async () => 'id',
      openchamberVersion: '1', runtimeName: 'node', isLocalPeer: req => req.local,
    });
    for (const local of [false, true]) {
      const body = await get({ local }, { json: result => result });
      delete body.timestamp;
      if (!local) assert.ok(!JSON.stringify(body).includes('private'));
      if (local) assert.equal(body.openCodeProxy, snapshot.openCodeProxy);
      snapshots.push(body);
    }
  }
  return { cookies, events, compatibility, seen, summaries, snapshots, actions };
}

assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Native stream callbacks, HTTP middleware, cookies and bound ports match');
