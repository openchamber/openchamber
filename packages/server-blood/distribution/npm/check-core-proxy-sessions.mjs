import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/proxy-sessions.js')));
const cursor = { next: 'a' };
const location = { directory: '/test' };
const original = { id: 's', location, private: true, time: { created: 4 },
  metadata: { openchamber: { knowledge_context_delivered: 'legacy', other: 2 } },
  revert: { messageID: 'a', partID: 1, snapshot: 'private' } };
const projected = api.sanitizeSessionListPayload({ data: [original, null], cursor });
assert.equal(projected.cursor, cursor);
assert.equal(projected.data[0].location, location);
assert.deepEqual(projected.data, [{ id: 's', location, time: { created: 4 },
  metadata: { openchamber: { other: 2 } }, revert: { messageID: 'a' } }, null]);
assert.deepEqual(api.sanitizeSessionListPayload([original]), [projected.data[0]]);
assert.equal(api.sanitizeSessionListPayload(original), original);
assert.equal(api.applyOwnedArchiveState(original, { s: null }), original);
const archived = api.applyOwnedArchiveState(original, { s: 7 });
assert.equal(archived.time.archived, 7);
assert.equal(archived.metadata, original.metadata);
assert.deepEqual(api.applyOwnedArchiveState(archived, { s: null }), original);
console.log('session redaction, cursor identity and archive restoration passed');
