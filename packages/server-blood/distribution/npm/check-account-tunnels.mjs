import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const types = await load('tunnels/types');
const { createTunnelService } = await load('tunnels/index');
const { createTunnelProviderRegistry } = await load('tunnels/registry');
const { getTunnelDependencyInstallInfo } = await load('tunnels/install-help');
const { findExecutableOnPath, resolveExecutableLaunchTarget } = await load('tunnels/executable-search');
const { interruptTunnelProcess } = await load('tunnel-process-contracts');

const mode = { key: 'quick', intent: 'ephemeral-public', httpsPorts: [443] };
const capabilities = { provider: 'cloudflare', modes: [mode] };
const config = types.normalizeTunnelStartRequest({ provider: ' CloudFlare ', mode: ' QUICK ', httpsPort: '443' });
types.validateTunnelStartRequest(config, capabilities);
const failures = [];
for (const input of [{ mode: 'other' }, { provider: 'a' }, { intent: 'private-network' }, { httpsPort: 444 }]) {
  assert.throws(() => types.validateTunnelStartRequest({ ...config, ...input }, capabilities), error => {
    failures.push([error.code, error.message]);
    return error instanceof types.TunnelServiceError;
  });
}
assert.throws(() => types.resolveTunnelConfigPath('../another', '/home/example', 'linux'), types.TunnelServiceError);
assert.equal(types.resolveTunnelConfigPath('~\\a', 'C:\\Users\\Me', 'win32'), 'C:\\Users\\Me\\a');
assert.equal(findExecutableOnPath('node', { env: { PATH: '/usr/bin:/bin' } }), '/usr/bin/node');
const windows = resolveExecutableLaunchTarget(' tunnel ', { platform: 'win32',
  env: { Path: 'C:\\A;C:\\a', LOCALAPPDATA: 'C:\\apps', PATHEXT: 'CMD;EXE' },
  fsLike: { statSync: path => ({ isFile: () => path.endsWith('tunnel.exe') }), accessSync: assert.fail } });
assert.equal(windows.command, 'C:\\A\\tunnel.exe');

const calls = [];
let current;
const metadata = {};
const provider = {
  id: 'cloudflare', capabilities,
  async checkAvailability() { return { available: true }; },
  async start(request, { originUrl }) {
    assert.equal(this, provider);
    calls.push(['start', originUrl]);
    return { mode: request.mode, httpsPort: request.httpsPort, url: 'https://tunnel.invalid' };
  },
  resolvePublicUrl: active => active?.url ?? null,
  getMetadata: () => metadata,
  stop(active) { assert.equal(active, current); calls.push('stop'); },
};
const registry = createTunnelProviderRegistry([provider]);
assert.equal(registry.get(' CLOUDFLARE '), provider);
assert.notEqual(registry.listCapabilities()[0], capabilities);
assert.equal(registry.listCapabilities()[0].modes, capabilities.modes);
const service = createTunnelService({ registry, getController: () => current, setController: value => { current = value; },
  getActivePort: () => 4555, onQuickTunnelWarning: () => calls.push('quick') });
const failed = service.start({ httpsPort: 'wrong' });
const running = Promise.all([service.start(config), service.start(config)]);
await assert.rejects(failed, types.TunnelServiceError);
for (const result of await running) assert.equal(result.providerMetadata, metadata);
assert.equal(service.getPublicUrl(), 'https://tunnel.invalid');
assert.equal(service.stop(), true);
assert.equal(service.stop(), false);
assert.deepEqual(calls, [['start', 'http://127.0.0.1:4555'], 'quick', 'stop']);
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000); console.log("ready")'], { stdio: ['ignore', 'pipe', 'ignore'] });
try {
  await once(child.stdout, 'data');
  const stopped = once(child, 'exit');
  interruptTunnelProcess(child);
  assert.deepEqual(await stopped, [null, 'SIGINT']);
} finally {
  if (!child.signalCode) child.kill('SIGKILL');
}
const installers = ['cloudflare', 'ngrok', 'tailscale'].flatMap(id =>
  ['win32', 'darwin', 'linux', 'aix'].map(platform => getTunnelDependencyInstallInfo(id, platform)));
console.log(JSON.stringify({ calls, config, failures, windows, installers }));
