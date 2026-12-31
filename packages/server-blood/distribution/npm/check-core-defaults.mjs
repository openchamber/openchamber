import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const config = await load('env-config');
const paths = await load('default-directory');
const logger = { warn: console.log, error: console.log };
for (const host of ['https://[::1]:443', 'http://host:80', 'https://host:9090/', 'ftp://host:80', 'http://host', ' invalid ', 'http://host:3/api']) {
  const env = { OPENCODE_HOST: host, OPENCODE_PORT: '123x', OPENCHAMBER_INTERNAL_PORT: 300, OPENCHAMBER_OPENCODE_HOSTNAME: ' [::1] ' };
  const result = config.resolveOpenCodeEnvConfig({ env, logger });
  assert.equal(result.configuredOpenCodePort, 123);
  assert.equal(result.configuredOpenCodeHostname, '[::1]');
  assert.equal(result.effectivePort, new Map([['https://[::1]:443', 443], ['http://host:80', 80], ['https://host:9090/', 9090]]).get(host) ?? 123);
}
for (const host of ['999.0.0.0', 'a.', 'a..b', '   ', 'foo:45']) {
  assert.equal(config.resolveOpenCodeEnvConfig({ env: { OPENCHAMBER_OPENCODE_HOSTNAME: host }, logger }).configuredOpenCodeHostname, '127.0.0.1');
}
for (const [value, expected] of [[' 0 ', 0], ['2.5', 240000], ['2147483648', 240000], ['2147483647', 2147483647]]) {
  assert.equal(config.resolveProxyRequestTimeoutMs({ OPENCHAMBER_PROXY_TIMEOUT_MS: value }, logger), expected);
}
const root = await mkdtemp(resolve(tmpdir(), 'defaults-'));
try {
  const a = resolve(root, 'a');
  const b = resolve(root, 'b');
  const missing = resolve(root, 'missing');
  await Promise.all([mkdir(a), mkdir(b)]);
  const updates = [];
  const warm = await paths.readWarmupDirectories({
    readSettings: async () => ({ lastDirectory: missing, projects: [{ path: a }, { path: b, lastOpenedAt: 1 }, null, { path: b }] }),
    resolveDirectory: value => value, refuseDirectory: () => false, chatRoots: [], isTrusted: async () => true,
    updateSettings: async change => updates.push(change({ lastDirectory: missing }), change({ lastDirectory: a })),
  });
  assert.deepEqual(warm, [b, a]);
  assert.deepEqual(updates, [{ lastDirectory: b }, {}]);
  const pending = Promise.withResolvers();
  let count = 0;
  const directory = paths.createDefaultDirectory({
    now: () => 5000, noProjectDirectory: root, getWarmupDirectories: () => { count++; return pending.promise; },
  });
  assert.equal(await directory.get(), root);
  assert.equal(await directory.get(), root);
  assert.equal(count, 1);
  const late = directory.warm();
  await directory.note(b);
  pending.resolve([a]);
  assert.deepEqual(await late, [a]);
  assert.equal(await directory.get(), b);
  await directory.note(a);
  await rm(a, { recursive: true });
  assert.equal(await directory.get(), b);
  console.log('explicit ports, timeout limits, stale replacement, selection race and alternate passed');
} finally { await rm(root, { recursive: true, force: true }); }
