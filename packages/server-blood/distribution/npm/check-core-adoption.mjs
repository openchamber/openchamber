import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/opencode/managed-process-adoption.js')));
const binary = process.execPath;
const args = ['--title=first'];
const launchFingerprint = await api.managedLaunchFingerprint(binary, args);
assert.equal(launchFingerprint, await api.managedLaunchFingerprint(binary, ['--title=second']));
assert.notEqual(launchFingerprint, await api.managedLaunchFingerprint(binary, ['serve']));
assert.equal(api.managedLaunchEnvironmentKeys({ HOME: 'h', PATH: 'p', XDG_DATA_HOME: 'd' }, { CUSTOM: 'c' }), 'CUSTOM,HOME,XDG_DATA_HOME');
let requests = 0;
const server = createServer((req, res) => {
  requests++;
  assert.equal(req.url, '/api/info');
  assert.equal(req.headers.authorization, `Basic ${Buffer.from('opencode:fixture').toString('base64')}`);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{"version":"2.7.0"}');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const env = { OPENCODE_PASSWORD: 'fixture', OPENCODE_SERVER_PASSWORD: 'fixture', OPENCODE_CONFIG: '/old/settings',
    [api.managedUserEnvironmentKeyList]: 'OPENCODE_CONFIG', OPENCHAMBER_UI_PASSWORD_FILE: 'fixture' };
  const candidate = { pid: process.pid, port, instanceId: 'old', appVersion: 'a', launchFingerprint };
  const calls = [];
  let closed = 0;
  const state = { openCodeWorkingDirectory: '/work' };
  const options = {
    registry: {
      recovery: { readWorker: async () => ({ origin, env }) },
      async recoverOrphanedProcess(accept) {
        const value = await accept(candidate);
        return { adopted: value && { value, pid: candidate.pid, isAlive: () => true, verifyAlive: async () => false,
          close: async () => { if (!closed++) throw new Error('retry'); } } };
      },
    },
    adoption: { appVersion: 'a', instanceId: 'current', configuredPassword: 'fixture',
      matchesConfig: async path => path === '/old', instanceDirectory: id => `/${id}`,
      restore: value => calls.push(value.directory) },
    allowAdoption: true, state, signal: new AbortController().signal,
    env: { ENV_CONFIGURED_OPENCODE_PORT: port, ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1' },
    prepareTarget: async () => ({ launch: { binary, args }, version: '2.7.0', env: { OPENCODE_CONFIG: '/current/settings' } }),
    serveArgs: () => [], publishEnvironment: value => calls.push(value === env),
    setOpenCodePort: value => calls.push(value), syncToHmrState: () => calls.push(state.isOpenCodeReady),
  };
  assert.equal(await api.recoverManagedOpenCode(options), false);
  delete env.OPENCHAMBER_UI_PASSWORD_FILE;
  env.HTTPS_PROXY = 'http://example.invalid';
  assert.equal(await api.recoverManagedOpenCode(options), false);
  delete env.HTTPS_PROXY;
  assert.equal(requests, 0);
  assert.equal(await api.recoverManagedOpenCode(options), true);
  assert.deepEqual(calls, ['/old', true, port, true]);
  const child = state.openCodeProcess;
  assert.equal(child.readLaunch().env, env);
  assert.equal(child.exitCode, null);
  assert.equal(await child.verifyAlive(), false);
  assert.equal(child.exitCode, 1);
  await assert.rejects(child.close(), /retry/);
  const next = child.close();
  assert.equal(child.close(), next);
  await next;
  assert.equal(closed, 2);
  options.registry.recoverOrphanedProcess = async () => ({ timedOut: true });
  await assert.rejects(api.recoverManagedOpenCode(options), /startup deadline/);
  console.log('fingerprint, environment mismatch, loopback adoption, publication and retryable close passed');
} finally {
  server.closeAllConnections();
  server.close();
}
