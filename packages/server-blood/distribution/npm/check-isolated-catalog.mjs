import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/spaces/${name}.js`)));
const { catalogWindowOf, createHostCatalog, addressThroughWindow, headerOfCatalogPackage } = await load('host-catalog');
const { createModelGrants } = await load('model-grants');
const { SpaceError } = await load('errors');
const root = '@opencode/ai/providers/';
const baseURL = 'https://models.example/api/v1';
const item = { id: 'models', package: `${root}openai-compatible`, baseURL };
const output = [];
for (const name of ['openai', 'anthropic/messages', 'google', 'openrouter', 'custom', 'fireworks', 'minimax', 'google?']) {
  output.push(headerOfCatalogPackage(root + name));
}
for (const url of [null, `${baseURL}/chat`, 'https://models.example/api/v2', 'https://models.example/other',
  'https://example.org/api', 'http://models.example/api', `${baseURL}?q=1`, 'invalid']) {
  const window = catalogWindowOf({ ...item, models: [{ baseURL: url }] });
  output.push(window, window && addressThroughWindow(baseURL, window.upstream, 'http://localhost:9000/'));
}
const reads = [];
const readStoredKey = async id => { reads.push(id); return id === 'source' ? 'fixture' : null; };
const catalog = createHostCatalog({
  readCatalog: async () => ({
    providers: [null, { ...item, integrationID: 'source', settings: { baseURL }, headers: { team: 'example' } },
      { id: 'openai' }, { id: 'opencode' }],
    models: [{ id: 'm', providerID: item.id, settings: { baseURL: `${baseURL}/chat` } }, {}],
  }),
  readStoredKey, hasStoredLogin: async id => id === 'openai',
});
assert.equal(catalog.readStoredKey, readStoredKey);
const model = createModelGrants({ hostCatalog: catalog, readHostSecret: () => undefined });
output.push(await catalog.read('models', null), await model.listCatalogProviders(null));
const stored = { kind: 'model', provider: 'models', secret: { kind: 'stored' } };
const { grant, window } = await model.modelGrantOf(stored, null);
assert.equal(window.secret, 'fixture');
assert.equal('secret' in grant, false);
output.push(grant, window.headers, [...await model.catalogDefinitionsOf([grant], null)]);
for (const provider of ['openai', 'opencode', 'missing']) {
  await assert.rejects(model.modelGrantOf({ ...stored, provider, upstream: baseURL }, null), error => {
    assert(error instanceof SpaceError);
    output.push(error.code, error.message);
    return true;
  });
}
const host = await load('host-providers');
for (const url of ['http://localhost:9000/v1', 'https://models.example/', 'http://[::1]:4000', 'invalid']) {
  output.push(host.windowUpstreamOf(url), host.isLoopbackUrl(url));
}
const providers = host.createHostProviders({
  hostEnvironment: { TEST_VALUE: 'fixture' },
  readLayers: () => ({
    userConfig: { providers: { custom: { package: item.package, name: 'User' } } },
    userOverrideConfig: {}, customConfig: {},
    projectConfig: { providers: { custom: {
      package: item.package, name: 'Project', env: ['TEST_VALUE'], settings: { baseURL }, models: { m: {} },
    } } },
  }),
});
const custom = await providers.read('custom', null);
assert.equal(custom.name, 'Project');
assert.equal(custom.key, 'fixture');
output.push(await providers.list(null), host.headerOfProvider({ ...custom, models: { m: { package: `${root}anthropic` } } }));
console.log(JSON.stringify({ output, reads }));
