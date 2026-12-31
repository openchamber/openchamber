import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/openchamber-sessions/create-session.js')));
const calls = [];
const session = {
  async create(input) { calls.push(input); return { id: ' session ' }; },
  async synthetic(note) { calls.push(note); },
};
const defaults = { client: { session }, directory: '/test "path"' };
const remoteOwner = { sessionId: 'owner', hubLabel: '  Hub  ', chosenByAuto: false };
for (const options of [
  {}, { title: 'Title', titleByUser: true, model: { providerID: 'p', modelID: 'm' }, variant: 'v' },
  { operatorParentId: 'parent', authority: 'own', remoteOwner }, { remoteOwner, chosenByAuto: true },
  { remoteHubLabel: '' }, { startedByExtension: 'ext', authority: 'ignored' },
]) {
  assert.equal(await api.createSession({ ...defaults, ...options }), 'session');
}
assert.equal(calls[2].permissions, api.OPERATOR_CHILD_RULES);
assert.equal(calls[3].metadata.parentSessionID, 'parent');
assert.equal(calls[4].metadata.openchamber.remoteOwner.chosenByAuto, undefined);
assert.equal(remoteOwner.chosenByAuto, false);
const custom = { ...api.OPERATOR_CHILD_RULES[0], resource: 'specific' };
const filtered = api.withoutOperatorChildRules([...api.OPERATOR_CHILD_RULES, custom]);
assert.deepEqual(filtered, [custom]);
assert.equal(filtered[0], custom);
assert.deepEqual(api.withoutOperatorChildRules(null), []);
await assert.rejects(api.createSession({ ...defaults, client: { session: { create: async () => ({ id: ' ' }) } } }), /failed to create session/);
console.log(createHash('sha256').update(JSON.stringify(calls)).digest('hex'));
