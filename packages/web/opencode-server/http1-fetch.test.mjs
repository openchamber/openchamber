import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHttp1Dispatcher, noProxyWithLoopback, usesEnvProxy } from './http1-fetch.mjs';

const fixture = fileURLToPath(new URL('./http1-fetch-test.fixture.mjs', import.meta.url));

const fakeUndici = () => ({
  Agent: class { constructor(options) { this.kind = 'direct'; this.options = options; } },
  EnvHttpProxyAgent: class { constructor(options) { this.kind = 'env-proxy'; this.options = options; } },
});

test('outbound requests use HTTP/1.1, through the environment proxy only when Node would use it', () => {
  const direct = createHttp1Dispatcher(fakeUndici(), { env: { HTTPS_PROXY: 'http://proxy:8080' }, execArgv: [] });
  assert.equal(direct.kind, 'direct');
  assert.deepEqual(direct.options, { allowH2: false });

  const proxied = createHttp1Dispatcher(fakeUndici(), { env: { NODE_USE_ENV_PROXY: '1', NO_PROXY: 'internal.example' }, execArgv: [] });
  assert.equal(proxied.kind, 'env-proxy');
  assert.deepEqual(proxied.options, { allowH2: false, proxyTls: { allowH2: false }, proxyTunnel: true, noProxy: 'internal.example,localhost,127.0.0.1,::1,[::1]' });
});

test('the environment proxy follows Node: the last flag wins over NODE_USE_ENV_PROXY, in any spelling, quoted or not', () => {
  assert.equal(usesEnvProxy({ env: { NODE_OPTIONS: '"--use-env-proxy"' }, execArgv: [] }), true);
  assert.equal(usesEnvProxy({ env: { NODE_OPTIONS: '--use_env_proxy' }, execArgv: [] }), true);
  assert.equal(usesEnvProxy({ env: { NODE_USE_ENV_PROXY: '1' }, execArgv: ['--no-use-env-proxy'] }), false);
  assert.equal(usesEnvProxy({ env: { NODE_OPTIONS: '--no-use-env-proxy' }, execArgv: ['--use-env-proxy'] }), true);
});

test('lowercase no_proxy wins over NO_PROXY, as in Node', () => {
  const proxied = createHttp1Dispatcher(fakeUndici(), { env: { NODE_USE_ENV_PROXY: '1', no_proxy: 'lower.example', NO_PROXY: 'upper.example' }, execArgv: [] });
  assert.equal(proxied.options.noProxy, 'lower.example,localhost,127.0.0.1,::1,[::1]');
});

test('the environment proxy is on with NODE_USE_ENV_PROXY=1 or --use-env-proxy in either place', () => {
  assert.equal(usesEnvProxy({ env: {}, execArgv: [] }), false);
  assert.equal(usesEnvProxy({ env: { NODE_USE_ENV_PROXY: '0' }, execArgv: [] }), false);
  assert.equal(usesEnvProxy({ env: { NODE_USE_ENV_PROXY: '1' }, execArgv: [] }), true);
  assert.equal(usesEnvProxy({ env: {}, execArgv: ['--use-env-proxy'] }), true);
  assert.equal(usesEnvProxy({ env: { NODE_OPTIONS: '--max-old-space-size=4096 --use-env-proxy' }, execArgv: [] }), true);
  assert.equal(usesEnvProxy({ env: { NODE_OPTIONS: '--use-env-proxy-not-a-flag' }, execArgv: [] }), false);
});

test('loopback always connects directly, and NO_PROXY=* stays bypass-all', () => {
  assert.equal(noProxyWithLoopback(undefined), 'localhost,127.0.0.1,::1,[::1]');
  assert.equal(noProxyWithLoopback(' * '), '*');
});

const hasOpenSsl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const runFixture = (certDir, mode, client, { envProxy }) => new Promise((resolve) => {
  const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_NO_WARNINGS: '1' };
  delete env.NODE_USE_ENV_PROXY;
  if (envProxy) env.NODE_USE_ENV_PROXY = '1';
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

  const [before, direct, withUndici, withGlobalFetch] = await Promise.all([
    runFixture(certDir, 'default', 'undici', { envProxy: false }),
    runFixture(certDir, 'http1', 'undici', { envProxy: false }),
    runFixture(certDir, 'http1', 'undici', { envProxy: true }),
    runFixture(certDir, 'http1', 'global', { envProxy: true }),
  ]);

  assert.match(before.stdout, /"loopback":"2\.0"/);
  assert.match(before.stderr, /UND_ERR_INFO/);
  assert.notEqual(before.code, 0);

  assert.equal(direct.code, 0, direct.stderr);
  assert.deepEqual(JSON.parse(direct.stdout.split('\n')[0]), { loopback: '1.1', proxied: 'failed: ENOTFOUND', plainProxied: 'failed: ENOTFOUND', tunnels: 0 });
  assert.match(direct.stdout, /survived/);

  for (const run of [withUndici, withGlobalFetch]) {
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout.split('\n')[0]), { loopback: '1.1', proxied: '1.1', plainProxied: 'plain', tunnels: 2 });
    assert.match(run.stdout, /survived/);
  }
});
