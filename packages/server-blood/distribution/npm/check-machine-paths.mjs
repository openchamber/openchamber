import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(join(resolve(consumer), 'consumer.mjs'));
const installed = file => require.resolve(`@openchamber/web/server/lib/nodes/${file}.js`);
const oracle = file => resolve(reference, 'lib/nodes', `${file}.js`);
async function exercise(root) {
  const load = name => import(pathToFileURL(root(name)).href);
  const paths = await load('paths');
  const fields = await load('path-fields');
  const id = 'aabbccddeeff';
  const local = '/nodes/aabbccddeeff/work';
  const foreign = '/nodes/001122334455/work';
  const parsed = ['/', '/home', 'C:\\Users\\é', 'D:', '/🐈', '/relative/'].map(path => paths.parseNodeKey(paths.nodeKeyOf(id, path)));
  const location = { directory: '/work', project: { directory: 'C:\\test' } };
  const source = { type: 'session.moved', location, data: { info: { location } } };
  const event = paths.adaptEventPayload(id, source);
  assert.equal(paths.eventDirectoryOf(event), local);
  assert.equal(location.directory, '/work');
  const withoutLocation = {};
  assert.equal(paths.adaptSessionRecord(id, withoutLocation), withoutLocation);
  const route = fields.bodyRouteOf('post', '/api/git/integrate/start');
  assert.equal(fields.BODY_PATH_FIELDS.includes(route), true);
  const original = { plan: { repoRoot: local }, state: { tempWorktreePath: local } };
  const translated = fields.translateBody(id, route, original);
  assert.equal(translated.body.plan.repoRoot, '/work');
  assert.equal(original.plan.repoRoot, local);
  const commit = fields.bodyRouteOf('post', '/api/git/commit');
  const files = fields.translateBody(id, commit, { files: [local, 2, null, '/tmp'] });
  assert.deepEqual(fields.translateBody(id, commit, { files: [local, foreign] }), { ok: false });
  const query = new URLSearchParams([['directory', local], ['q', 'yes'], ['path', local], ['path', foreign]]);
  assert.equal(fields.translateQuery(id, query), false);
  assert.deepEqual(query.getAll('path'), [local, foreign]);
  return { parsed, event, translated, files, query: query.toString(), routes: fields.BODY_PATH_FIELDS,
    blocked: [foreign, '/spaces/demo', '/nodes', '/nodes/bad', local].map(value => fields.machinePathFor(id, value)) };
}
assert.deepEqual(await exercise(installed), await exercise(oracle));
console.log('Node keys, nested paths, route identity, mixed file lists and partial query translation match');
