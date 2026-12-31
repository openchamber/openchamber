import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const folders = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters/folder-sessions.js'))
  : '@openchamber/web/server/lib/account-sync/adapters/folder-sessions.js');
const machine = { name: 'local', serverId: null };
const pin = { at: 1, list: null };
const snapshot = { foldersMap: { '/a': [{ sessionIds: ['own', 'foreign'], sessionSources: { foreign: 'other' } }] } };
const session = { directory: '/a', title: 'test', archived: null, hidden: false, parentID: null, pin: null };
const entries = [
  { ...session, id: 'foreign' }, { ...session, id: 'own' },
  { ...session, id: 'hidden', hidden: true, pin }, { ...session, id: 'archived', archived: 0, pin },
  { ...session, id: 'child', parentID: 'own', pin },
  { ...session, id: 'other', directory: '/b', pin },
  { ...session, id: 'linked', directory: '/checkout/test', pin },
];
const calls = [];
const result = await folders.ownMachineSessions(snapshot, ['/a', '/b'], entries.values(), 'this', machine,
  async root => { calls.push(root); return root === '/a' ? ['/checkout'] : []; });
assert.deepEqual(calls, ['/a', '/b']);
assert.deepEqual(Object.keys(result.get('/a').sessions), ['own', 'linked']);
assert.deepEqual(Object.keys(result.get('/b').sessions), ['other']);
assert.equal(result.get('/a').machine, machine);
assert.equal(result.get('/a').sessions.linked.pin, pin);
assert.equal(result.get('/a').sessions.own.pin, null);
console.log(Buffer.from(folders.machineSessionsItem(result.get('/a')).body).toString());
