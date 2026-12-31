import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const profile = await mkdtemp(join(tmpdir(), 'generation-'));
process.env.HOME = process.env.OPENCHAMBER_DATA_DIR = profile;
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/small-model/${name}.js`)));
const client = await load('client');
const model = await load('index');
const { registerSmallModelRoutes } = await load('routes');
const catalog = [
  { providerID: 'local', id: 'flash', time: { released: 12 } },
  { providerID: 'local', id: 'flash_lite', time: { released: 2 }, settings: { baseURL: 'http://127.0.0.1' },
    variants: [{ id: 'fast' }], limit: { input: 100, context: 8000, output: 1000 } },
  { providerID: 'local', id: 'old_flash-lite', time: { released: 1 } },
  { providerID: 'local', id: 'new_flash-lite', time: { released: 3 }, enabled: false },
  { providerID: 'opencode', id: 'flash', settings: { apiKey: 'public' } },
];
let sent = 0;
const http = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(body.model.id, 'flash_lite');
    assert.ok(body.prompt.includes('Reply with JSON'));
    sent++;
    res.end(JSON.stringify({ data: { text: sent === 1 ? 'bad' : '```json\n{"ok":true}\n```' } }));
    return;
  }
  const data = req.url.endsWith('/plugin') ? [{}] : req.url.endsWith('/provider') ? [{ id: 'local' }] : catalog;
  res.end(JSON.stringify({ data }));
});
http.listen(0, '127.0.0.1');
await once(http, 'listening');
try {
  assert.equal(model.generationBudgetMs(5), 60080);
  assert.equal(model.generationBudgetMs(200000), 900000);
  const ref = { providerID: 'local', modelID: 'flash_lite' };
  assert.deepEqual(model.pickSmallModelInProvider(catalog, 'local'), ref);
  assert.equal(model.pickSmallModelInProvider(catalog, 'opencode'), null);
  assert.deepEqual(model.parseModelRef(' team/dept/model '), { providerID: 'team', modelID: 'dept/model' });
  await assert.rejects(model.generateSmallModelText({ prompt: ' ' }), { statusCode: 400 });
  await assert.rejects(model.generateSmallModelText({ prompt: 'test' }), { statusCode: 404 });
  client.configureOpenCodeRuntimeProviders({
    buildOpenCodeUrl: () => `http://127.0.0.1:${http.address().port}/`,
    getOpenCodeAuthHeaders: () => ({}), getDefaultDirectory: () => profile,
  });
  const info = await model.describeSmallModel({
    overrideModel: 'local/flash_lite', overrideVariant: 'fast',
    outputReserveTokens(limits) { assert.deepEqual(limits, { contextTokens: 8000, outputTokenLimit: 1000 }); return 500; },
  });
  assert.equal(info.inputCharBudget, 30000);
  assert.equal(info.localEndpoint, true);
  assert.equal(info.variant, 'fast');
  assert.deepEqual(await model.listAuthenticatedProviders(), ['local']);
  const options = { model: 'local/flash_lite', selection: 'explicit-only', prompt: 'a'.repeat(5000) };
  await assert.rejects(model.generateSmallModelText({ ...options, onOverflow: 'error' }), { statusCode: 413, code: 'context-too-small' });
  await assert.rejects(model.generateSmallModelText({ ...options, variant: 'missing' }), { statusCode: 404 });
  let requests = 0;
  const result = await model.generateSmallModelText({ ...options, responseSchema: { type: 'object' }, onRequest: () => requests++ });
  assert.deepEqual(result, { ...ref, text: '{"ok":true}', source: 'request', inputTruncated: true });
  assert.equal(requests, 2);
  assert.equal(sent, 2);
  let route;
  registerSmallModelRoutes({ get() {}, post(path, handler) { assert.equal(path, '/api/small-model/generate'); route = handler; } },
    { getSmallModelService: async () => model });
  let status;
  let body;
  await route({ body: {} }, { status(value) { status = value; return this; }, json(value) { body = value; } });
  assert.equal(status, 400);
  assert.match(body.error, /Choose another model/);
  console.log('Small model priority, prompt limits, JSON retry, callbacks and route errors passed');
} finally {
  http.close();
  http.closeAllConnections();
  await rm(profile, { recursive: true, force: true });
}
