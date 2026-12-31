import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/session-lead/metadata.js')));
const legacy = api.readLead({ openchamber: { lead: { at: 1, digest: {
  needsYou: ['A 🧭', { question: 'Where?', options: ['Here', 'There'], recommended: 'Here' }],
  now: ['Reading'], news: ['first', { text: 'second', at: 3 }], updatedAt: 2,
} } } });
assert.equal(legacy.digest.news[0].at, 2);
assert.equal(api.readLead({ openchamber: { lead: legacy } }, 'parent'), null);
const open = { close: false, title: 'Storage', about: 'A project needs a decision on its storage format.', question: 'Which?' };
const generated = api.parseDigestInput({ questions: [open] }).changes;
const card = generated.questions[0];
assert.equal(card.id, `q-${createHash('sha256').update(JSON.stringify([open.title, open.about, open.question, null, null, null, null])).digest('hex').slice(0, 20)}`);
assert.equal(card.generated, true);
const clash = { ...card, generated: undefined, title: 'Other', at: 1 };
const merged = api.applyDigestChanges({ digest: { questions: [clash], tracks: [], suggestions: [] } }, generated, 2);
assert.equal(merged.digest.questions[1].id, `${card.id}-1`);
assert.equal('generated' in merged.digest.questions[1], false);
assert.deepEqual(api.applyDigestChanges(merged, generated, 3).digest.questions, merged.digest.questions);
assert.ok(api.parseDigestInput({ questions: [{ ...open, options: ['A'] }] }).error);
const q = {
  id: 'q-1', title: '  A   decision ', about: 'A project needs a decision on its storage format.',
  question: 'Which?', options: ['One', 'One', { label: 'Two', effect: 'New format' }], recommended: 'One',
};
const input = api.parseDigestInput({
  questions: JSON.stringify([q]), tracks: [{ id: 'work', line: 'Started', title: 'Task', squadIds: ['squad_123'] }],
  suggestions: ' - Keep\n* SKIP  this',
});
assert.equal(input.changes.tracks[0].poolIds[0], 'pool_123');
const first = api.applyDigestChanges({ dismissed: ['skip this'] }, input.changes, 4);
assert.deepEqual(first.droppedSuggestions, ['SKIP this']);
const again = api.applyDigestChanges(first, input.changes, 5);
assert.equal(again.digest.questions[0].at, 4);
const key = api.answeredKey(first.digest.questions[0]);
const answered = api.answeredAfter(first, [key, 'unknown', key], []);
assert.deepEqual(answered, [key]);
const done = { ...again, answered };
assert.deepEqual(api.openDigest(done).questions, []);
const reopened = api.applyDigestChanges(done, input.changes, 6);
assert.equal(reopened.digest.questions[0].at, 6);
const edits = api.parseDigestInput({ tracks: [{ id: 'work', line: 'Finished' }] }, first.digest.tracks);
const removed = api.applyDigestChanges(done, edits.changes, 7);
assert.deepEqual(removed.answeredRemoved, ['q-1']);
const results = [legacy, input, first, again, api.digestPatch(reopened), api.digestForLead(removed.digest), removed];
for (const item of [{ id: 'INVALID' }, { about: 'short' }, { recommended: 'wrong' }, { options: ['A'] }, { title: 'x'.repeat(181) }]) {
  results.push(api.parseDigestInput({ questions: [{ ...q, ...item }] }));
}
results.push(api.parseDigestInput({ questions: [q, q] }), api.parseDigestInput({ suggestions: '[]' }),
  api.parseDigestInput({ suggestions: '[invalid' }), api.parseDigestInput({ tracks: [{ id: 'work', close: true }] }));
console.log(createHash('sha256').update(JSON.stringify(results)).digest('hex'));
