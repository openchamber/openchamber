import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const installed = name => require.resolve(`@openchamber/web/server/lib/nodes/${name}.js`);
const load = path => import(pathToFileURL(path));
const id = 'abcdef123456';
const root = '/api/openchamber/nodes';

async function exercise(file) {
  const { registerNodesRoutes, NODES_ROUTE } = await load(file('http'));
  const { registerSatelliteBindingRoutes } = await load(file('satellites-routes'));
  const { SatelliteError } = await load(file('satellites'));
  const { NodeError } = await load(file('errors'));
  assert.equal(NODES_ROUTE, root);
  const trace = [];
  const log = (name, answer) => async (...args) => {
    trace.push([name, ...args.filter(arg => !arg?.headers)]);
    return answer instanceof Function ? answer(...args) : answer;
  };
  let reach = 'online', blocked = false, local = true, launch = 'http://launch.test', problem = null;
  const node = { id, serverId: 'server', source: 'account', reach: 'refused', errorCode: 'node_refused' };
  const host = {
    list: log('list', () => { if (problem) throw problem; return [node]; }),
    add: log('add', input => ({ node, updated: input.method === 'password' })),
    link: log('link', target => target ? null : node), retry: log('retry', target => target === id ? node : null),
    isKnown: log('known', target => target === id), reachOf: () => reach,
    rename: log('rename', node), setAuto: log('auto', null), setAgents: log('agents', node),
    remove: log('remove', target => target === id ? { removed: true } : null),
  };
  const app = express();
  registerNodesRoutes(app, {
    express, getHost: () => blocked ? null : host, blockedMessage: 'blocked', localName: () => 'desk',
    previews: { open: log('preview', 4100) }, domainPreviews: { open: log('domain', () => launch) },
    isHubCaller: async req => Boolean(req.headers.transit), isHubComputer: async () => local,
    setSlots: log('slots'), setIcon: log('icon'), chooseAuto: log('choose', { target: null, passed: [] }),
    renewAccountNode: log('renew', { id, reach: 'online' }),
  });
  let refusal = null;
  const bindings = { bind: log('bind', () => { if (refusal) throw refusal; return ['bound']; }), unbind: log('unbind', []) };
  registerSatelliteBindingRoutes(app, { express, getBindings: () => blocked ? null : bindings, blockedMessage: 'blocked',
    isProjectDirectory: async path => path === '/project' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = async (method, path, body, headers = {}) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}${root}${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body),
    });
    trace.push([method, path, answer.status, answer.headers.get('cache-control'), await answer.json()]);
    return answer.status;
  };
  try {
    assert.equal(await call('GET', ''), 200);
    for (const code of ['invalid_link', 'wrong_password', 'pairing_refused', 'pairing_rate_limited', 'machine_key_changed',
      'ssh_not_connected', 'ssh_failed', 'unlisted']) {
      problem = new NodeError(code, code);
      await call('GET', '');
    }
    problem = new Error('disk');
    assert.equal(await call('GET', ''), 500);
    assert.equal(await call('POST', '', { method: 'ssh', destination: ' box ', port: 22, command: '' }), 201);
    assert.equal(await call('POST', '', { method: 'password', url: 'http://box', password: '' }), 200);
    assert.equal(await call('POST', '', { method: 'pairing', link: ' ' }), 400);
    await call('POST', '/link', {});
    await call('POST', '/link', { id: 'bad' });
    const preview = { directory: `/nodes/${id}/home/app`, port: 3000 };
    assert.equal(await call('POST', '/preview-listeners', preview), 200);
    assert.equal(await call('POST', '/preview-listeners', { ...preview, directory: '/home/app' }), 400);
    assert.equal(await call('POST', '/preview-listeners', { ...preview, directory: '/nodes/fedcba654321/app' }), 404);
    local = false;
    assert.equal(await call('POST', '/preview-listeners', preview), 200);
    assert.equal(await call('POST', '/preview-listeners', preview, { transit: '1' }), 403);
    launch = null;
    assert.equal(await call('POST', '/preview-listeners', preview), 403);
    reach = 'refused';
    assert.equal(await call('POST', '/preview-listeners', preview), 503);
    await call('POST', '/auto', { directory: '/project' });
    await call('POST', '/auto', {});
    assert.equal(await call('PATCH', `/${id}`, { icon: 'server', name: ' Desk ', slots: 3 }), 200);
    assert.equal(await call('PATCH', `/${id}`, { name: 'Desk', auto: false }), 404);
    assert.equal(await call('PATCH', '/fedcba654321', { slots: 2 }), 404);
    assert.equal(await call('PATCH', `/${id}`, { slots: 65 }), 400);
    assert.equal(await call('POST', `/${id}/retry`), 200);
    assert.equal(await call('POST', '/bad/retry'), 404);
    assert.equal(await call('DELETE', `/${id}?pending=1`), 200);
    assert.equal(await call('DELETE', '/fedcba654321'), 404);
    const source = { directory: ' /project ', files: ['.env'] };
    assert.equal(await call('PUT', `/${id}/satellite`, source), 200);
    assert.equal(await call('PUT', `/${id}/satellite`, { ...source, directory: '/other' }), 400);
    refusal = new SatelliteError('no_origin', 'none', 409);
    assert.equal(await call('PUT', `/${id}/satellite`, source), 409);
    refusal = new Error('');
    assert.equal(await call('PUT', `/${id}/satellite`, source), 500);
    assert.equal(await call('DELETE', `/${id}/satellite?identity=forge.test/a`), 200);
    assert.equal(await call('DELETE', `/${id}/satellite`), 400);
    blocked = true;
    assert.equal(await call('GET', ''), 403);
    assert.equal(await call('PUT', `/${id}/satellite`, source), 403);
    return trace;
  } finally { server.close(); server.closeAllConnections(); }
}
assert.deepEqual(await exercise(installed), await exercise(name => resolve(reference, 'lib/nodes', `${name}.js`)));
console.log('Machine routes match across enrollment, previews, changes, retry, removal, project bindings and policy');
