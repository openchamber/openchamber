import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const client = await import(pathToFileURL(resolve(process.argv[2], 'lib/small-model/client.js')));
assert.equal(client.getSmallModelClient(), null);
const models = [
  { providerID: 'test', id: 'one', modelID: 'alias' },
  { providerID: 'test', id: 'alias', modelID: 'other' },
];
assert.equal(client.findModelInfo(models, 'test', 'alias'), models[1]);
assert.equal(client.findModelInfo(models, 'test', 'other'), models[1]);
const refusal = { code: 'opencode_trust_required' };
assert.equal(client.getTrustRefusal({ cause: refusal }), refusal);
const dir = '/tmp/тест A';
const requests = [];
const http = createServer((req, res) => {
  const folder = decodeURIComponent(req.headers['x-opencode-directory']);
  requests.push([req.url, folder]);
  res.setHeader('content-type', 'application/json');
  if (folder === '/blocked') {
    res.statusCode = 403;
    res.end(JSON.stringify({ code: refusal.code, directory: folder }));
    return;
  }
  const data = req.url.endsWith('/plugin') ? [{ id: 'local' }] : req.url.endsWith('/provider') ? [{ id: 'test' }] : models;
  res.end(JSON.stringify({ data }));
});
http.listen(0, '127.0.0.1');
await once(http, 'listening');
try {
  client.configureOpenCodeRuntimeProviders({
    buildOpenCodeUrl: () => `http://127.0.0.1:${http.address().port}/`,
    getOpenCodeAuthHeaders: () => ({}), getDefaultDirectory: async () => dir,
  });
  const catalog = await client.readOpenCodeCatalog(null);
  assert.deepEqual(catalog.models, models);
  assert.deepEqual(catalog.providers, [{ id: 'test' }]);
  assert.ok(requests.every(([, folder]) => folder === dir));
  const sdk = client.getSmallModelClient(dir);
  const first = await client.listModelInfos(sdk, dir);
  const calls = requests.length;
  assert.equal(first, await client.listModelInfos(sdk, dir));
  assert.equal(requests.length, calls);
  client.resetOpenCodeRuntimeProviders();
  assert.ok(client.getSmallModelClient(dir));
  assert.notEqual(first, await client.listModelInfos(sdk, dir));
  await assert.rejects(client.listModelInfos(client.getSmallModelClient('/blocked'), '/blocked'),
    error => error.code === refusal.code && error.directory === '/blocked');
  console.log('SDK directory header, plugins, model cache identity and trust refusal passed');
} finally {
  http.close();
  http.closeAllConnections();
}
