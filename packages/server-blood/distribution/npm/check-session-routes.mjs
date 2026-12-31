import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2]);
const express = createRequire(join(resolve(process.argv[3] ?? root), 'index.js'))('express');
const current = process.argv.includes('--ee5');
const load = name => import(pathToFileURL(join(root, 'lib', name + '.js')));
const routes = await load('openchamber-sessions/routes');
const { OpenChamberControlError } = await load('openchamber-control/error');
assert.deepEqual(Object.keys(routes).sort(), ['createOpenChamberSessionService', 'registerOpenChamberSessionRoutes']);
const { createOpenChamberSessionService, registerOpenChamberSessionRoutes } = routes;
assert.deepEqual([createOpenChamberSessionService.length, registerOpenChamberSessionRoutes.length], [1, 2]);

const home = await realpath(await mkdtemp(join(tmpdir(), 'session-routes-')));
const repo = join(home, 'repo');
const chats = join(home, 'chats');
await mkdir(join(repo, 'app'), { recursive: true });
await mkdir(chats);
execFileSync('git', ['init', '-q', '-b', 'main', repo]);
const deadline = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = ms => deadline(ms === 3000 ? 40 : ms);
console.warn = () => {};
console.error = () => {};

const catalog = [
  { id: 'gpt', modelID: 'gpt-up', providerID: 'openai', variants: [{ id: 'low' }, { id: 'high' }] },
  { id: 'claude', modelID: 'claude', providerID: 'anthropic', variants: [{ id: 'max' }] },
  { id: 'big-pickle', modelID: 'big-pickle', providerID: 'opencode', variants: [] },
  { id: 'auto', modelID: 'auto', providerID: 'openchamber', variants: [] },
];
const agents = [
  { id: 'build', name: 'Build', mode: 'primary', hidden: false },
  { id: 'pinned', name: 'Pinned One', mode: 'all', hidden: false, model: { providerID: 'anthropic', id: 'claude', variant: 'max' } },
  { id: 'helper', name: 'helper', mode: 'subagent', hidden: false },
];
const report = [];
const clean = value => JSON.parse(JSON.stringify(value ?? null, (key, item) => {
  if (['createdAt', 'updatedAt', 'archivedAt', 'at'].includes(key) && item > 1e12) return 'time';
  if (key === 'id' && /^[0-9a-f-]{36}$/.test(item)) return 'uuid';
  return item?.replaceAll ? item.replaceAll(home, '$HOME').replace(/session-[0-9a-f-]{36}/g, 'session-uuid').replace(/\d{4}-\d\d-\d\d/g, 'day').replace(/127\.0\.0\.1:\d+/g, 'host') : item;
}));
function group(name, value) {
  const text = JSON.stringify(clean(value));
  report.push(`${name} ${createHash('sha256').update(text).digest('hex').slice(0, 16)}`);
  if (process.argv.includes('--dump')) report.push(text);
}

const wire = [];
let sessions;
let refuse = {};
const core = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const url = new URL(req.url, 'http://core');
  const path = url.pathname.replace(/^\/api/, '');
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
  const directory = req.headers['x-opencode-directory'];
  wire.push([req.method, path, url.search, body, directory && decodeURIComponent(directory), req.headers.authorization]);
  const reply = (status, value) => {
    if (value === undefined) return res.writeHead(status).end();
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  };
  const [, area, id, action] = path.split('/');
  const failure = refuse[action];
  if (failure) return reply(failure.status, failure.body);
  if (area === 'plugin') return reply(200, { data: [{ id: 'p', state: { status: 'active' } }] });
  if (area === 'model') return reply(200, { data: catalog });
  if (area === 'agent') return reply(200, { data: agents });
  if (area === 'config') return reply(200, [{ type: 'document', info: { default_agent: 'build', model: 'openai/gpt' } }]);
  if (area !== 'session') return reply(404, { _tag: 'NotFound' });
  if (!id && req.method === 'POST') return reply(200, { data: sessions.ses_new });
  if (!id) return reply(200, { data: [], cursor: {} });
  if (action === 'fork') return reply(200, { data: sessions.ses_fork });
  if (action === 'message') return reply(200, { data: [
    { id: 'msg_idle', type: 'idle', time: { created: 9 } },
    { id: 'msg_done', type: 'assistant', time: { created: 8, completed: 9 } },
    { id: 'msg_open', type: 'assistant', time: { created: 10 } },
  ], cursor: {} });
  if (action === 'inbox') return reply(200, { data: [{ id: 'queued', type: 'prompt' }] });
  if (action === 'prompt' || action === 'synthetic') return reply(200, { data: { id: `msg_${action}` } });
  if (action || req.method !== 'GET') return reply(204);
  return sessions[id] ? reply(200, { data: sessions[id] }) : reply(404, { _tag: 'SessionNotFoundError', sessionID: id, message: 'gone' });
});
core.listen(0, '127.0.0.1');
await once(core, 'listening');
const row = (id, extra) => ({ id, title: `title ${id}`, location: { directory: repo }, time: { created: 1, updated: 1 }, ...extra });
const reset = () => {
  wire.length = 0;
  refuse = {};
  sessions = {
    ses_new: row('ses_new'), ses_fork: row('ses_fork', { metadata: { openchamber: { kind: 'subagent', parentID: 'x', linked_issues: [1] } } }),
    ses_old: row('ses_old', { agent: 'pinned', model: { providerID: 'openai', id: 'gpt', variant: 'low' }, time: { created: 1, updated: 1, archived: 4 }, metadata: { openchamber: { a: 1 } } }),
    ses_bare: row('ses_bare'),
  };
};
reset();
let settings = { projects: [{ id: 'proj', path: repo }] };
const events = [];
const dependencies = {
  dataDir: join(home, 'data'),
  readSettingsFromDiskMigrated: async () => settings,
  sanitizeProjects: rows => rows,
  validateDirectoryPath: async directory => directory ? { ok: true, directory } : { ok: false, error: 'directory is required' },
  buildOpenCodeUrl: route => `http://127.0.0.1:${core.address().port}${route}`,
  getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test' }),
  waitForOpenCodeReady: async (...args) => { events.push(['ready', ...args]); },
  emitSessionCreatedEvent: event => events.push(['created', event]),
  broadcastGlobalUiEvent: (...args) => events.push(['broadcast', ...args]),
  sessionKnowledgeRuntime: { sync: async (...args) => { events.push(['sync', ...args]); } },
  createSessionGoal: async ({ onWarning, persistSessionGoal, ...input }) => {
    assert.ok(onWarning instanceof Function);
    events.push(['goal', input.sessionID, input.objective, input.tokenBudget, input.providerID, input.modelID]);
    await persistSessionGoal(input.sessionID, input.directory, { id: 'goal' });
  },
  worktreeBootstrapStore: { read() {}, write() {}, remove() {} },
  hydrateWorktreeCheckout: async input => { events.push(['hydrate', input]); return { status: 'not-needed' }; },
  getWorktreeBootstrapStatus: async () => ({ status: 'ready', phase: 'setup-ready', error: null, updatedAt: 1 }),
  waitForActiveWorktreeBootstrap: async () => {},
};
const settle = async work => {
  try { return { value: await work() }; } catch (error) {
    const { name, message, statusCode, partial, partialAction, sessionId, directory, goalConfigured } = error;
    return { name, message, statusCode, partial, partialAction, sessionId, directory, goalConfigured, control: error instanceof OpenChamberControlError };
  }
};

const app = express();
registerOpenChamberSessionRoutes(app, dependencies);
group('routes', app.router.stack.filter(layer => layer.route).map(({ route }) => [route.path, Object.keys(route.methods), route.stack.length]));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
async function send(path, body, raw = false) {
  events.length = 0;
  wire.length = 0;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/openchamber/sessions${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ? body : JSON.stringify(body),
  });
  const type = response.headers.get('content-type');
  const text = await response.text();
  return { status: response.status, type, body: type?.includes('json') ? JSON.parse(text) : response.status, events: [...events], wire: [...wire] };
}

try {
  const model = 'openai/gpt';
  const at = { directory: repo };
  const created = [];
  for (const body of [
    { ...at, prompt: ' hi ', model, agent: 'build', variant: 'high', title: ' T ' }, { projectId: 'proj', prompt: 'hi' },
    { projectId: 'none', prompt: 'hi' }, { prompt: 'hi' }, { ...at }, { ...at, model }, { ...at, model: 'openai/gpt-up', variant: 'low' },
    { ...at, model: 'openai/none' }, { ...at, model: 'bad' }, { ...at, model: 'openchamber/auto' }, { ...at, prompt: 'x', model: 'openchamber/auto' },
    { ...at, variant: 'high' }, { ...at, variant: 'wrong' }, { ...at, prompt: 'x', agent: 'helper' }, { ...at, prompt: 'x', agent: 'who' },
    { ...at, prompt: 'x', agent: 'pinned' }, { ...at, prompt: 'x', model, variant: 'wrong' }, { ...at, prompt: 'x', model: 'openai/none' },
    { ...at, prompt: '/review all of it', model }, { ...at, prompt: 'x', model, goal: true, goalTokenBudget: 5000 }, { ...at, goal: true },
    { ...at, prompt: 'x', goalTokenBudget: 5000 }, { ...at, prompt: 'x', goal: true, goalTokenBudget: 4 }, { ...at, prompt: 'x', goal: true, goalTokenBudget: null },
    { ...at, prompt: 'x', model, promptedBySessionId: 'ses_old' }, { ...at, prompt: 'x', model, promptedBySessionId: 'ses_gone' },
    { directory: join(repo, 'app'), prompt: 'x', model }, { ...at, worktree: {}, prompt: 'x' }, { ...at, pullRequest: 2, prompt: 'x', model },
    { projectId: 'openchamber:chats', prompt: 'x' }, [], null,
  ]) created.push(await send('', body));
  created.push(await send('', '{', true));
  group('create', created);

  const existing = [];
  for (const path of ['/ses_old', '/ses_bare', '/%20']) {
    for (const body of [{ ...at, prompt: 'more' }, { ...at, prompt: 'more', model: 'anthropic/claude', agent: 'build' }, { ...at }, { prompt: 'x' }, null, [],
      { ...at, prompt: '/go now' }, { ...at, prompt: 'x', goal: true }, { ...at, prompt: 'x', messageId: 'msg_1', variant: 'low', model }]) {
      reset();
      existing.push(await send(`${path}/send`, body));
      reset();
      existing.push(await send(`${path}/fork`, body));
    }
  }
  group('existing', existing);

  const failures = [];
  const down = { status: 500, body: { _tag: 'UnknownError', message: 'broken' } };
  const unknown = { status: 404, body: { _tag: 'CommandNotFoundError', command: 'go', message: 'no command' } };
  for (const denied of [{ prompt: down }, { model: down }, { command: unknown }, { command: down }, { synthetic: down }, { fork: down }, { message: down }, { prompt: { status: 200, body: { data: {} } } }]) {
    for (const prompt of ['plain', '/go now']) {
      for (const path of ['', '/ses_bare/send', '/ses_bare/fork']) {
        reset();
        refuse = denied;
        failures.push(await send(path, { ...at, prompt, model, goal: true }));
      }
    }
  }
  group('failures', failures);

  const stored = [];
  reset();
  for (const [path, body] of [
    ['/archive', { ids: ['ses_old', ' ses_bare '], archivedAt: 12 }], ['/archive', { ids: ['ses_old'] }], ['/archive', { ids: [] }], ['/archive', { ids: [1] }],
    ['/archive', { ids: Array(501).fill('x') }], ['/archive', { ids: ['x'], archivedAt: 0 }], ['/archive', { ids: ['x'], archivedAt: null }], ['/archive', []],
    ['/unarchive', { ids: ['ses_old'] }], ['/unarchive', {}], ['/ses_old/metadata'], ['/ses_gone/metadata'], ['/ses_old/metadata', { patch: { openchamber: { b: 2 } } }],
    ['/ses_old/metadata', { patch: [] }], ['/ses_old/metadata/compare-and-set', { patch: { openchamber: { b: 2 } }, expected: { openchamber: { a: 1 } } }],
    ['/ses_old/metadata/compare-and-set', { patch: {} }], ['/ses_old/links', { entries: [{ id: '1', title: 't', url: 'https://a.test/1', kind: 'issue' }], linked: true }],
    ['/ses_old/links', {}], ['/ses_old/links', null], ['/ses_gone/links', { entries: [], linked: true }], ['/ses_old/links', { extension: {} }],
    ['/ses_old/delete-if-archived', { archivedBefore: 5 }], ['/ses_old/delete-if-archived', { archivedBefore: -1 }],
  ]) stored.push([path, await send(path, body)]);
  group('stored', stored);

  reset();
  const scope = { root: chats, createChatDirectory: async () => join(chats, 'one'), discardChatDirectory: async directory => { events.push(['discard', directory]); } };
  const order = [];
  const archiveStore = { getAll: async () => ({}), entry: async () => undefined, forget: async () => ({ failedIds: [] }) };
  const sessionMetadataStore = { get: async id => ({ id }), setSessionMetadata: async (id, patch) => patch, updateSessionMetadata: async (id, decide) => ({ metadata: decide({}), changed: true }) };
  const tree = { name: 'side', branch: 'side', path: join(home, 'side') };
  const store = dependencies.worktreeBootstrapStore;
  const made = [];
  const injected = {
    ...dependencies, dataDir: undefined, archiveStore, sessionMetadataStore, chatsScope: scope,
    resolveWorktreeTopLevel: async directory => ({ root: directory, prefix: '' }), validateWorktreeDirectory: async () => ({ valid: true, insideWorktreeRoot: true }),
    isExistingBranchAvailableLocally: async (directory, branch) => branch !== 'missing',
    createWorktree: async (directory, input, { bootstrapStore, hydrateCheckout }) => {
      assert.equal(bootstrapStore, store);
      made.push([directory, input, await hydrateCheckout({ directory: tree.path, parentRemoteName: 'origin' })]);
      return tree;
    },
    createChangeRequestWorktree: async input => { made.push(input); if (input.number === 9) throw new Error('closed'); return tree; },
    readProjectSetup: async () => ({ setupWorktree: ['all'], trust: { trusted: false }, shared: { setupWorktree: ['shared'] }, personal: { setupWorktree: ['own $ROOT_PROJECT_PATH'], setupWorktreeMode: 'append', createWorktreeCommand: 'make' } }),
    resolveAutoSelection: async input => { order.push(input); return { model: { providerID: 'anthropic', id: 'claude', variant: 'max' }, agent: null }; },
    isAutoReady: async () => true, isOpenCodeDirectoryTrusted: async directory => !directory.endsWith('untrusted'),
  };
  const service = createOpenChamberSessionService(injected);
  assert.equal(service.archiveStore, archiveStore);
  assert.equal(service.sessionMetadataStore, sessionMetadataStore);
  assert.ok(service.sessionArchive.archive instanceof Function);
  group('service', Object.entries(service).map(([key, value]) => [key, value instanceof Function]).sort());
  const auto = { ...at, prompt: 'x', model: 'openchamber/auto' };
  const outcomes = [];
  for (const [body, options] of [
    [auto], [{ projectId: 'openchamber:chats', prompt: 'x', model }], [{ projectId: 'openchamber:chats', directory: repo }], [{ projectId: 'openchamber:chats', worktree: {} }],
    [{ projectId: 'openchamber:chats', prompt: 'x', agent: 'helper', model }], [{ ...at, worktree: { name: 'side' }, prompt: 'x', model }],
    [{ ...at, worktree: { name: 'side', existingBranch: 'missing' }, prompt: 'x', model }], [{ ...at, worktree: { name: 'side' }, model }],
    [{ ...at, pullRequest: 3, prompt: 'x', model }], [{ ...at, pullRequest: 9, prompt: 'x', model }],
    [{ directory: join(home, 'untrusted'), prompt: 'x' }], [{ directory: join(chats, 'one'), prompt: 'x' }],
    [{ ...at, prompt: 'x', model }, { beforePrompt: async id => { order.push(id, wire.length); } }], [{ ...at, prompt: 'x', model }, { beforePrompt: async () => { throw new Error('early'); } }],
    [{ ...at, model, title: 'T' }, { titleByUser: true, operatorParentId: 'ses_up', lead: true, chosenByAuto: true, startedByExtension: 'ext' }],
    [{ ...at, model }, { remoteOwner: { sessionId: 'ses_hub', hubLabel: 'hub' } }], [{ ...at, model }, { remoteHubLabel: 'hub' }],
  ]) {
    events.length = 0;
    wire.length = 0;
    outcomes.push([await settle(() => service.create(body, options)), [...events], [...wire]]);
  }
  const worktree = (await service.create({ ...at, worktree: { name: 'side' }, model })).worktree;
  assert.equal(worktree, tree);
  group('injected', [outcomes, order, made]);
  group('calls', await Promise.all([
    () => service.create(null), () => service.send('s', null), () => service.fork(undefined, {}), () => service.send(' ', { prompt: 'x' }), () => service.getMetadata(' '), () => service.getMetadata('s'),
    () => service.setMetadata('s', { patch: { a: 1 } }), () => service.setSessionLinks(''), () => service.resolveDirectory({ projectId: 'proj' }), () => service.resolveDirectory({}),
    () => service.projectPathFor(join(repo, 'app')), () => service.projectPathFor(home), () => service.archive(), () => service.unarchive({ ids: ['a'] }),
    () => service.moveToWorktree('s'), () => service.moveToWorktree('s', { ...at, worktree: { name: 'n', startRef: 'a', existingBranch: 'b' } }),
    () => createOpenChamberSessionService({ ...dependencies, dataDir: null }), () => createOpenChamberSessionService({ ...injected, hydrateWorktreeCheckout: undefined }).moveToWorktree('s'),
  ].map(settle)));

  let seed = 7;
  const pick = values => values[Math.floor((seed = (seed * 48271) % 2147483647) / 1024) % values.length];
  const names = [undefined, null, '', 'build', ' BUILD ', 'Pinned One', 'helper', 'gone', 'ghost'];
  const models = [undefined, null, '', 'openai/gpt', ' openai/gpt-up ', 'anthropic/claude', 'opencode/big-pickle', 'openchamber/auto', 'lost/one', 'broken'];
  const variants = [undefined, null, '', 'low', ' high ', 'max', 'none'];
  const cases = Array.from({ length: 1200 }, () => {
    const bound = pick([undefined, { providerID: 'openai', id: 'gpt', variant: pick(variants) }, { providerID: 'lost', id: 'one' }, { providerID: ' ', id: 'gpt' }]);
    const project = { id: 'proj', path: repo, defaultAgent: pick(names), defaultModel: pick(models), defaultVariant: pick(variants) };
    return {
      settings: pick([null, 1, 2, 3, 4, 5]) && {
        projects: pick([undefined, [project], [null, project]]), defaultAgent: pick(names), defaultModel: pick(models), defaultVariant: pick(variants), lastSelectedModel: pick(models),
        chatsDefaultModel: pick(models), hiddenModels: pick([undefined, 'x', [{ providerID: 'openai', modelID: 'gpt' }], [{ providerID: 'opencode', modelID: 'big-pickle' }, null]]),
        lastUsedEfforts: pick([undefined, null, { 'openai/gpt': pick(variants), 'anthropic/claude': pick(variants) }]),
      },
      models: pick([catalog, catalog, catalog, [], catalog.slice(1), catalog.slice(2), [{ ...catalog[0], enabled: false }, catalog[1]], [{ ...catalog[0], variants: undefined }]]),
      agents: pick([agents, agents, [{ id: 'ghost', hidden: true }, { ...agents[1], model: bound }], [{ id: 'helper', mode: 'subagent' }], [], null]),
      config: pick([[], [{ info: { default_agent: pick(names), model: pick(models) } }]]),
      body: { directory: repo, prompt: pick(['x', 'x', undefined]), agent: pick([undefined, undefined, 'build', 'ghost', 'helper']), model: pick([undefined, undefined, ...models]), variant: pick(variants) },
      ready: pick([true, false]), reuse: pick([false, true]), session: { agent: pick([undefined, 'build', 'gone']), model: pick([undefined, { providerID: 'openai', id: 'gpt', variant: pick(variants) }]) },
    };
  });
  const run = async item => {
    const calls = [];
    const note = name => async input => { calls.push([name, input]); return { id: 'ses_x', location: {} }; };
    const client = {
      plugin: { list: async () => ({ data: [{ state: { status: 'active' } }] }) }, model: { list: async () => ({ data: item.models }) },
      agent: { list: async () => { if (!item.agents) throw new Error('down'); return { data: item.agents }; } }, config: { get: async () => item.config },
      message: { list: async () => ({ data: [] }) },
      session: { create: note('create'), get: async () => ({ id: 'ses_x', ...item.session }), prompt: note('prompt'), synthetic: note('note'), switchModel: note('model'), switchAgent: note('agent') },
    };
    const isolated = createOpenChamberSessionService({ ...injected, readSettingsFromDiskMigrated: async () => item.settings, createOpenCodeClient: () => client, sanitizeProjects: rows => (Array.isArray(rows) ? rows : []).filter(Boolean),
      sessionKnowledgeRuntime: null, isAutoReady: async () => item.ready, resolveAutoSelection: async () => ({ model: { providerID: 'r', id: 'm' }, agent: 'routed' }) });
    return [await settle(() => item.reuse ? isolated.send('ses_x', item.body) : isolated.create(item.body)), calls];
  };
  const results = [];
  while (results.length < cases.length) results.push(...await Promise.all(cases.slice(results.length, results.length + 100).map(run)));
  assert.ok(results.filter(([{ value }]) => value).length > 200);
  group('selection', results);

  if (current) {
    const indexed = [];
    wire.length = 0;
    const latest = createOpenChamberSessionService({ ...injected, indexCreated: session => indexed.push(session) });
    await latest.create({ ...at, model }, { operatorParentId: 'ses_up', authority: 'full' });
    assert.equal(indexed[0].id, 'ses_new');
    assert.equal(wire.find(([method, path]) => method === 'POST' && path === '/session')[3].metadata.openchamber.authority, 'full');
    const seen = [];
    await latest.fork('ses_old', { ...at, prompt: 'x' }, id => { seen.push(id, wire.some(([, path]) => path.endsWith('ses_fork/prompt'))); });
    assert.deepEqual(seen, ['ses_fork', false]);
    report.push('ee5 additions ok');
  }
} finally {
  server.close();
  core.close();
  await rm(home, { recursive: true, force: true });
}
console.log(report.join('\n'));
