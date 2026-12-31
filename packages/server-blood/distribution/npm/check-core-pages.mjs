import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const page = await load('session-list-records');
const { machineMcpUpdate, publicMachineMcp } = await load('machine-mcp');
const { createTurnStartReader } = await load('turn-start');
const req = { get: key => key === 'x-openchamber-machine-head' ? '0123456789ab' : undefined };
assert.deepEqual(page.planSessionPage(req, '/a?limit=9', true, assert.fail), {
  merge: true, machineId: '0123456789ab', limit: 9, path: '/a?limit=1',
});
assert.equal(page.planSessionPage({ ...req, url: '/a?origin=own' }, '/a', true, assert.fail).merge, false);
assert.equal(page.planSessionPage({ get() {} }, '/a?limit=bad', true, n => n * 2).path, '/a?limit=200');
const archived = { id: 'old', parentID: 'p', time: { archived: 1 } };
const children = [{ id: 'a', parentID: 'p' }, archived];
assert.equal(page.rootsOnlyWhenAsked('1', children)[0], archived);
const full = { data: children, cursor: { prev: 'before', next: 'after' } };
assert.equal(page.withoutCursorPastTheEnd(full, '/a?limit=2'), full);
assert.deepEqual(page.withoutCursorPastTheEnd(full, '/a?limit=3').cursor, { prev: 'before' });
assert.deepEqual(page.rootsOnlyWhenAsked('1', full).data, [archived]);
const existing = { type: 'remote', headers: { format: 'text' }, oauth: { scope: 'test' } };
assert.equal(publicMachineMcp(existing).oauth, undefined);
assert.equal(publicMachineMcp({ oauth: false }).oauth, false);
assert.throws(() => machineMcpUpdate(existing, { type: 'local' }), /change its type/);
assert.throws(() => machineMcpUpdate(existing, { url: 'https://example.invalid' }), /destination/);
assert.deepEqual(machineMcpUpdate(existing, { headers: { locale: 'uk' }, oauth: {}, url: '', timeout: 1 }), {
  timeout: 1, headers: { format: 'text', locale: 'uk' },
});
let infinite = false;
let calls = 0;
const reader = createTurnStartReader({
  buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  fetchImpl: async url => {
    calls++;
    const row = (type, created) => ({ type, time: { created } });
    if (infinite || url.endsWith('?limit=50&order=desc')) {
      return Response.json({ data: Array(50).fill(row('assistant', 9)), cursor: { next: 'a b' } });
    }
    assert.equal(url, '/api/session/a%2Fb/message?limit=50&cursor=a+b');
    return Response.json({ data: [row('user', 8), row('model-switched', 7), row('idle', 6), row('user', 5)], cursor: {} });
  },
});
assert.equal(await reader.readTurnStart('a/b'), 8);
infinite = true;
assert.equal(await reader.readTurnStart('a/b'), null);
assert.equal(calls, 12);
console.log('Page ownership, limits, archived children, MCP destination guards and bounded turn scans passed.');
