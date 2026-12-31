import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/guests/provider-accounts.js';
async function exercise(file) {
  const { createProviderAccounts, registerProviderAccountRoutes, ProviderAccountsError } = await import(pathToFileURL(file));
  const trace = [];
  let selected = 'one';
  const upstream = createServer((req, res) => {
    trace.push([req.method, req.url, req.headers['x-opencode-directory']]);
    const data = rows => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ location: {}, data: rows }));
    };
    if (req.url === '/api/plugin') return data([{ id: 'ready' }]);
    if (req.url === '/api/provider') return data(['a', 'b'].map(id => ({ id, name: id, integrationID: 'common' })));
    if (req.url === '/api/credential') return data(['one', 'two'].map(id => ({
      id, label: id, active: selected === id, integrationID: 'common', value: { type: 'key', key: 'synthetic' },
    })));
    if (req.url.endsWith('/activate') && req.method === 'POST') {
      selected = req.url.split('/')[3];
      return res.writeHead(204).end();
    }
    res.writeHead(404).end();
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  let base = `http://127.0.0.1:${upstream.address().port}`;
  const api = createProviderAccounts({
    buildOpenCodeUrl: () => base, getDefaultDirectory: async () => '/work here', getOpenCodeAuthHeaders: () => ({}),
    getAccountWrites: () => ({ withAccountWrite: run => run(), noteAccountSwitch: id => trace.push(['switch', id]) }),
  });
  const app = express();
  registerProviderAccountRoutes(app, api);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const groups = await api.list();
    assert.equal(groups[0].accounts, groups[1].accounts);
    assert.deepEqual(groups[0].accounts[0], { id: 'one', label: 'one', active: true, plan: null });
    const target = { providerId: 'a', accountId: 'two' };
    assert.equal(await api.activate(target, async () => false), 'refused');
    assert.equal((await api.activate({ ...target, expectedActiveAccountId: 'two' }, async () => true)).status, 'stale');
    assert.equal((await api.activate(target, async () => true)).status, 'activated');
    assert.equal(selected, 'two');
    const post = async id => (await fetch(`http://127.0.0.1:${server.address().port}/api/credential/${id}/activate`, { method: 'POST' })).status;
    assert.equal(await post('missing'), 404);
    assert.equal(await post('one'), 204);
    assert.equal(selected, 'one');
    await assert.rejects(api.activate(target, async () => { base += '/changed'; return true; }), ProviderAccountsError);
    return trace;
  } finally { server.close(); upstream.close(); }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Scoped provider client, shared safe metadata, stale and refused switches, user route and server change match');
