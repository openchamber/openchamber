import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/event-stream', `${name}.js`)));
const { resolveDeltaCoalesceWindowMs, createDeltaCoalescer } = await load('delta-coalescer');
const { createDeltaHold } = await load('delta-hold');
const warnings = [];
for (const [value, expected] of [['', 50], ['0', 0], [' 1000 ', 1000], ['2.5', 50]]) {
  assert.equal(resolveDeltaCoalesceWindowMs({ OPENCHAMBER_EVENT_DELTA_COALESCE_MS: value }, text => warnings.push(text)), expected);
}
assert.deepEqual(warnings, ['[event-stream] Ignoring OPENCHAMBER_EVENT_DELTA_COALESCE_MS="2.5": expected 0-1000']);
const event = (delta, nodeId = 'a') => {
  const payload = { type: 'session.text.delta', data: { assistantMessageID: 'm', delta } };
  return { payload, envelope: { payload, nodeId } };
};
const output = [];
const cleared = [];
let timer;
const queue = createDeltaCoalescer({
  now: () => 10, emit: e => output.push(e), maxPendingChars: 4,
  setTimer(fn, ms) { assert.equal(ms, 50); timer = fn; return 0; },
  clearTimer(id) { cleared.push(id); },
});
const first = event('1');
const other = event('b', 'b');
const last = event('2');
queue.push(first);
queue.push(event('🐱'));
queue.push(other);
assert.deepEqual(queue.pendingSize(), { keys: 2, chars: 3 });
queue.push(last);
assert.deepEqual(cleared, [0]);
assert.equal(output[0], first);
assert.equal(output[1], other);
assert.equal(output[2].payload.data.delta, '🐱2');
assert.equal(output[2].payload, output[2].envelope.payload);
assert.equal(last.payload.data.delta, '2');
queue.push(first);
timer();
assert.equal(output[3], first);
assert.deepEqual(cleared, [0]);
const hold = createDeltaHold({ emit: e => output.push(e), reasoningLive: false });
hold.push(first, 'held');
hold.push(last, 'reasoning');
assert.equal(output.length, 5);
hold.setReasoningLive(true);
assert.equal(output[5], last);
const { createDeltaVisibility } = await load('delta-visibility');
const classify = createDeltaVisibility();
const frame = (type, delta) => ({ type: `session.${type}`, data: { assistantMessageID: 'm', delta } });
assert.equal(classify(frame('reasoning.delta', 'x')), 'reasoning');
assert.equal(classify(frame('text.started')), 'now');
for (const [piece, expected] of [['intro', 'held'], ['\n\n', 'now'], ['```\n', 'held'], ['# h\n', 'held'], ['```\n', 'now'], ['- ', 'now']]) {
  assert.equal(classify(frame('text.delta', piece)), expected);
}
assert.equal(classify(frame('tool.input.started')), 'now');
assert.equal(classify(frame('tool.input.delta', '{"filePath": "frag')), 'held');
assert.equal(classify(frame('tool.input.delta', 'ment"')), 'now');
assert.equal(classify(frame('tool.input.delta', ',"path":"second"}')), 'held');
const { createSseOutput, takeDeltaHold } = await load('sse-output');
const headers = { 'x-openchamber-deltas': 'visible' };
assert.equal(takeDeltaHold(headers), true);
assert.deepEqual(headers, {});
const written = [];
const result = Promise.resolve(false);
const stream = createSseOutput(chunk => { written.push(chunk); return result; }, true);
const raw = `id: 1\ndata: ${JSON.stringify(frame('text.started', '🐱'))}\n\n`;
const bytes = Buffer.from(raw);
const middle = bytes.indexOf('🐱') + 1;
stream.push(bytes.subarray(0, middle));
assert.equal(stream.push(bytes.subarray(middle)), result);
stream.pushBlock('tail');
assert.equal(stream.end(), result);
assert.deepEqual(written, [raw, 'tail']);
console.log('Delta grouping, UTF-16 limits, timer cancellation and envelope identity passed.');
