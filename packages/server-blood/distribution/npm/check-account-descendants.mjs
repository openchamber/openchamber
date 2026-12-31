import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const { buildRestartNotification } = await load('restart-notification');
const { createDescendantTagClearing } = await load('descendant-tags');
const restart = [[], ['a'], ['a', 'b']].flatMap(sessionIds =>
  [[], sessionIds].map(autoResumeSessionIds => buildRestartNotification({ sessionIds, autoResumeSessionIds })));
assert.equal(restart[0], null);
assert.equal(restart[5].kind, 'opencode-restart-resuming');
const open = new Map(['root', 'a', 'b', 'gone', 'cycle', 'foreign'].map(sessionId => [sessionId, { sessionId, nid: '1' }]));
const reads = [];
let cleared;
await createDescendantTagClearing({
  getSpacesHost: () => ({ index: { claimedBy: id => id === 'foreign' ? 'other' : 'space' } }),
  pushTags: { open, clear(tags, claims) {
    assert.notEqual(claims.get('a'), open.get('a'));
    assert.equal(claims.get('a').nid, '1');
    cleared = tags;
  } },
  async readRecord(id, directory, space, signal, missing) {
    assert.equal(directory, undefined);
    assert.equal(space, 'space');
    assert.equal(signal.aborted, false);
    reads.push(id);
    open.get('a').nid = '2';
    if (id === 'gone') { missing(); return null; }
    return { id, parentID: id === 'cycle' ? id : id === 'parent' ? 'root' : 'parent' };
  },
})('root');
assert.deepEqual(cleared, ['a', 'b', 'gone']);
assert.deepEqual(reads.sort(), ['a', 'b', 'cycle', 'gone', 'parent']);
console.log(JSON.stringify({ restart, cleared, reads }));
