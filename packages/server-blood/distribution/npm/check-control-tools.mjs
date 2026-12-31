import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib', `${name}.js`)));
const control = name => load(`openchamber-control/${name}`);
const { OpenChamberControlError } = await control('error');
const root = await fs.mkdtemp(join(tmpdir(), 'oc-control-'));
const results = [];
const sorted = value => {
  if (Array.isArray(value)) return value.map(sorted);
  if (Object(value) !== value) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
};
const note = (name, value) => results.push([name, sorted(JSON.parse(JSON.stringify(value ?? null).replaceAll(root, '<root>')))]);
async function refusal(run) {
  try { await run(); }
  catch (error) {
    assert(error instanceof OpenChamberControlError);
    return [error.statusCode, error.message, error.code];
  }
  assert.fail('expected a refusal');
}

async function messages() {
  const { extractTextMessages } = await control('session-text-messages');
  const rows = [
    { id: 'b', type: 'assistant', content: [{ type: 'text', text: ' two ' }, { type: 'tool' }, { type: 'text', text: 'parts' }], model: { providerID: 'p', id: 'm' }, time: { created: 5, completed: 6 } },
    { id: 'a', type: 'user', text: ' first ', time: { created: 5 } },
    { id: 'c', type: 'synthetic', text: 'attached', metadata: { source: 'openchamber-page-answer' }, time: { created: Number.NaN } },
    { id: 'd', type: 'synthetic', text: 'internal', metadata: { source: 'other' }, time: { created: 1 } },
    null,
  ];
  note('messages', [extractTextMessages(rows), extractTextMessages(rows, 'user'), extractTextMessages(null)]);
}

async function handoffs() {
  const { prepareHandoff } = await control('handoff');
  const same = { prompt: 'x' };
  assert.equal(prepareHandoff('session.create', same, false), same);
  assert.equal(prepareHandoff('session.list', same, true), same);
  const task = { outcome: ' built ', authority: 'all', key: 'k' };
  const input = { squad: { tasks: [task, 'text'], helper: { outcome: 'o', authority: 'a' } } };
  note('handoff', [
    prepareHandoff('session.create', { outcome: ' done ', authority: ' yes ', prompt: ' ctx ' }, false),
    prepareHandoff('squad.enqueue', input, false),
    prepareHandoff('squad.configure', { squad: { tasks: [{ key: 'k', outcome: 'later' }] } }, true),
    await refusal(async () => prepareHandoff('squad.create', { squad: { tasks: [{ brief: 'b' }] } }, true)),
    await refusal(async () => prepareHandoff('session.create', { outcome: 'x', ownWork: false }, true)),
  ]);
  assert.deepEqual(task, { outcome: ' built ', authority: 'all', key: 'k' });
}

async function files() {
  const { createFileOpenRequester } = await control('file-open');
  const { writeScreenshot, screenshotSlug, capturedScreenshotPaths, SCREENSHOT_DIRECTORY } = await control('screenshots');
  const sent = [];
  const { request } = createFileOpenRequester({ emit: item => sent.push(item) });
  await fs.writeFile(join(root, 'note.txt'), 'hello');
  note('open', [await request({ path: 'note.txt', directory: root, sessionId: 's' }), sent,
    await refusal(() => request({ path: 'gone', directory: root })), await refusal(() => request({ path: '.', directory: root })),
    await refusal(() => request({ path: 'note.txt' })), await refusal(() => request({ path: null })),
    await refusal(() => createFileOpenRequester({ emit: () => 0 }).request({ path: 'note.txt', directory: root }))]);
  const base64 = Buffer.from([1, 2, 255]).toString('base64');
  const now = new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6));
  const shot = await writeScreenshot({ directory: root, base64, mime: 'image/webp', label: 'Ünï / Page!', now });
  assert.deepEqual([...await fs.readFile(shot.absolutePath)], [1, 2, 255]);
  const machine = await writeScreenshot({ directory: root, base64, machineSessionDirectory: root, now });
  assert.equal((await fs.stat(machine.absolutePath)).mode & 0o777, 0o600);
  await assert.rejects(writeScreenshot({ directory: root, base64, machineSessionDirectory: root, now }), /already exists/);
  await assert.rejects(writeScreenshot({ directory: tmpdir(), base64, machineSessionDirectory: root }), /inside the session folder/);
  const text = JSON.stringify({ ok: true, action: 'browser.capture', data: { path: ' a.png ' } });
  note('shots', [shot, machine, SCREENSHOT_DIRECTORY, capturedScreenshotPaths(text), capturedScreenshotPaths('{'),
    ['', null, '--', 'İstanbul', `${'a'.repeat(47)} b c`, 'x'.repeat(60), 42].map(screenshotSlug)]);
}

async function images() {
  const { createImageGenerationAction, generatedImagePaths } = await control('generate-image');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(8)]);
  await fs.writeFile(join(root, 'in.png'), png);
  const signal = new AbortController().signal;
  const seen = [];
  let failures = 1;
  const make = image => createImageGenerationAction({
    readSettings: async () => ({ agentImageToolEnabled: true, agentImageModel: 'p/vendor/m' }), fsPromises: fs, catalogRetryDelaysMs: [1],
    getClient: async () => ({ experimental: { generate: { image } } }),
  });
  const image = async (request, options) => {
    assert.equal(options.signal.aborted, false);
    seen.push(request);
    if (failures-- > 0) throw Object.assign(new Error('cold.'), { _tag: 'ModelNotFoundError' });
    return { images: [1, 2].map(() => ({ data: png.toString('base64'), mime: 'image/png' })), cost: 0.5, tokens: { input: 3, output: -1 } };
  };
  const run = make(image);
  const made = await run({ prompt: ' cat ', count: '2', aspect: '16:9', resolution: '2K', images: 'in.png', path: 'out/cat.png' }, { directory: root, signal });
  for (const { path } of made.images) assert.deepEqual(await fs.readFile(path), png);
  const failing = tag => make(async () => { throw Object.assign(new Error('Nope. '), { _tag: tag }); });
  const refusals = [];
  for (const input of [{}, { prompt: 'x', count: 5 }, { prompt: 'x', count: 1.5 }, { prompt: 'x', aspect: 'wide' }, { prompt: 'x', resolution: '2 K' },
    { prompt: 'x', images: Array(9).fill('a') }, { prompt: 'x', images: ['note.txt'] }, { prompt: 'x', images: ['none.png'] }, { prompt: 'x'.repeat(8001) }]) {
    refusals.push(await refusal(() => run(input, { directory: root })));
  }
  for (const tag of ['UnsupportedModelError', 'ProviderRequestError', 'InvalidRequestError', 'ServiceUnavailableError', 'Other']) {
    refusals.push(await refusal(() => failing(tag)({ prompt: 'x' }, { directory: root })));
  }
  refusals.push(await refusal(() => run({ prompt: 'x', path: 'rel.png' })), await refusal(() => make(async () => ({ images: [] }))({ prompt: 'x' })));
  const controller = new AbortController();
  const stopped = new Error('stopped');
  const aborted = make(async () => { controller.abort(); throw stopped; })({ prompt: 'x' }, { signal: controller.signal });
  assert.equal(await aborted.catch(error => error), stopped);
  note('images', [made, seen.map(({ images: list, ...rest }) => [rest, list?.length]), refusals,
    generatedImagePaths('{"ok":true,"data":{"images":[{"path":" a "},{},null]}}'), generatedImagePaths('no')]);
}

async function pages() {
  const { createPageAnswers, createRenderPageAction, readPageAnswer, renderPageImageSources, fitRenderPageImages, isAgentPrompt } = await control('render-page');
  const changes = [];
  const pageAnswers = createPageAnswers({ onWaitChange: change => changes.push(change) });
  let unread = false;
  const render = createRenderPageAction({ isEnabled: async () => true, pageAnswers, hasUnreadChat: async () => unread });
  const call = { sessionId: 's', callId: 'c', directory: root };
  const waiting = render({ html: '<title>A &amp;lt; B</title><p>', awaitAnswer: true }, call);
  while (!pageAnswers.isWaiting('s', 'c')) await new Promise(setImmediate);
  const data = { nested: Symbol.for('kept') };
  assert.deepEqual(pageAnswers.answer({ sessionId: 's', callId: 'c', summary: ' yes ', data }), { answered: true });
  const answered = await waiting;
  assert.equal(answered.answer.data, data);
  const controller = new AbortController();
  const stopped = refusal(() => render({ html: '<p>x', awaitAnswer: true }, { ...call, callId: 'd', signal: controller.signal }));
  while (!pageAnswers.isWaiting('s', 'd')) await new Promise(setImmediate);
  controller.abort();
  const drawn = render({ ui: 'root = Text("x")' }, { ...call, onAccepted: () => pageAnswers.answer({ ...call, drawn: true }) });
  const broken = render({ ui: 'root =' }, { ...call, onAccepted: () => pageAnswers.answer({ ...call, notDrawn: ['line 1', 7] }) });
  const html = `<h1>T</h1><img src="note.png"><img src="${root}/in.png"><img src='${root}/none.png'><video src="clip.mp4"></video><!-- <video src="no.mp4"> -->`;
  const heavy = await fitRenderPageImages(html, async source => ({ status: 'ready', path: source, outsideWorkspace: false, size: 20 * 1024 * 1024 }));
  const plain = [answered.title, answered.note, await stopped, await drawn, await broken, await render({ html }, call), renderPageImageSources(html), heavy];
  unread = true;
  note('pages', [...plain, await render({ html: '<p>', awaitAnswer: true }, call), changes,
    readPageAnswer({ sessionId: ' s ', callId: 'c', declined: true }), isAgentPrompt({ schedule: { id: 'x' } }), isAgentPrompt(null)]);
  const refusals = [];
  for (const input of [{}, { html: 'a', ui: 'b' }, { html: 'a', title: 't'.repeat(121) }, { html: 'a'.repeat(200001) }, { html: 'a', share: {} },
    { html: 'a', recipients: [] }, { html: 'a', answerLater: true }, { html: 'a', awaitAnswer: true, answerLater: true }]) {
    refusals.push(await refusal(() => render(input, call)));
  }
  refusals.push(await refusal(async () => readPageAnswer({ sessionId: 's', callId: 'c' })), await refusal(() => render({ html: 'a', awaitAnswer: true })));
  const child = createRenderPageAction({ isEnabled: async () => true, pageAnswers, hasUnreadChat: async () => false,
    readSession: async () => ({ metadata: { openchamber: { kind: 'operator-child', parentID: 'p' } } }) });
  note('page refusals', [...refusals, await refusal(() => child({ html: 'a', awaitAnswer: true }, call))]);
}

async function laterPages() {
  const { createLaterPages, LATER_PAGE_ANSWER_SOURCE } = await control('later-pages');
  const posts = [];
  const statuses = [500, 409, 200];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    posts.push([request.url, request.headers['x-test'], JSON.parse(Buffer.concat(chunks).toString())]);
    response.writeHead(statuses.shift() ?? 200, { 'content-type': 'application/json' }).end('{}');
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const dataDir = join(root, 'later');
  const events = [];
  const options = { dataDir, buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`, getOpenCodeAuthHeaders: () => ({ 'x-test': 'yes' }),
    broadcastUiEvent: event => events.push(event.properties.pages.map(page => [page.status, page.undelivered])), retryDelayMs: () => 1, warn: () => {} };
  const store = createLaterPages(options);
  const open = { sessionId: 's/1', callId: 'c"1', title: 'Pick', field: 'html', question: 'Which <b>?', questionCaptured: 'static-text', directory: root };
  await store.open(open);
  const twice = await refusal(() => store.open(open));
  store.stop();
  const next = createLaterPages(options);
  let connect;
  const detach = next.start({ subscribeEvent: () => () => {}, subscribeStatus: listener => { connect = listener; return () => {}; }, isConnected: () => true });
  await next.load();
  connect({ type: 'connect' });
  await next.answer({ sessionId: 's/1', callId: 'c"1', summary: 'B\nmore', data: { html: '<x>' } });
  const deadline = Date.now() + 10_000;
  while (JSON.parse(await fs.readFile(join(dataDir, 'render-later-pages.json'), 'utf8')).pages[0].messageID !== null) {
    assert(Date.now() < deadline, 'the answer was not delivered');
    await new Promise(done => setTimeout(done, 5));
  }
  const gone = await refusal(() => next.answer({ sessionId: 's/1', callId: 'c"1', summary: 'again' }));
  assert.equal(posts[0][2].id, posts[1][2].id);
  const seen = next.snapshot('s/1').pages;
  next.processPayload({ type: 'session.deleted', properties: { sessionID: 's/1' } });
  await next.flush();
  detach();
  next.stop();
  await fs.writeFile(join(dataDir, 'render-later-pages.json'), 'broken');
  const recovered = createLaterPages(options);
  await recovered.load();
  await new Promise(done => server.close(done));
  note('later', [LATER_PAGE_ANSWER_SOURCE, twice, gone, seen, events, posts.map(([url, header, { id: _id, ...body }]) => [url, header, body]),
    recovered.snapshot().pages, (await fs.readdir(dataDir)).map(name => name.replace(/\d+/, 'N')).sort()]);
}

async function children() {
  const { createRemoteChildren, NOT_REMOTE } = await control('remote-children');
  const caller = { hub: 'h', hubLabel: 'Hub' };
  const owner = { sessionId: 'parent' };
  const log = [];
  let fail = 0;
  const deps = {
    trackStart: async () => ({ bind: id => log.push(['bind', id]), release: () => log.push(['release']) }),
    register: async entry => { log.push(['register', entry]); if (fail-- > 0) throw new Error('store'); return { id: 'r' }; },
    defer: async entry => { log.push(['defer', entry.sessionId]); }, registered: (...args) => args.join() === 'h,parent,mine',
    noteParentMessage: async message => { log.push(['note', message]); }, unregister: async id => { log.push(['unregister', id]); },
    readSession: async id => ({ metadata: { openchamber: { kind: 'operator-child', remoteOwner: { ...caller, sessionId: id === 'mine' ? 'parent' : 'else', hub: 'h' } } } }),
    archive: async () => ({ failedIds: [] }), interrupt: async () => true, now: () => 7,
  };
  const { run } = createRemoteChildren(deps);
  assert.equal(await run('session.list', {}, undefined, async () => ({})), NOT_REMOTE);
  assert.equal(NOT_REMOTE.description, 'not-remote');
  const answer = { promptDispatched: true, baselineIdleRecordId: null, assignmentId: 'a' };
  const made = await run('session.create', { requireSlot: true, remoteOwner: { ...owner, authority: 'x', chosenByAuto: true } }, caller, async options => {
    await options.beforePrompt('new');
    log.push(['options', { ...options, beforePrompt: undefined }]);
    return answer;
  });
  assert.equal(made, answer);
  const cause = new Error('launch');
  assert.equal(await run('session.create', { requireSlot: true, remoteOwner: owner }, caller, async o => { await o.beforePrompt('n2'); throw cause; }).catch(e => e), cause);
  const send = extra => run('session.send', { sessionId: 'mine', remoteOwner: { ...owner, ...extra } }, caller, async () => answer);
  fail = 1;
  const sent = [await send({}), await send({ returnResult: false })];
  const warn = console.warn;
  console.warn = () => {};
  fail = 2;
  sent.push(await send({}));
  console.warn = warn;
  note('children', [log, sent, await run('session.stop', { sessionId: 'mine', remoteOwner: owner }, caller), await run('session.status', { sessionId: 'mine', remoteOwner: owner }, caller),
    await run('session.archive', { sessionId: 'mine' }, caller), await refusal(() => run('session.stop', { sessionId: 'mine' }, caller)),
    await refusal(() => run('session.create', { requireSlot: true })), await refusal(() => run('session.fork', { requireSlot: true }, caller)),
    await refusal(() => run('session.send', { sessionId: 'other', remoteOwner: owner }, caller))]);
}

async function listing() {
  const { createSessionListing, positiveInteger } = await control('session-listing');
  const child = (id, parentID) => ({ id, title: `Task ${id}`, time: { updated: 1 }, location: { directory: root }, metadata: { openchamber: { kind: 'operator-child', parentID } } });
  const pagesById = { '': [child('a', 'me'), { id: 'b', title: 'Other', time: { archived: 3 } }], two: [child('c', 'me'), child('d', 'you'), { id: 'e', title: 'Plain', time: {} }] };
  const queries = [];
  const client = {
    session: { list: async query => { queries.push(query); return { data: pagesById[query.cursor ?? ''], cursor: { next: query.cursor ? undefined : 'two' } }; },
      interrupt: async () => ({ interrupted: true }) },
    message: { list: async () => ({ data: [{ type: 'idle', id: 'i1' }] }) },
  };
  let patch;
  const { execute } = createSessionListing({
    assertSingleScope() {}, resolveReadDirectory: async input => input.directory ?? root, readSessionWorkSettings: async () => ({ enabled: true, pinnedInWork: false, doneHint: true }),
    getClient: async () => client, activeSessions: async () => ({ c: { type: 'running' } }), asPublicStatus: async (statuses, id) => ({ type: statuses[id] ? 'busy' : 'idle' }),
    withArchiveEntry: async session => session, isHiddenSession: () => false, assertSessionExists: async (_client, id) => child(id, id === 'x' ? 'you' : 'me'),
    workMembership: { isInWork: record => record.id === 'c', isDoneSuggested: () => false }, sessionService: { archive: async ({ ids }) => ({ failedIds: ids.filter(id => id === 'stuck') }) },
    updateSessionMetadata: async (id, update) => { patch = [id, update({ openchamber: { kind: 'operator-child', parentID: 'me' } })]; return { changed: true }; }, boundWaits: null,
  });
  const list = (input, caller) => execute('session.list', input, root, caller);
  const rows = [await list({ limit: 1 }), await list({ mine: true, limit: 1 }, 'me')];
  rows.push(await list({ mine: true, cursor: rows[1].cursor }, 'me'), await list({ busy: true, children: true }), await list({ query: 'PLAIN', all: true, allProjects: true }), await list({ inWork: true, children: true }));
  note('listing', [rows, queries, await execute('session.stop', { sessionId: 'a' }, root, 'me'), await execute('session.archive', { sessionId: 'a' }, root, 'me'),
    await refusal(() => execute('session.archive', { sessionId: 'x' }, root, 'me')), await refusal(() => execute('session.archive', { sessionId: 'stuck' }, root, 'me')),
    await refusal(() => list({ mine: true, peers: true }, 'me')), await refusal(() => list({ cursor: 'missing' })), await refusal(() => list({ limit: 0 })),
    positiveInteger(undefined, null, 'limit'), positiveInteger('3', 1, 'limit')]);
  const refusals = [];
  for (const input of [{ state: 'waiting', summary: 's' }, { state: 'odd', minutes: 0 }, { state: 'needs-decision', summary: 's' }]) {
    refusals.push(await refusal(() => execute('report.status', input, root, 'a')));
  }
  const accepted = await execute('report.status', { state: 'done', summary: ' ok ', question: '', waitOver: 'true' }, root, 'a');
  patch[1].openchamber.report.at = 0;
  note('report', [accepted, patch, refusals, await refusal(() => execute('report.status', { state: 'done', summary: 's' }, root))]);
}

async function knowledge() {
  const { createProjectKnowledgeActions } = await control('project-knowledge');
  const calls = [];
  const plan = { id: 'p', title: 'Plan', source: 'personal', createdAt: 1, file: 'p.md', updatedAt: 2 };
  const record = (name, value) => (...args) => { calls.push([name, ...args]); return value; };
  const todos = [{ id: 't1', completed: true }, { id: 't2', completed: false, dependsOn: ['t1'], planId: 'p' }, { id: 't3', completed: false, dependsOn: ['t2'] }];
  const runtime = {
    readContext: async () => ({ notes: [{ id: 'n', planId: 'p' }, { id: 'm' }], todos, plans: [plan, { ...plan, id: 'q', source: 'shared' }], sharedPlansDir: null }),
    plansDirFor: () => '/plans', createNote: record('createNote', { note: { id: 'n' } }), updateNote: record('updateNote', null), createTodo: record('createTodo', { todo: todos[0] }),
    updateTodo: record('updateTodo', { todos }), deleteTodo: record('deleteTodo'), deleteNote: record('deleteNote', { deleted: false }), deletePlan: record('deletePlan', { deleted: true }),
    createPlan: record('createPlan', { plan }), updatePlan: record('updatePlan', { plan }), setPlanSession: record('setPlanSession', { plan }), readPlan: async () => ({ ...plan, path: '/plans/p.md' }),
  };
  const shown = [];
  const { execute } = createProjectKnowledgeActions({ projectContextRuntime: runtime, resolveProjectContextId: async () => 'project', isEnabled: async () => true,
    resolveDirectory: async ({ projectId }) => `/projects/${projectId}`, showPlan: item => shown.push(item) });
  const run = (action, input) => execute(`knowledge.${action}`, input, root, 's');
  const out = [await run('list', {}), await run('list', { planId: 'p', ready: true }), await run('list', { kind: 'plan' }), await run('save', { kind: 'note', body: 'x' }),
    await run('save', { kind: 'todo', body: 'x', dependsOn: [] }), await run('save', { kind: 'todo', id: 't2', completed: true }), await run('save', { kind: 'plan', body: '# Plan\nbody' }),
    await run('save', { kind: 'plan', id: 'p', body: '# Plan\n## Steps\n- [ ] a', expected: '' }), await run('save', { kind: 'plan', id: 'p', sessionId: null }),
    await run('delete', { kind: 'plan', id: 'p' }), await run('delete', { kind: 'todo', id: 't1' }), await run('show', { kind: 'plan', id: 'p', projectId: ' x ' })];
  const refusals = [];
  for (const [action, input] of [['save', { kind: 'note' }], ['save', { kind: 'note', id: 'n' }], ['save', { kind: 'note', id: 'n', body: 'x' }], ['save', { kind: 'note', body: 'x'.repeat(3001) }],
    ['save', { kind: 'todo', expected: 'x' }], ['save', { kind: 'todo', id: 't' }], ['save', { kind: 'plan', body: 'no title' }], ['save', { kind: 'plan', sessionId: 's' }], ['save', { kind: 'plan', body: '# x', expected: 'y' }],
    ['save', { kind: 'other' }], ['delete', { kind: 'note', id: 'n' }], ['show', { kind: 'note', id: 'n' }], ['list', { ready: 'yes' }], ['list', { projectId: 'a', directory: 'b' }], ['list', { directory: 'relative' }], ['drop', {}]]) {
    refusals.push(await refusal(() => run(action, input)));
  }
  note('knowledge', [out, calls, shown, refusals]);
}

async function returns() {
  const { createResultReturns } = await control('result-returns');
  const { createWorkerGate } = await control('squad-worker');
  const { routeAssignments } = await control('assignment-routing');
  const log = [];
  let fail = 0;
  const results = { register: async entry => { log.push(entry); if (fail-- > 0) throw new Error('full'); return { id: 'r' }; }, deferRegistration: async entry => { log.push(['defer', entry.sessionId]); },
    noteParentMessage: async message => { log.push(message); }, pending: () => [] };
  const session = { metadata: { openchamber: { kind: 'operator-child', parentID: 'me', authority: ' all ', chosenByAuto: true } } };
  const api = createResultReturns({ dispatchResults: results, readSession: async () => session });
  const delivery = api.assertReturnResult('session.send', { prompt: 'x', sessionId: 'c' }, 'me');
  assert.equal(delivery.dispatchResults, results);
  const result = { action: 'send', sessionId: 'c', directory: root, promptDispatched: true, assignmentId: 'a', baselineIdleRecordId: 'i' };
  const handoff = { text: 't', directory: root };
  const out = [await api.scheduleResultDelivery(result, delivery, 3, undefined, true, handoff), await api.scheduleResultDelivery({ ...result, promptDispatched: false }, delivery, 3)];
  fail = 2;
  out.push(await api.scheduleResultDelivery(result, delivery, 4));
  await api.noteParentMessage(result, 'me', 5, false, handoff);
  note('returns', [out, log, await refusal(async () => api.assertReturnResult('session.send', { prompt: 'x', sessionId: 'me' }, 'me')),
    await refusal(async () => api.assertReturnResult('session.create', { prompt: 'x', wait: true }, 'me')), await refusal(async () => createResultReturns({ dispatchResults: null }).assertReturnResult('x', {}, 'me'))]);
  const calls = [];
  const member = { permissions: [], metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool', poolFence: 'f', parentID: 'x' } } };
  const plain = { id: 'me', metadata: {} };
  const squads = { readCaller: async id => (id === 'worker' ? member : plain), executeAction: async (...args) => { calls.push(args); return true; } };
  const gate = createWorkerGate(squads);
  assert.equal(await gate.assertAllowed('session.list', { contextSessionId: 'me' }), plain);
  const options = { contextSessionId: 'worker', contextPoolFence: 'f', contextMessageId: 'm', contextCallId: 'c' };
  note('gate', [await gate.assertAllowed('usage.read', { contextSessionId: 'worker' }), await refusal(() => gate.assertAllowed('session.create', { contextSessionId: 'worker' })),
    await refusal(() => gate.assertAllowed('knowledge.show', { contextSessionId: 'worker' })), await gate.report({ action: 'x', summary: 's' }, options), calls,
    await refusal(() => gate.report({}, { ...options, contextPoolFence: 'old' })), await refusal(() => createWorkerGate().report({}, options))]);
  const seen = [];
  const route = routeAssignments({ dispatchResults: results, now: () => 1 }, gate, async (action, input, directory, given, auto) => { seen.push([action, input, directory, auto]); return seen; }, async () => session);
  const given = { contextSessionId: 'me' };
  assert.equal(await route('session.send', { sessionId: 'c', prompt: 'x' }, root, given), seen);
  await route('session.create', { prompt: 'x', ownWork: true, returnResult: false }, root, given);
  await route('session.list', {}, root, given);
  note('routing', [seen, await refusal(() => route('session.create', { target: { kind: 'auto' } }, root, given))]);
}

try {
  for (const run of [messages, handoffs, files, images, pages, laterPages, children, listing, knowledge, returns]) await run();
} finally { await fs.rm(root, { recursive: true, force: true }); }
for (const [name, value] of results) console.log(name, process.argv.includes('--full') ? JSON.stringify(value, null, 1) : createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16));
