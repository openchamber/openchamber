import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/session-lead/${name}.js`)));
const { createLeadActions, leadFieldError } = await load('actions');
const { readReview } = await load('read-review');
const trace = [];
for (const action of ['lead.digest', 'lead.brief', 'lead.decisions', 'lead.other']) {
  for (const value of ['', false, true, 0, null, undefined, [], [1], {}, { id: 3 }]) {
    const input = Object.fromEntries(['tracks', 'strands', 'news', 'needsYou', 'now', 'questions', 'before', 'title', 'topic', 'decision', 'action'].map(key => [key, value]));
    trace.push(leadFieldError(action, input), leadFieldError(action, input, true));
  }
}
const failure = new Error('injected');
const created = new Set();
const id = 'lead1';
const metadata = { openchamber: { lead: { at: 123, dismissed: ['old'] } } };
const result = { ok: true };
const callback = function (...args) {
  assert.equal(this, undefined);
  trace.push(args);
  return result;
};
let confirmed = false;
let reject = false;
const db = { all: () => [{ reportId: 'rep' }], run: (_, values) => trace.push(values), get: () => null };
const journal = {
  database: () => db, page: callback.bind(undefined), stagePublication: (...args) => trace.push(args),
  stage: (...args) => trace.push(args), discard: (...args) => trace.push(['discard', ...args]),
  confirmed: () => confirmed, confirm: () => { confirmed = true; }, pendingDecisions: () => [{ questionRevision: 'pick@333' }],
  add: (...args) => { trace.push(args); return result; },
};
let active = 0;
const api = createLeadActions({
  getSession: async session => session === 'gone' ? null : { id: session, directory: '/virtual', metadata: session === id ? metadata : {} },
  updateMetadata: async (owner, decide, dir) => {
    const patch = decide(metadata);
    if (reject) throw failure;
    trace.push([owner, dir, patch]);
    if (patch) Object.assign(metadata.openchamber.lead, patch.openchamber.lead);
    return { changed: !!patch };
  },
  changedOverview: callback, journal, now: () => 333,
  board: { batches: () => new Map([['squad_active#1', 'job']]), execute(owner, input) { assert.equal(this.execute instanceof Function, true); assert.equal(input, board); return result; } },
  directions: { read: () => new Map([['track', 1]]), assigned: (...args) => trace.push(args),
    validate: (...args) => trace.push(args), save: (...args) => trace.push(args) },
  userBoard: callback, readPool: callback, readTeam: callback, strategy: callback, refreshOverview: callback,
  overview: (owner, data, ...args) => { assert.equal(data, metadata); return callback(owner, data, ...args); },
  answerAdmitted: async () => false, handOver: callback,
  hasAvailableIcon: async (extension, pack, icon) => { if (icon === 'bad') throw failure; return icon === 'yes'; },
  briefs: { read: async () => 'Brief', readRaw: async () => '# Goal\n\nWork', pathOf: () => 'lead1.md' },
  publish: async (...args) => {
    assert.equal(active++, 0);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    if (args.at(-1) === 'fail') throw failure;
    return callback(...args);
  },
  createError(message, status) { const error = Object.assign(new Error(message), { status }); created.add(error); return error; },
});
const board = { item: 'i' };
const run = (action, input = {}, context = null, anchor) => api.execute(`lead.${action}`, input, context, anchor);
const target = { sessionId: id };
await assert.rejects(run('wake', {}, id), { status: 503 });
const wakes = { read: () => ({ revision: 'r' }), change: (...args) => trace.push(args) };
const alarm = { item: 'squad_active#1', wakeOnDone: false };
assert.deepEqual(await api.execute('lead.wake', alarm, id, undefined, wakes), alarm);
assert.deepEqual(trace.at(-1), [id, alarm.item, false, 'r']);
for (const args of [['board', board, id], ['boardView', target], ['team', {}, id], ['poolDetails', { ...target, poolId: 'p' }],
  ['strategy', { ...target, enabled: true }], ['refreshOverview', target], ['overview', target], ['overview', { ...target, compact: true, before: 3 }],
  ['handover', { ...target, leadId: 'two' }], ['decisions', {}, id], ['decisions', { topic: ' x ', decision: 'y', reason: 'z', directionId: 'track' }, id]]) {
  assert.equal(await run(...args), result);
}
for (const args of [['board'], ['boardView', target, id], ['overview', { sessionId: 'gone' }], ['team', {}, 'regular'], ['publish', {}, id],
  ['poolDetails', { ...target, poolId: 'p', messages: true, key: 'x' }], ['avatar', { ...target, at: 123, icon: 'ext:pack:bad', color: null }],
  ['avatar', { ...target, at: 123, icon: 'ext:pack:no', color: null }], ['avatar', { ...target, at: 124, icon: 'wizard', color: null }],
  ['decisions', { topic: 'x' }, id], ['decisions', { unsupported: true }, id], ['digest', { questions: 123 }, id], ['brief', { file: 'x' }, id], ['other']]) {
  await assert.rejects(run(...args), error => { trace.push([error.message, error.status]); return created.has(error); });
}
const answers = await Promise.allSettled(['first', 'fail', 'last'].map(text => run('publish', { text }, id, 'anchor')));
assert.equal(answers[0].value, result);
assert.equal(answers[1].reason, failure);
assert.equal(answers[2].value, result);
api.assign(id, 'a', 'session', 'track', 123);
const q = { id: 'pick', title: 'Pick', about: 'This is a longer explanation for choosing a format.', question: 'Which?', options: ['A', 'B'], recommended: 'A' };
const reply = { answers: [{ id: 'pick', at: 333, question: 'Pick', answer: 'A' }], suggestions: [] };
for (const args of [['readReview', target], ['readBrief', target], ['brief', {}, id], ['digest', {}, id], ['digest', { news: [] }, id],
  ['avatar', { ...target, at: 123, color: '#ABCDEF', icon: 'ext:pack:yes' }], ['avatar', { ...target, at: 123, color: null, icon: 'wizard' }],
  ['digest', { questions: [q], suggestions: ['old'] }, id, 'anchor'], ['digest', {}, id], ['answer', { ...target, reply, messageId: 'm' }],
  ['answer', { ...target, remove: ['pick@333'], messageId: 'm' }], ['answer', { ...target, messageId: 'm', confirm: true }]]) trace.push(await run(...args));
reject = true;
await assert.rejects(run('answer', { ...target, reply, messageId: 'fail' }), e => e === failure);
assert.deepEqual(trace.at(-1), ['discard', id, 'fail']);
db.get = (sql, [, key]) => {
  if (sql.includes('lead_reviews')) return { at: 1, model: 'm', variant: null, evidence: JSON.stringify({ sources: [{ id: 'a', kind: 'board', text: 'snapshot' }] }),
    body: JSON.stringify({ recommendations: [{ action: 'Act', kind: 'method', reason: 'Why', check: 'Check', evidenceIds: ['a', 'a', 'squad:squad_1', 'd', 'x'] }] }) };
  if (key === 'pool:pool_1') return { body: JSON.stringify({ id: key, at: 1, state: 'done', source: 'pool', text: 'result' }) };
  if (sql.includes('lead_decisions') && key === 'd') return { text: 'Decision' };
  return null;
};
const review = readReview(journal, id);
assert.deepEqual(review.recommendations[0].sources.map(s => s.kind), ['board', 'squad', 'decision', 'missing']);
trace.push(review);
console.log(JSON.stringify(trace));
