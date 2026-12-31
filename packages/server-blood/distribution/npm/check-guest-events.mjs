import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const all = ['turn-started', 'turn-finished', 'turn-failed', 'permission-asked', 'question-asked', 'session-created', 'session-deleted', 'session-archived'];
const guest = (id, content) => ({ id, name: id, packageRoot: `/${id}`, enabled: true, service: { entry: 'main.js', runtime: 'host' },
  sessionEvents: { events: all, ...(content && { content }) }, capabilityGrants: content ? ['service', 'transcript'] : ['service'] });
const settle = async () => { for (let i = 0; i < 15; i++) await new Promise(done => { setTimeout(done, 0); }); };

async function exercise(file) {
  const { createExtensionSessionEvents } = await import(pathToFileURL(file));
  const calls = [], warnings = [], timers = [];
  let clock = 100_000, id = 0, answer = async () => ({ status: 200, body: '{"ok":true}' });
  let guests = [guest('plain'), guest('reader', true)];
  const gates = new Map();
  const metadata = { one: { openchamber: { linked_issues: [{ id: 'i', kind: 'issue', url: 'https://forge.test/1', number: 3, provider: 'forge', identifier: '' },
    { id: 'x', kind: 'issue' }, null] } }, goal: { openchamber: { goal: { status: 'active' } } } };
  const runtime = createExtensionSessionEvents({
    listGuests: async () => guests, persistPath: '/x', buildOpenCodeUrl: path => `http://core.test${path}`, getOpenCodeAuthHeaders: () => ({ authorization: 'local' }),
    proxyServiceRequest: async ({ signal, ...call }) => { calls.push([call.guestId, JSON.parse(call.body), call.timeoutMs, call.idleStopMs, call.responseMax]); return answer(call); },
    fetchImpl: async url => {
      const name = new URL(url).pathname.split('/').at(-1);
      await gates.get(name);
      if (name === 'active') return Response.json({ data: {} });
      return name === 'lost' ? new Response('', { status: 404 }) : Response.json({ data: { id: name, title: `T ${name}`, parentID: name === 'child' ? 'one' : undefined, location: { directory: '/from-record' } } });
    },
    fetchLastAssistantMessageText: async (_, __, max) => 'я'.repeat(max), readSessionMetadata: name => metadata[name], isInAutoReview: name => name === 'review',
    now: () => clock, createId: () => `id-${++id}`, warn: (...args) => warnings.push(args.join(' ')),
    timers: { setTimeout: run => { timers.push(run); return run; }, clearTimeout: run => { const at = timers.indexOf(run); if (at >= 0) timers.splice(at, 1); } },
  });
  const emit = (type, sessionID, extra = {}, directory = '/outer', outer = {}) => runtime.processPayload({ type, ...outer, properties: { sessionID, ...extra } }, directory);
  const count = async (expected, what) => { await settle(); assert.equal(calls.length, expected, what); };
  emit('session.idle', 'one', { directory: '/own' }, '/outer', { id: 'evt', created: 5 });
  await count(2, 'finished');
  emit('session.idle', 'one');
  await count(2, 'a repeated idle');
  for (const name of ['goal', 'review']) emit('session.idle', name);
  await count(2, 'a goal or review');
  emit('session.idle', 'child', {}, 'global');
  emit('session.idle', 'lost');
  await count(6, 'child and unreadable session');
  emit('session.error', 'one', { error: { name: 'Quota', message: 'full' } });
  emit('session.status', 'one', { status: { type: 'busy' } });
  emit('session.status', 'one', { status: { type: 'busy' } });
  await count(10, 'failure and one start');

  emit('permission.asked', 'one', { id: 'p1', action: 'edit', resources: ['a', 1], message: 'why' });
  emit('permission.asked', 'one', { id: 'p2' });
  emit('permission.replied', 'one', { requestID: 'p2' });
  assert.equal(timers.length, 1);
  timers.shift()();
  await count(12, 'one permission');
  emit('session.idle', 'one');
  await count(12, 'idle while a permission is open');
  emit('permission.replied', 'one', { requestID: 'p1' });
  const form = { id: 'f', title: 'Form', fields: [{ key: 'a', type: 'multiselect', custom: true, required: true, description: 'D',
    options: [{ value: 'x' }, { value: 'y', label: 'Y' }, {}], when: [{ key: 'b', op: 'eq', value: false }, { key: 'b', op: 'gt', value: 1 }] },
  { key: 'h', type: 'string', hidden: true }, { key: 'u', type: 'unknown' }, null] };
  emit('form.created', 'global', { form });
  emit('form.created', 'one', { form });
  emit('openchamber:page-waiting', 'one', { page: { id: 'g', title: 1 } });
  await count(16, 'form and page');
  emit('form.settled', 'one', { formID: 'f' });
  emit('openchamber:page-settled', 'one', { pageID: 'g' });
  emit('session.idle', 'one');
  await count(18, 'idle after every answer');

  let open;
  gates.set('slow', new Promise(done => { open = done; }));
  emit('session.created', 'slow');
  emit('session.created', 'quick');
  await count(18, 'waiting for the first event');
  open();
  await count(22, 'both in order');
  assert.deepEqual(calls.slice(18).filter(call => call[0] === 'plain').map(call => call[1].event.session.id), ['slow', 'quick']);
  emit('session.archived', 'one');
  emit('openchamber:session-archived', 'one', { archivedAt: 1 });
  await count(24, 'one archive');
  emit('session.unarchived', 'one');
  emit('openchamber:session-archived', 'one', { archivedAt: 2 });
  emit('session.deleted', 'one', { info: { id: 'one' } });
  await count(28, 'archive again and delete');

  guests = [guest('plain')];
  answer = async () => ({ status: 200, body: '{"ok":false,"error":"busy"}' });
  emit('session.created', 'one');
  await count(29, 'refusal');
  emit('session.created', 'one');
  await count(29, 'backoff');
  await runtime.reconcile();
  for (const [result, code] of [[{ status: 500, body: '' }], [{ status: 200, body: 'x' }], [null, 'OTHER'], [null, 'NO_SERVICE'], [null, 'NO_SERVICE'], [null, 'DISABLED']]) {
    answer = async () => { if (code) throw Object.assign(new Error('down'), { code }); return result; };
    emit('session.created', 'one');
    await settle();
    clock += 30_000;
  }
  answer = async () => ({ status: 200, body: '{"ok":true}' });
  const before = calls.length;
  for (let i = 0; i < 400; i++) emit('session.created', `many-${i}`);
  await settle();
  await settle();
  const delivered = calls.length - before;
  for (const payload of [undefined, null, 'x', [], {}, { type: 1 }]) runtime.processPayload(payload);
  runtime.stop();
  emit('session.created', 'one');
  await count(before + delivered, 'after stop');
  return { calls, warnings, delivered };
}
const path = 'lib/guests/session-events.js';
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Session events match in order, deduplication, content, asks, archive, failures, limits and shutdown');
