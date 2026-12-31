// A lead's files must survive a killed server and a package upgrade in either direction.
// Usage: check-lead-stored.mjs <server that writes> [server that reads after the kill]
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const owner = 'ses_lead';
const reply = { answers: [{ id: 'format', at: 0, question: 'Format', answer: 'Compact' }], suggestions: [] };
const [, , mode] = process.argv;
if (mode !== '--phase') {
  const root = mkdtempSync(join(tmpdir(), 'lead-stored-'));
  const store = join(root, 'metadata.json');
  writeFileSync(store, JSON.stringify({ openchamber: { lead: { at: 1 } } }));
  // The upstream holds history and an admitted answer, as OpenCode does across our restart.
  const step = { id: 'msg_step', type: 'assistant', agent: 'build', model: { id: 'model', providerID: 'local' }, time: { created: 2 }, content: [] };
  const turn = { id: 'msg_turn', type: 'synthetic', time: { created: 1 }, text: 'Report', metadata: { source: 'openchamber-session' } };
  let answered;
  let sent = 0;
  const upstream = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://local');
    if (req.method !== 'GET') sent += 1;
    const data = pathname.endsWith('/active') ? {} : pathname.endsWith('/message') ? [step, turn]
      : pathname.endsWith('/inbox') ? (answered ? [{ id: 'msg_answer', type: 'synthetic', time: { created: 0 }, payload: { metadata: { openchamberLeadAnswer: answered } } }] : [])
        : { id: owner, projectID: 'p', time: { created: 1, updated: 1 }, title: 'Lead', location: { directory: root } };
    res.setHeader('content-type', 'application/json').end(JSON.stringify({ data, cursor: {} }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const run = async (phase, server) => {
    const child = fork(fileURLToPath(import.meta.url), ['--phase', phase, resolve(server), root, `http://127.0.0.1:${upstream.address().port}`],
      { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const timer = setTimeout(() => child.kill('SIGKILL'), 40_000);
    const result = await Promise.race([once(child, 'message').then(([value]) => value), once(child, 'exit').then(() => null)]);
    clearTimeout(timer);
    child.kill('SIGKILL');
    assert(result, `The ${phase} process ended without a result`);
    return result;
  };
  try {
    const before = await run('write', process.argv[2]);
    assert(existsSync(join(root, 'leads', `${owner}.md`)));
    answered = before.reply;
    assert.equal(before.confirmed, false);
    const after = await run('read', process.argv[3] ?? process.argv[2]);
    assert.equal(after.confirmed, true);
    assert.deepEqual(after.published, ['Saved while offline', 'Shown']);
    assert.deepEqual(after.refused, before.refused);
    assert.equal(sent, 0);
    // Generated ids and clocks differ between runs, but equal values must stay equal.
    const ids = new Map();
    const text = JSON.stringify([before, after]).replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g, id => ids.get(id) ?? (ids.set(id, `id${ids.size}`), ids.get(id)))
      .replace(/\b1[789]\d{11}\b/g, 'time').replaceAll(root, 'root');
    console.log(text);
  } finally {
    upstream.closeAllConnections();
    upstream.close();
    rmSync(root, { recursive: true, force: true });
  }
} else {
  const [, , , phase, server, root, baseUrl] = process.argv;
  const { createSessionLeadServer } = await import(pathToFileURL(join(server, 'lib/session-lead/server.js')));
  const store = join(root, 'metadata.json');
  const read = () => JSON.parse(readFileSync(store, 'utf8'));
  const merge = (target, patch) => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete target[key];
      else if (value && typeof value === 'object' && !Array.isArray(value)) target[key] = merge(target[key] ?? {}, value);
      else target[key] = value;
    }
    return target;
  };
  let offline = false;
  const rows = [{ id: owner, parentID: null, created: 1, leadDirectory: root, tokens: 10, cost: 1 },
    { id: 'ses_child', parentID: owner, title: 'Child', created: 2, leadDirectory: null, tokens: 5, cost: 0.5 }];
  const lead = createSessionLeadServer({
    dataDir: root, createError: (message, status) => Object.assign(new Error(message), { status }),
    indexed: id => rows.find(row => row.id === id), ready: async () => true, complete: () => true, entries: () => rows, hasLeads: () => true,
    isQuiet: () => false, quiet: { isQuiet: () => false }, isSessionWarm: () => false, readWaits: async () => [], readPoolStatus: () => [],
    listPools: () => [], readWatch: () => [], pendingRequests: () => ({}), executing: () => [], listLeads: async () => [], hide() {},
    readSessionMetadata: async id => id === owner ? read() : {}, resolveSessionDirectory: async () => root,
    updateMetadata: async (id, decide) => {
      const metadata = read();
      const patch = decide(metadata);
      if (offline) throw new Error('offline');
      if (patch) writeFileSync(store, JSON.stringify(merge(metadata, patch)));
      return { changed: Boolean(patch) };
    },
    hasAvailableIcon: async () => false, readPool: () => null, syncBriefEntry: async () => true, readOverviewLocale: async () => 'en',
    readInstanceSettings: async () => ({ leadsAutoCompact: false }), readWorkflowSettings: async () => null, readArchiveOverlay: async () => ({}),
    executeControl: async () => ({ sessions: [] }), registerResult: async () => {}, broadcast() {},
    buildOpenCodeUrl: path => `${baseUrl}${path}`, getOpenCodeAuthHeaders: () => ({}),
  });
  const call = (action, input = {}, context = owner, anchor) => lead.actions.execute(`lead.${action}`, input, context, anchor);
  const refusals = async () => {
    const list = [];
    for (const args of [['answer', { sessionId: owner, add: [] }], ['readBrief', { sessionId: owner }], ['handover', { sessionId: 'a', leadId: owner }],
      ['avatar', { sessionId: owner, at: 1, icon: 'wizard', color: null }], ['overview', { sessionId: owner }], ['strategy', { sessionId: owner, enabled: true }],
      ['publish', { text: 'x', sessionId: owner }, owner, 'msg_step'], ['publish', { text: 'x' }], ['digest', {}, 'ses_child'], ['board', {}, null],
      ['decisions', { topic: 'T', reason: 'R', decision: 'D', supersedes: 'unknown' }]]) {
      list.push(await call(...args).then(() => 'allowed', error => [error.status, error.message]));
    }
    assert(!list.includes('allowed'));
    return list;
  };
  if (phase === 'write') {
    writeFileSync((await call('brief')).file, '# Goal\n\nShip offline reading');
    const digest = await call('digest', { tracks: [{ id: 'api', title: 'API', line: 'Testing', sessionId: 'ses_child', goal: 'Ship' }],
      questions: [{ id: 'format', title: 'Format', about: 'The list can stay detailed or become compact on phones.', question: 'Which one?', options: ['Compact', 'Detailed'], recommended: 'Compact' }],
      suggestions: ['Add a filter'] });
    lead.actions.assign(owner, 'assignment', 'ses_child', 'api', 5);
    const first = await call('decisions', { topic: 'Storage', decision: 'Files', reason: 'Simple', directionId: 'api' });
    await call('decisions', { topic: 'Storage', decision: 'SQLite', reason: 'Safe', supersedes: first.id });
    lead.recordReport(owner, 'report', { text: 'Status: done\nSaved.', metadata: { sessionID: 'ses_child', status: 'done', title: 'Child' } });
    await call('avatar', { sessionId: owner, at: 1, icon: 'wizard', color: '#ABCDEF' }, null);
    const question = read().openchamber.lead.digest.questions[0];
    reply.answers[0].at = question.at;
    await call('answer', { sessionId: owner, messageId: 'msg_answer', reply }, null);
    const shown = await call('publish', { text: 'Shown' }, owner, 'msg_step');
    offline = true;
    const saved = await call('publish', { text: 'Saved while offline' }, owner, 'msg_step');
    offline = false;
    const refused = await refusals();
    const page = await call('decisions');
    process.send({ digest, shown, saved, refused, page, reply, confirmed: page.decisions.some(item => item.authority === 'user') });
  } else {
    lead.onStreamStatus({ type: 'connect' });
    lead.processPayload({ type: 'session.idle', properties: { sessionID: owner } }, root);
    const settled = async () => (await call('decisions')).decisions.some(item => item.authority === 'user')
      && Object.keys(read().openchamber.leadPublished ?? {}).length === 2;
    for (let left = 200; left && !await settled(); left -= 1) await new Promise(done => setTimeout(done, 50));
    const page = await call('decisions');
    const overview = await call('overview', { sessionId: owner }, null);
    const history = lead.chatReplies.page(owner, { data: [{ id: 'msg_step', type: 'assistant' }] }, { order: 'desc' }).data;
    const { members } = await call('team');
    process.send({
      page, confirmed: page.decisions.some(item => item.authority === 'user'), digest: await call('digest'), brief: await call('readBrief', { sessionId: owner }, null),
      directions: overview.directions.map(({ id, title, state, goal, sessions }) => ({ id, title, state, goal, sessions: sessions.map(item => item.sessionId) })),
      evidence: overview.evidence.map(({ kind, text }) => ({ kind, text })), avatar: read().openchamber.lead.avatar, answered: read().openchamber.lead.answered,
      members: members.map(({ sessionId, assignmentId, trackId, assignments, lastReport }) => ({ sessionId, assignmentId, trackId, assignments, report: lastReport?.summary })),
      published: history.slice(0, -1).map(item => item.content[0].text), marks: Object.keys(read().openchamber.leadPublished).sort(), refused: await refusals(),
    });
  }
}
