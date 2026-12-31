import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/opencode/synthetic-conflict.js');
const { sendSyntheticWithConflictRecovery: deliver, isSyntheticConflictError: conflict, formatSyntheticConflictWarning: format } = await import(pathToFileURL(file));
assert.equal(conflict(Object.assign(() => {}, { statusCode: 409 })), true);
assert.equal(conflict({ status: '409' }), false);
const failure = Object.assign(new Error('conflict'), { _tag: 'ConflictError' });
const events = [];
const calls = [];
const options = {
  async send(id) { calls.push(id); if (id === 'old') throw failure; },
  async rotateId(id) { assert.equal(id, 'old'); return 'new'; },
  onConflict: event => events.push(event), now: () => 0,
};
assert.equal(await deliver('old', options), 'recovered');
assert.deepEqual(calls, ['old', 'old', 'new']);
assert.deepEqual(events.map(event => event.stage), ['reconcile', 'rotate']);
assert.equal(format('send', { sessionID: 's', entityId: 'item' }, events[1]),
  '[send] synthetic delivery confirmed HTTP 409 ID conflict; rotating message ID (entityId=item sessionID=s previousMessageID=old messageID=new status=409 at=1970-01-01T00:00:00.000Z)');
assert.equal(await deliver('old', { ...options, isCurrent: () => false }), 'aborted');
await assert.rejects(deliver('old', { ...options, rotateId: undefined }), error => error === failure);
assert.deepEqual(events.at(-1), { stage: 'unresolved', messageId: 'old', rotated: false, at: 0 });
await assert.rejects(deliver('old', { ...options, send: async () => { throw failure; } }), error => error === failure);
assert.deepEqual(events.at(-1), { stage: 'unresolved', messageId: 'new', rotated: true, at: 0 });
let retries = 0;
assert.equal(await deliver('old', { ...options, send: async () => { if (!retries++) throw failure; } }), 'reconciled');
assert.equal(events.at(-1).stage, 'reconciled');
assert.equal(await deliver('old', { send: async () => false }), 'aborted');
const other = new Error('other');
await assert.rejects(deliver('old', { send: async () => { throw other; } }), error => error === other);
console.log('Synthetic conflict retry, rotation, abort, formatting and original error identity passed.');
