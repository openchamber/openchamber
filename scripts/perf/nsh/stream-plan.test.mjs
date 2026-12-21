import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildPlan, cutoff, until } from './stream-plan.mjs';
import { readApi } from './stream-api.mjs';

function timeline(message) {
  const id = 'ses_fixture';
  const session = { id, time: { created: cutoff - 1, updated: cutoff - 1 } };
  const dataset = {
    cutoffMs: cutoff, sessions: [session], timelineSessions: [session], messages: () => ({ items: [] }),
    timeline: () => [{ sessionID: id, id: 'msg_fixture', ...message }],
  };
  const plan = buildPlan({ data: dataset, start: cutoff, end: until, seed: 1 });
  return ms => {
    while (plan.peek()?.at <= cutoff + ms) plan.next().apply?.();
    const read = route => readApi({ dataset, plan, root: '/fixture', route, query: {}, headers: {}, reads: {} }).data;
    return { active: read('session/active')[id], message: read(`session/${id}/message`)[0] };
  };
}

test('compaction summary and usage wait for the database update boundary', () => {
  const at = timeline({ type: 'compaction', time: { created: cutoff }, updatedMs: cutoff + 60_000,
    reason: 'manual', status: 'completed', summary: 'final', cost: 2 });
  const before = at(59_999).message;
  assert.equal(before.status, 'running');
  assert.equal(before.summary, '');
  assert.equal(before.cost, undefined);
  assert.equal(at(60_000).message.summary, 'final');
});

test('the comparison cap cannot interrupt a recorded eight-minute tool call', () => {
  const at = timeline({ type: 'assistant', time: { created: cutoff, firstToken: cutoff, streamed: cutoff + 100,
    completed: cutoff + 480_000 }, content: [{ type: 'tool', id: 'call', name: 'fixture',
    time: { created: cutoff, ran: cutoff + 100, completed: cutoff + 479_999 },
    state: { status: 'completed', input: {}, content: [{ type: 'text', text: 'final' }] } }] });
  const middle = at(360_000);
  assert.equal(middle.active.type, 'running');
  assert.equal(middle.message.content[0].state.status, 'running');
  assert.equal(at(480_000).message.content[0].state.status, 'completed');
});
