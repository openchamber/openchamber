import assert from 'node:assert/strict';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PassThrough } from 'node:stream';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'lib', name + '.js')));
const { createOpenChamberControlService } = await load('openchamber-control/service');
const { OpenChamberControlError } = await load('openchamber-control/error');
const { createSessionFoldersStore } = await load('session-folders/store');
const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'control-service-'));
const cwd = process.cwd();
try {
  process.chdir(root);
  const calls = [];
  const stream = new PassThrough();
  const settings = { projects: [{ id: 'p', path: './project' }, { id: 'q', path: '/else', label: ' Other ' }] };
  const store = createSessionFoldersStore({ openchamberDataDir: root, fsPromises, path });
  let time = 0;
  const activity = [{ s: {} }, {}];
  const session = {
    get: async ({ sessionID }) => {
      if (sessionID === 'missing') throw Object.assign(new Error('missing'), { _tag: 'SessionNotFoundError' });
      return sessionID === 'paged' ? {} : { id: sessionID, location: { directory: '/repo x' }, time: {} };
    },
    list: async ({ cursor }) => cursor ? { data: [{ id: 'paged', location: { directory: '/paged' } }], cursor: { next: cursor } } : { data: [], cursor: { next: 'c' } },
    active: async () => activity.shift() ?? {},
    interrupt: async req => { calls.push(req); return { interrupted: true }; },
    form: {
      list: async () => [{ id: 'gone' }, { id: 'open', state: { status: 'pending' } }, { id: 'closed', state: { status: 'closed' } }],
      cancel: async req => {
        if (req.formID === 'gone') throw { _tag: 'FormAlreadySettledError' };
        calls.push(req);
      },
      get: async () => ({ fields: [] }), reply: async req => { calls.push(req); },
    },
  };
  const service = createOpenChamberControlService({
    readSettingsFromDiskMigrated: async () => settings,
    sanitizeProjects(projects) { assert.equal(projects, settings.projects); return projects; },
    chatsScope: { root: '/chats' }, chatRoots: ['/old'], sessionFoldersStore: store,
    resolveWorktreeRoot: async dir => dir, isOpenCodeDirectoryTrusted: async dir => dir !== '/blocked',
    buildOpenCodeUrl: () => 'http://127.0.0.1:1234/api/info', getOpenCodeAuthHeaders: () => ({}),
    createClient: config => {
      assert.equal(config.baseUrl, 'http://127.0.0.1:1234');
      assert.equal(config.fetch, fetch);
      calls.push(config.headers);
      return { session, permission: { reply: async req => { calls.push(req); } }, message: { list: async req => {
        calls.push(req);
        return { data: [{ id: 'a', type: 'assistant', time: { created: 1, completed: 2 }, content: [{ type: 'text', text: 'reply' }] }] };
      } } };
    },
    sessionService: { projectPathFor: async dir => dir, create: async payload => ({ sessionId: 'created', directory: payload.directory,
      promptDispatched: false, baselineAssistantMessageId: 'internal', stream }) },
    browserControl: { request: async (action, params, options) => { calls.push({ action, params, options }); return stream; } },
    notifyUser: async data => ({ status: 200, body: data }),
    now: () => time, sleep: async duration => { time += duration; },
  });
  assert.deepEqual((await service.execute('projects.list')).projects, [
    { id: 'p', path: path.join(root, 'project'), label: 'project' }, { id: 'q', path: '/else', label: 'Other' },
    { id: 'openchamber:chats', path: '/chats', label: 'Chats' },
  ]);
  const folder = await service.execute('folder.create', { projectId: 'p', name: 'New' });
  assert.equal(folder.scopeKey, path.join(root, 'project'));
  const created = await service.execute('session.create', { directory: '/old/thread', folder: 'Chats folder' });
  assert.equal(created.stream, stream);
  assert.equal(created.folder.name, 'Chats folder');
  assert.ok(!('baselineAssistantMessageId' in created));
  assert.equal((await service.execute('folder.list', { directory: '/chats/two' })).folders[0].memberCount, 1);
  assert.equal(await service.resolveSessionDirectory('paged'), '/paged');
  assert.equal(await service.resolveSessionDirectory('missing'), null);
  assert.equal(await service.stopSession('s'), true);
  assert.deepEqual(calls.at(-2), { 'x-opencode-directory': '%2Frepo%20x' });
  await service.answerPermission({ sessionID: 's', requestID: 'r', decision: 'once', message: 'ok' });
  assert.deepEqual(calls.at(-1), { sessionID: 's', requestID: 'r', decision: 'once', message: 'ok' });
  await service.answerForm({ sessionID: 's', formID: 'form', answer: { text: 'abc' } });
  assert.equal(calls.at(-1).formID, 'form');
  await service.dismissOpenForms('s');
  assert.deepEqual(calls.at(-1), { sessionID: 's', formID: 'open' });
  const messages = await service.execute('session.messages', { sessionId: 's', wait: true, timeout: 2, role: 'assistant' });
  assert.equal(time, 500);
  assert.equal(messages.sessionStatus.type, 'idle');
  assert.equal(messages.messages[0].text, 'reply');
  const { signal } = new AbortController();
  assert.equal(await service.execute('browser.open', { url: 'https://example.invalid' }, '/repo', { signal }), stream);
  assert.equal(calls.at(-1).options.signal, signal);
  assert.deepEqual(calls.at(-1).params, { url: 'https://example.invalid/' });
  assert.equal(calls.at(-1).options.timeoutMs, 45000);
  await assert.rejects(service.execute('browser.click', { ref: 'bad' }), /must be a ref/);
  await assert.rejects(service.execute('session.status', { sessionId: 's', directory: '/blocked' }), error => error instanceof OpenChamberControlError && error.statusCode === 403);
  await assert.rejects(service.execute('session.status', { sessionId: 'missing', directory: '/repo' }), error => error.statusCode === 404 && error.code === 'session_not_found');
  await assert.rejects(service.execute('session.messages', { sessionId: 's', wait: true }, undefined, { signal: AbortSignal.abort() }), error => error.statusCode === 499);
  assert.equal((await service.execute('notify.send', { title: 'test' }, '/repo')).directory, '/repo');
  const child = { id: 'child', location: { directory: '/repo' }, metadata: { openchamber: { kind: 'operator-child', parentID: 'lead' } } };
  const placed = { id: 'placed', location: { directory: '/repo' }, metadata: { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'hub', hubLabel: 'Hub', sessionId: 'lead' } } } };
  const registered = [], interrupted = [];
  const owner = createOpenChamberControlService({
    readSettingsFromDiskMigrated: async () => settings, sanitizeProjects: projects => projects,
    buildOpenCodeUrl: () => 'http://127.0.0.1:1234/api/info', getOpenCodeAuthHeaders: () => ({}),
    createClient: () => ({ session: { active: async () => ({}), get: async ({ sessionID }) => ({ child, placed })[sessionID] ?? { id: sessionID },
      interrupt: async ({ sessionID }) => { interrupted.push(sessionID); return { interrupted: true }; } } }),
    sessionService: { send: async sessionId => ({ sessionId, directory: '/repo', promptDispatched: true }) },
    dispatchResults: { pending: () => [], noteParentMessage: async () => {}, register: async entry => { registered.push(entry); return { id: 'd' }; } },
  });
  await owner.execute('session.send', { sessionId: 'child', prompt: 'Again' }, '/repo', { contextSessionId: 'lead' });
  assert.deepEqual(registered.map(entry => [entry.parentSessionId, entry.sessionId]), [['lead', 'child']]);
  const hubCaller = { hub: 'hub', hubLabel: 'Hub' };
  assert.deepEqual(await owner.execute('session.stop', { sessionId: 'placed', remoteOwner: { sessionId: 'lead' } }, '/repo', { hubCaller }), { sessionId: 'placed', stopped: true });
  assert.deepEqual(interrupted, ['placed']);
  await assert.rejects(owner.execute('session.stop', { sessionId: 'placed', remoteOwner: { sessionId: 'other' } }, '/repo', { hubCaller }), error => error.statusCode === 403);
  assert.deepEqual(interrupted, ['placed']);
  stream.end();
  console.log('control service: unrelated cwd, Chats, folders, SDK, streams, cancellation and errors passed');
} finally { process.chdir(cwd); await fsPromises.rm(root, { recursive: true, force: true }); }
