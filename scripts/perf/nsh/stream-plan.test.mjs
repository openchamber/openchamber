import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildPlan, cutoff, until } from './stream-plan.mjs';
import { readApi } from './stream-api.mjs';
import { startStream } from './stream.mjs';
import { serverEnvironment } from './server.mjs';
import allowed from './requests.cjs';
import { lifetime } from './lifetime.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

test('only Blood can read the replay; Electron can read Blood but cannot start tools', async t => {
  const data = { sessions: [], timelineSessions: [], timeline: () => [] };
  const { root, profile, finish } = lifetime();
  t.after(finish);
  const directory = join(root, 'home/projects/lead');
  mkdirSync(directory, { recursive: true });
  const stream = await startStream({ root, data, mode: 'off' });
  t.after(() => stream.close());
  const inputs = { root, directory, stream, profile, dist: join(root, 'dist') };
  const env = serverEnvironment(inputs);
  assert.equal(env.OPENCHAMBER_LOCAL_DIRECTORY, directory);
  assert.throws(() => serverEnvironment({ ...inputs, directory: profile }));
  const port = Number(new URL(stream.url).port) === 40001 ? 40002 : 40001;
  const api = `http://127.0.0.1:${port}`;
  const core = `${stream.url}/api/session`;
  const get = url => allowed({ url, method: 'GET' }, port);
  assert.equal(get(core), false);
  assert.equal(get(`${api}/api/session`), true);
  assert.equal(get(`ws://127.0.0.1:${port}/api/global/event/ws`), true);
  assert.equal(get(`${api}/api/terminal`), false);
  assert.equal(get('https://example.invalid/api/session'), false);
  assert.equal(allowed({ url: `${api}/api/session`, method: 'POST' }, port), false);
  assert.equal(allowed({ url: `${api}/api/openchamber/control`, method: 'POST',
    uploadData: [{ bytes: Buffer.from('{"action":"session.create"}') }] }, port), false);
  assert.equal(env.OPENCHAMBER_LOCAL_OPENCODE_BINARY, undefined);
  assert.equal(env.OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE, '1');
  assert.equal((await fetch(core, { headers: { authorization: `Bearer ${env.OPENCHAMBER_LOCAL_TOKEN}` } })).status, 401);
  const headers = { authorization: env.OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION };
  assert.equal((await fetch(core, { headers })).status, 200);
  assert.equal((await fetch(core, { headers, method: 'POST' })).status, 405);
  assert.throws(() => serverEnvironment({ ...inputs, stream: { ...stream, url: 'http://example.invalid:8000' } }));
});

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
