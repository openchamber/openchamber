import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/${name}.js`)));
const api = await load('lib/openchamber-control/action-readiness');
const platform = await load(process.argv[3] ?? 'lib/projects/project-setup');
const matrix = ['linux', 'darwin', 'win32', 'aix'].map(os => {
  const name = platform.actionPlatformOf(os);
  return [name, ...[undefined, [], ['macos'], ['windows', 'linux']].map(platforms => platform.isActionForPlatform({ platforms }, name))];
});
assert.deepEqual(matrix[1], ['macos', true, true, true, false]);
const urls = [
  '-- Using port 8192\nready http://localhost:8192\n -> https://demo.localhost',
  'Local: http://[::1]:4000/p(a)).',
  'Serving HTTP on :: port 8822',
  'http://example.invalid:99/x\nhttp://192.168.1.1:8800',
  'ready: http://localhost http://0.0.0.0:4173/a',
  'http://localhost:3200/p?q=x http://localhost:4400',
  'http://[fe80::1]:3300 http://[::1]:3400',
  'see https://example.invalid:443',
].map(api.extractRunUrl);
assert.equal(urls[0], 'https://demo.localhost');
assert.equal(urls[1], 'http://127.0.0.1:4000/p(a)');
assert.equal(urls.at(-1), null);
assert.equal(api.configuredAddress(' file:///ignored '), null);
const server = createServer((req, res) => {
  if (req.url === '/redirect') res.writeHead(302, { location: '/ok' });
  else if (req.url === '/other') res.writeHead(302, { location: 'http://127.0.0.1:1/' });
  else res.writeHead(204);
  res.end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await api.probeUrl(`${base}/redirect`), 204);
  assert.equal(await api.probeUrl(`${base}/other`), 302);
  assert.equal(await api.probeUrl(base, AbortSignal.abort()), null);
} finally { server.close(); }
const options = { url: 'localhost:3000', waitForExit: true };
const deps = { limitMs: 0, pollMs: 2, readTerminal: () => ({ status: 'running', text: '' }), probe: async () => 503 };
assert.equal((await api.waitForRun(deps, 't', options)).state, 'starting');
assert.equal((await api.waitForRun({ ...deps, probe: async () => 200 }, 't', options)).state, 'ready');
assert.equal(await api.waitForRun(deps, 't', { ...options, signal: AbortSignal.abort() }), null);
console.log(createHash('sha256').update(JSON.stringify([matrix, urls])).digest('hex'));
