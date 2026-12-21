import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHttp1Dispatcher, noProxyWithLoopback, nodeUsesEnvProxy } from './http1-fetch.mjs';

const fixture = fileURLToPath(new URL('./http1-fetch-test.fixture.mjs', import.meta.url));

const fakeUndici = () => ({
  Agent: class { constructor(options) { this.kind = 'direct'; this.options = options; } },
  EnvHttpProxyAgent: class { constructor(options) { this.kind = 'env-proxy'; this.options = options; } },
});

test('outbound requests use HTTP/1.1, through the environment proxy only when Node would use it', () => {
  const direct = createHttp1Dispatcher(fakeUndici(), { env: { HTTPS_PROXY: 'http://proxy:8080' }, envProxy: false });
  assert.equal(direct.kind, 'direct');
  assert.deepEqual(direct.options, { allowH2: false });

  const proxied = createHttp1Dispatcher(fakeUndici(), { env: { NO_PROXY: 'internal.example' }, envProxy: true });
  assert.equal(proxied.kind, 'env-proxy');
  assert.deepEqual(proxied.options, { allowH2: false, proxyTls: { allowH2: false }, proxyTunnel: Number(process.versions.undici.split('.')[0]) < 8, noProxy: 'internal.example,localhost,127.0.0.1,::1,[::1]' });
});

test('the environment proxy is on exactly when Node installed its own proxy dispatcher at startup', () => {
  class EnvHttpProxyAgent {}
  class Agent {}
  class Dispatcher1Wrapper {}
  assert.equal(nodeUsesEnvProxy({}), false);
  assert.equal(nodeUsesEnvProxy({ [Symbol.for('undici.globalDispatcher.1')]: new Agent() }), false);
  assert.equal(nodeUsesEnvProxy({ [Symbol.for('undici.globalDispatcher.1')]: new EnvHttpProxyAgent() }), true);
  assert.equal(nodeUsesEnvProxy({ [Symbol.for('undici.globalDispatcher.1')]: new Dispatcher1Wrapper(), [Symbol.for('undici.globalDispatcher.2')]: new EnvHttpProxyAgent() }), true);
});

test('lowercase no_proxy wins over NO_PROXY, as in Node', () => {
  const proxied = createHttp1Dispatcher(fakeUndici(), { env: { no_proxy: 'lower.example', NO_PROXY: 'upper.example' }, envProxy: true });
  assert.equal(proxied.options.noProxy, 'lower.example,localhost,127.0.0.1,::1,[::1]');
});

test('loopback always connects directly, and NO_PROXY=* stays bypass-all', () => {
  assert.equal(noProxyWithLoopback(undefined), 'localhost,127.0.0.1,::1,[::1]');
  assert.equal(noProxyWithLoopback(' * '), '*');
  assert.equal(noProxyWithLoopback('internal.example, *', { wildcardEntries: false }), 'internal.example,localhost,127.0.0.1,::1,[::1]');
  assert.equal(noProxyWithLoopback('internal.example, *', { wildcardEntries: true }), 'internal.example,*,localhost,127.0.0.1,::1,[::1]');
});

const hasOpenSsl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const cleanEnv = () => {
  const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_NO_WARNINGS: '1' };
  const cleared = new Set(['NODE_USE_ENV_PROXY', 'NODE_OPTIONS', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']);
  for (const name of Object.keys(env)) {
    if (cleared.has(name.toUpperCase())) delete env[name];
  }
  return env;
};

const PROXY_PLACEHOLDER = { NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1' };

const nodeInstallsEnvProxy = () => {
  const probe = "const name = (v) => globalThis[Symbol.for('undici.globalDispatcher.' + v)]?.constructor?.name; process.stdout.write(String(name(1) === 'EnvHttpProxyAgent' || name(2) === 'EnvHttpProxyAgent'))";
  return execFileSync(process.execPath, ['-e', probe], { env: { ...cleanEnv(), ...PROXY_PLACEHOLDER }, encoding: 'utf8' }) === 'true';
};

// Node 26.15.0's http2 no longer leaves the aborted stream to throw on idle, even with the undici 8.12 OpenCode pins.
const runtimeSurvivesAbortedHttp2 = () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > 26 || (major === 26 && minor >= 15);
};

const runFixture = (certDir, mode, client, { envProxy }) => new Promise((resolve) => {
  const env = envProxy ? { ...cleanEnv(), ...PROXY_PLACEHOLDER } : cleanEnv();
  const child = spawn(process.execPath, [fixture, certDir, mode, client], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('close', (code) => resolve({ code, stdout, stderr }));
});

test('an aborted request on an HTTP/2 server no longer crashes the process when its connection goes idle', { skip: !hasOpenSsl && 'needs openssl for a TLS certificate' }, async (t) => {
  const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-http1-'));
  t.after(() => fs.rmSync(certDir, { recursive: true, force: true }));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(certDir, 'key.pem'), '-out', path.join(certDir, 'cert.pem'), '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });

  const nodeProxyAvailable = nodeInstallsEnvProxy();
  if (Number(process.versions.node.split('.')[0]) >= 24) assert.equal(nodeProxyAvailable, true);
  const [before, direct, withUndici, withGlobalFetch] = await Promise.all([
    runFixture(certDir, 'default', 'undici', { envProxy: false }),
    runFixture(certDir, 'http1', 'undici', { envProxy: false }),
    runFixture(certDir, 'http1', 'undici', { envProxy: true }),
    runFixture(certDir, 'http1', 'global', { envProxy: true }),
  ]);

  assert.match(before.stdout, /"loopback":"2\.0"/);
  if (runtimeSurvivesAbortedHttp2()) {
    assert.equal(before.code, 0, before.stderr);
    assert.match(before.stdout, /survived/);
  } else {
    assert.match(before.stderr, /UND_ERR_INFO/);
    assert.notEqual(before.code, 0);
  }

  assert.equal(direct.code, 0, direct.stderr);
  const directRequests = { loopback: '1.1', proxied: 'failed: ENOTFOUND', plainProxied: 'failed: ENOTFOUND', tunnels: 0, forwards: 0 };
  const tunnelsPlainHttp = Number(process.versions.undici.split('.')[0]) < 8;
  const proxiedRequests = { loopback: '1.1', proxied: '1.1', plainProxied: 'plain', tunnels: tunnelsPlainHttp ? 2 : 1, forwards: tunnelsPlainHttp ? 0 : 1 };
  assert.deepEqual(JSON.parse(direct.stdout.split('\n')[0]), { nodeProxy: false, ...directRequests });
  assert.match(direct.stdout, /survived/);

  for (const run of [withUndici, withGlobalFetch]) {
    assert.equal(run.code, 0, run.stderr);
    const { nodeProxy, ...requests } = JSON.parse(run.stdout.split('\n')[0]);
    assert.equal(nodeProxy, nodeProxyAvailable);
    assert.deepEqual(requests, nodeProxyAvailable ? proxiedRequests : directRequests);
    assert.match(run.stdout, /survived/);
  }
});
