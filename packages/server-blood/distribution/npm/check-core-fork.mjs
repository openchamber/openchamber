import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/openchamber-sessions/fork-inheritance.js')));
const message = (id, createdAt) => ({ id, createdAt, role: 'user' });
const source = [message('old', 1), message('missing', 2), message('ambiguous', 3)];
const copies = [message('new', 1), message('first', 3), message('second', 3)];
const ns = {
  kind: 'operator-child', authority: {}, remoteOwner: {}, lead: {}, goal: { id: 'g', objectiveFile: true, status: 'active' },
  context_obligatory_messages: [...source, { ...message('other', 4), sessionID: 'elsewhere' }, false],
};
const metadata = { openchamber: ns };
const updates = [];
await api.applyForkInheritance({
  sourceSessionID: 'source', fork: { id: 'copy', metadata, permissions: [] },
  readMessages: async id => id === 'source' ? source : copies,
  updatePins: async (id, decide) => updates.push(decide(metadata)),
  readObjective: async () => 'target', writeObjective: async () => { throw new Error('read-only'); },
  writePermissions: async (id, rules) => updates.push([id, rules]),
  writeMetadata: async (id, patch) => updates.push(patch),
});
assert.deepEqual(updates[0].openchamber.context_obligatory_messages, [
  { ...copies[0], sessionID: 'copy' }, source[2], ns.context_obligatory_messages[3], false,
]);
assert.equal(updates[1][0], 'copy');
assert.deepEqual(updates[2].openchamber, {
  lead: null, kind: null, parentID: null, authority: null, remoteOwner: null,
  goal: { status: 'paused', statusReason: 'paused in fork', objective: 'target', objectiveFile: false },
});
const keep = { custom: true };
const decide = api.inheritedFromParentPatch({ openchamber: { rows: [{ id: 'old' }] } });
const patch = decide({ openchamber: { rows: [{ id: 'old' }, keep], report: true } });
assert.deepEqual(patch, { openchamber: { rows: [keep], report: null } });
assert.equal(patch.openchamber.rows[0], keep);
const denied = { action: 'openchamber_report', effect: 'deny' };
let saved;
await api.dropInheritedReportRule({ session: {
  get: async () => ({ permissions: [{ ...denied, effect: 'allow' }, denied] }),
  update: async input => { saved = input.permissions; },
} }, 'copy');
assert.deepEqual(saved, [denied]);
assert.equal(saved[0], denied);
const data = Array.from({ length: 100 }, (_, i) => ({ id: String(i), type: 'user', time: { created: i } }));
await assert.rejects(api.listForkMessages({ message: { list: async () => ({ data, cursor: { next: 'same' } }) } }, 'copy'), /repeated message cursor/);
console.log('fork pins, ownership, file fallback, permission identity and cursor guard passed');
