import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const profile = await mkdtemp(resolve(tmpdir(), 'registry-'));
process.env.HOME = profile;
process.env.npm_config_userconfig = resolve(profile, '.npmrc');
const requests = [];
const server = createServer((req, res) => {
  requests.push([req.url, req.headers.accept, req.headers['user-agent'].split('/')[0]]);
  if (req.url === '/missing') res.statusCode = 404;
  if (req.url === '/error') res.statusCode = 503;
  res.end('{"dist-tags":{"latest":"1","bad":2,"__proto__":"keep"},"versions":{"1":{},"2":{}}}');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
process.env.npm_config_registry = `http://127.0.0.1:${server.address().port}/`;
async function exercise(root) {
  requests.length = 0;
  const { getNpmInfo, clearCache } = await import(pathToFileURL(resolve(root, 'lib/npm/npm-registry.js')));
  const name = '@example/name';
  const [a, b] = await Promise.all([getNpmInfo(name), getNpmInfo(name)]);
  assert.equal(a, b);
  assert.equal(a.distTags.__proto__, 'keep');
  assert.equal(await getNpmInfo(name), a);
  assert.notEqual(await getNpmInfo(name, { forceRefresh: true }), a);
  assert.equal(await getNpmInfo('missing'), await getNpmInfo('missing'));
  assert.notEqual(await getNpmInfo('error'), await getNpmInfo('error'));
  clearCache();
  assert.notEqual(await getNpmInfo(name), a);
  assert.equal(requests.length, 6);
  return { a, calls: requests.slice() };
}
try {
  assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
  console.log('Local registry scope, metadata, coalescing, refresh, negative caching and retries match');
} finally {
  server.close();
  server.closeAllConnections();
  await rm(profile, { recursive: true, force: true });
}
