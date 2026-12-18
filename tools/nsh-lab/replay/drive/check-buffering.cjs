'use strict';
// This is a characterization of the sealed plain renderer, never a streaming pass.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function buffering(receipt) {
  const pieces = ['Proof-alpha: partial text.', ' Proof-beta: same message.', ' Proof-gamma: finished.'];
  const answer = pieces.join('');
  const {controls, events, missingSnapshots, snapshots, session, part} = receipt;
  assert.equal(receipt.scenario, 'plain');
  assert.equal(receipt.version, 'opencode v2.6.0');
  assert.deepEqual(receipt.network, ['lo']);
  assert.deepEqual(receipt.browserErrors, []);
  assert.equal(receipt.eventError, undefined);
  assert.equal(receipt.passed, undefined);
  assert.match(receipt.error, /^AssertionError .*NSH did not render all pre-finish fragments/);
  assert.deepEqual(receipt.pieces, pieces);
  assert.deepEqual(controls.map(c => c.method), ['llm.chunk', 'llm.chunk', 'llm.chunk', 'llm.finish']);
  assert.deepEqual(controls.slice(0, 3).map(c => c.text), pieces);
  const finish = controls[3].at;
  const stream = events.filter(e => e.type.startsWith('session.text.') && e.data.sessionID === session);
  assert.ok(session && part.assistantMessageID && Number.isInteger(part.ordinal));
  assert.deepEqual(stream.map(e => e.type), ['session.text.started', 'session.text.delta',
    'session.text.delta', 'session.text.delta', 'session.text.ended']);
  assert.ok(stream.every(e => e.data.assistantMessageID === part.assistantMessageID && e.data.ordinal === part.ordinal));
  assert.deepEqual(missingSnapshots.map(s => s.index), [0, 1, 2]);
  for (const [index, miss] of missingSnapshots.entries()) {
    const delta = stream[index + 1];
    assert.equal(delta.data.delta, pieces[index]);
    assert.ok(controls[index].at <= delta.at && delta.at <= miss.at && miss.at < controls[index + 1].at);
    assert.match(miss.message, /^Timeout: /);
    assert.match(miss.text, /Run the synthetic streaming proof\./);
    assert.doesNotMatch(miss.text, /Proof-|partial text\.|same message\.|finished\./);
  }
  assert.ok(stream[4].at >= finish);
  assert.equal(stream[4].data.text, answer);
  assert.equal(snapshots.length, 1);
  const [last] = snapshots;
  assert.equal(last.label, 'finished');
  assert.ok(last.at >= finish && last.count === 1 && last.text.split(answer).length === 2);
  for (const piece of pieces) assert.equal(last.text.split(piece.trim()).length, 2);
  const replies = receipt.messages.filter(m => m.type === 'assistant');
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, part.assistantMessageID);
  assert.equal(replies[0].finish, 'stop');
  assert.deepEqual(replies[0].content, [{type:'text', text:answer}]);
}

if (require.main === module) {
  const file = process.argv[2];
  buffering(JSON.parse(fs.readFileSync(file)));
  for (const image of ['missing-1', 'missing-2', 'missing-3', 'finished']) {
    const bytes = fs.readFileSync(path.join(path.dirname(file), `${image}.png`));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  console.log('Plain buffering confirmed: 3 delivered, 0 visible before finish, 1 exact reply. Streaming failed.');
}
module.exports = {buffering};
