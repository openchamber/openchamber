import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/session-assist');
const { excerpt, loadAssistContext, newestContentId } = await import(pathToFileURL(resolve(root, 'context.js')));
assert.equal(excerpt('1234567890'.repeat(4), 22), '12\n[Content omitted]\n0');
const marker = { type: 'idle', id: 'idle', outcome: 'succeeded' };
const reply = {
  id: 'reply', type: 'assistant', finish: 'stop', time: { completed: 10 },
  content: [{ type: 'text', text: ' Answer ' }], snapshot: { files: ['one', 'two', 'one'] },
};
const request = {
  type: 'user', id: 'user', text: 'text',
  metadata: { openchamberContext: { kind: 'code-comment', code: 'a\nb', text: ' Check ', fileLabel: 'abc', startLine: 3 } },
};
assert.equal(newestContentId([marker, reply]), 'reply');
const signal = new AbortController().signal;
const calls = [];
const result = await loadAssistContext({
  signal,
  readPage: async input => {
    calls.push(input);
    if (!input.cursor) return { data: [marker, reply], cursor: { next: 'older' } };
    return { data: [reply, request] };
  },
});
assert.deepEqual(calls, [{ limit: 50, cursor: undefined }, { limit: 50, cursor: 'older' }]);
assert.equal(result.turns.length, 1);
const [turn] = result.turns;
assert.equal(turn.assistant, result.last);
assert.equal(turn.assistant.text, 'Answer');
assert.equal(turn.user.authored, 'Check');
assert.equal(turn.user.text, 'Attached code-comment (abc, lines 3-3):\n> a\n> b\n\nUser comment:\nCheck');
assert.deepEqual(turn.changedFiles, new Set(['one', 'two']));
assert.equal(await loadAssistContext({ signal, readPage: async () => ({ data: [request, reply] }) }), null);
await assert.rejects(loadAssistContext({ signal, readPage: async () => ({ data: [], cursor: { next: 'same' } }) }), /made no progress/);
const controller = new AbortController();
await assert.rejects(loadAssistContext({
  signal: controller.signal, readPage: async () => { controller.abort(); return { data: [reply, request] }; },
}), { name: 'AbortError' });
console.log('Assist pagination, repeated cursors, attachments, completed tail, identity and cancellation passed.');
