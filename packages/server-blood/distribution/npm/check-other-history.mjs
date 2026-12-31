import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/routing/${name}.js`)));
  const { isAutoModel, ...defaults } = await load('defaults');
  const history = await load('history');
  assert.ok(isAutoModel(defaults.AUTO_MODEL_REF));
  assert.ok(isAutoModel({ providerID: 'openchamber', modelID: 'auto' }));
  assert.ok(!isAutoModel({ providerID: 'other', id: 'auto' }));
  const text = '😀 abc  def 😀';
  const snippets = Array.from({ length: 10 }, (_, n) =>
    [history.excerptHead(text, n), history.excerptHeadTail(text, n, 2)]);
  const turns = history.turnsToHistory([{ user: { text: 'old' } }, { user: { text }, assistant: { text } }],
    { turns: 1, user: 2, answerHead: 3, answerTail: 3 });
  const calls = [];
  const signal = new AbortController().signal;
  const result = await history.loadRoutingHistory({
    signal,
    readPage: async input => {
      calls.push(input);
      if (input.cursor) return { data: [{ id: 'u', type: 'user', text: 'question' }] };
      return { data: [{ type: 'idle', id: 'done', outcome: 'succeeded' }, {
        id: 'a', type: 'assistant', finish: 'stop', time: { completed: 1 },
        content: [{ type: 'text', text: 'reply' }], model: { providerID: 'test', id: 'one' },
      }], cursor: { next: 'older' } };
    },
  });
  assert.equal(result.history.length, 2);
  assert.equal(calls.length, 2);
  return { defaults, snippets, turns, calls, result };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Public routing constants, UTF-16 excerpts, message pagination and history match');
