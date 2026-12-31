import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { batchSchema, wakeChoice, storedChoice } = await import(pathToFileURL(resolve(process.argv[2], 'lib/watch/contracts.js')));
const choice = { group: 'pair', total: 2 };
assert.deepEqual(wakeChoice.parse(choice), choice);
assert.equal(wakeChoice.safeParse({ ...choice, total: 1 }).success, false);
assert.deepEqual(storedChoice.parse({ group: ' pair ', total: 1 }), { group: 'pair', total: 1 });
assert.equal(storedChoice.safeParse({ ...choice, total: 201 }).success, false);
const batch = {
  sessionID: 'ses_a', id: 'm', text: 'result', description: 'done', sealed: true,
  silence: { poolId: 'p', at: 4 },
  parts: [{ text: 'question', pending: { poolId: 'p', key: 'task', attempt: 2, question: 'next?' } }],
  metadata: { source: 'openchamber-watch', watchId: 'w', batchId: 'm', count: 1, kind: 'batch' },
};
assert.deepEqual(batchSchema.parse(batch), batch);
assert.equal(batchSchema.safeParse({ ...batch, parts: [{ text: 'question', pending: {} }] }).success, false);
console.log('Stored and public group sizes, sealed batches, silence and pending questions match');
