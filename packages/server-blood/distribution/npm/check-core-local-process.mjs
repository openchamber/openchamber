import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const network = await load('network-runtime');
const stop = await load('managed-process-stop');
const state = { openCodePort: null };
const api = network.createOpenCodeNetworkRuntime({ state, configuredOpenCodeHostname: ' ::1 ', getOpenCodeAuthHeaders: () => ({ 'x-check': 'ready' }) });
assert.throws(() => api.buildOpenCodeUrl('/'), /port/);
state.openCodePort = await network.resolveManagedOpenCodePort(0);
assert.equal(api.buildOpenCodeUrl('session', 'http://example.invalid/β/?a'), `http://[::1]:${state.openCodePort}/%CE%B2/session`);
assert.equal(api.normalizeApiPrefix(' a/ '), '/a');
assert.equal(api.normalizeApiPrefix('http://'), '');
state.openCodeBaseUrl = `http://127.0.0.1:${state.openCodePort}`;
assert.equal(api.buildOpenCodeUrl('/session'), `${state.openCodeBaseUrl}/session`);
let calls = 0;
const server = createServer((req, res) => {
  assert.equal(req.url, '/api/info');
  assert.equal(req.headers['x-check'], 'ready');
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ version: ++calls === 1 ? '1.0.0' : '2.7.0' }));
});
server.listen(state.openCodePort, '127.0.0.1');
await once(server, 'listening');
try {
  assert.equal(await network.waitForManagedPortRelease(state.openCodePort, 0, '[::]'), false);
  assert.equal(await api.waitForReady(state.openCodeBaseUrl + '///', 2000), true);
  assert.equal(calls, 2);
} finally {
  server.closeAllConnections();
  server.close();
}
assert.equal(await network.waitForManagedPortRelease(state.openCodePort, 1000, '0.0.0.0'), true);
for (const mode of ['pipe', 'force', 'direct', 'lease']) {
  const child = spawn(process.execPath, ['-e', `process.stdin.resume(); ${mode === 'force' ? 'setInterval(()=>{},1000);' : ''}console.log('ready')`], { stdio: ['pipe', 'pipe', 'ignore'] });
  try {
    await once(child.stdout, 'data');
    assert.equal(stop.isManagedOpenCodeProcessAlive(child), true);
    const listeners = child.listenerCount('close');
    assert.equal(await stop.waitForChildProcessClose(child, 1), false);
    assert.equal(child.listenerCount('close'), listeners);
    if (mode === 'direct' || mode === 'lease') await stop.terminateManagedOpenCodeChild(child, mode === 'lease', true);
    else {
      const result = await stop.stopOpenCodeByClosingStdin(child, {
        graceMs: mode === 'force' ? 5 : 2000,
        forceKillTree(pid) { assert.equal(pid, child.pid); child.kill('SIGKILL'); },
      });
      assert.equal(result, mode === 'force' ? 'killed' : 'exited');
    }
    assert.equal(stop.hasChildProcessExited(child), true);
  } finally { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }
}
console.log('loopback readiness, live port, release, stdin, force, lease and direct shutdown passed');
