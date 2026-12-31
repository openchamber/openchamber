import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const path = resolve(process.argv[2], 'build/server/lib/opencode/retired-plugins.js');
const { retireReplacedPlugins, connectReplacementProvider } = await import(pathToFileURL(path));
const old = '@openchamber/opencode-claude';
const kept = { package: 'other' };
const userConfig = { plugin: [`${old}@1.0.0`, 'keep'], plugins: [{ package: old }, kept] };
const layers = {
  userConfig, userOverrideConfig: { plugin: [old] }, paths: { userPath: 'user', userOverridePath: 'local' },
  layerErrors: [{ path: 'local', message: 'unreadable' }],
};
const writes = [];
assert.deepEqual(retireReplacedPlugins({
  readLayers: () => layers, writeLayer: (data, name) => writes.push([data, name]),
}), ['user']);
assert.deepEqual(writes, [[{ plugin: ['keep'], plugins: [kept] }, 'user']]);
assert.equal(writes[0][0].plugins[0], kept);
assert.equal(userConfig.plugins.length, 2);
const paths = [];
const options = {
  directory: '/test dir', retryMs: 1, buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  fetchImpl: async (route, init) => {
    assert.equal(init.headers.get('x-opencode-directory'), '%2Ftest%20dir');
    paths.push(route);
    if (paths.length === 1) return new Response(null, { status: 503 });
    if (init.method === 'POST') assert.deepEqual(JSON.parse(init.body), { methodID: 'claude-login' });
    return Response.json({ data: { connections: paths.length > 2 ? ['active'] : [] } });
  },
};
assert.equal(await connectReplacementProvider(options), 'connected');
assert.equal(await connectReplacementProvider(options), 'already-connected');
const base = '/api/integration/claude-agent';
assert.deepEqual(paths, [base, base, `${base}/connect/external`, base]);
console.log('Retired plugin layers, invalid override, retry and existing provider passed.');
