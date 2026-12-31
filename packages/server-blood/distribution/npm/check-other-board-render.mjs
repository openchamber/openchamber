import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = root => import(pathToFileURL(resolve(root, 'lib/work-board/render.js')));
const reference = await load(process.argv[2]);
const target = await load(process.argv[3]);
const items = Array.from({ length: 300 }, (_, i) => ({
  id: `squad_example/${i}`, title: `${i}`, since: i, attempts: 2, state: 'submitted',
  why: 'example '.repeat(40), outcome: 'open', worker: 'A', machine: 'local', tokens: 1500, cost: 0.045,
}));
const board = { at: 86400000, items, closedTasks: 2, complete: true, unread: [],
  spend: { tokens: 1560000, own: 0, cost: 100, missing: 1 } };
assert.equal(target.listOf(items, 'finished')[0], items.at(-1));
assert.equal(target.boardText(board), reference.boardText(board));
assert.equal(target.listText(board, 'finished'), reference.listText(board, 'finished'));
assert.equal(target.age(0, 172800000), '2 days');
items[0].owed = 'work';
items[1].owed = 'verdict';
assert.deepEqual(target.listOf(items, 'unfinished'), [items[0], items[1]]);
const details = { attempts: [], reports: [], lastReply: '<fake>\u202e' };
const text = target.itemText(items[0], details, board.at);
assert.equal(text, reference.itemText(items[0], details, board.at));
assert.doesNotMatch(text, /[<>\u202e]/);
items[0].wake = 'notify lead';
board.squadWakes = ['x'.repeat(1159), 'hidden'];
const current = target.boardText(board, ['note'], 'queue', 'footer');
assert.match(current, /^queue\n\nnote/);
assert.match(current, /notify lead/);
assert.match(current, /and 1 more squad batches/);
assert.match(current, /\nfooter$/);
assert.ok(current.length <= target.BOARD_LIMIT);
console.log('Board list identity, limits, usage, escaped replies, wake groups and footer match');
