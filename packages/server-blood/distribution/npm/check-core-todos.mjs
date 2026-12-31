import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = mkdtempSync(join(tmpdir(), 'todos-'));
process.on('exit', () => rmSync(root, { force: true, recursive: true }));
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-todos/${name}.js`)));
const { flagFromConfig, flagFromOverrides, flagOnByDefault, createSessionTodosRuntime } = await load('runtime');
const { registerSessionTodosRoutes } = await load('routes');
assert.equal(flagFromOverrides('todo, all, -todo'), false);
assert.equal(flagFromOverrides('-all'), undefined);
assert.equal(flagOnByDefault('0.0.0-dev-01'), true);
const docs = values => values.map(experimental => ({ type: 'document', info: { experimental } }));
assert.equal(flagFromConfig(docs([{ todo: true }, { all_flags: false }])), undefined);
assert.equal(flagFromConfig(docs([{ all_flags: true }, { todo: false }])), false);
const sessionID = 'ses_demo';
const directory = '/project';
const events = [];
let send, status, stops = 0, pages = 0;
let release;
const pending = new Promise(resolve => { release = resolve; });
let notify;
const reading = new Promise(resolve => { notify = resolve; });
const options = {
  dataDir: root, buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  getFlagOverrides: () => 'todo', isSpaceDirectory: dir => dir === 'remote',
  globalEventHub: {
    subscribeEvent(callback) { send = callback; return () => stops++; },
    subscribeStatus(callback) { status = callback; return () => stops++; },
  },
  broadcast: event => events.push(event.properties),
  async fetchImpl(url) {
    if (!url.includes('/message')) return Response.json({ data: {} });
    if (++pages === 1) { notify(); await pending; }
    if (!url.includes('cursor=')) return Response.json({ data: [{ time: { created: 8, completed: 9 } }], cursor: { next: 'older' } });
    const tool = { type: 'tool', name: 'todowrite', state: { status: 'completed', input: { todos: [{ content: 'history' }] } } };
    return Response.json({ data: [{ time: { created: 2, completed: 3 }, content: [tool] }], cursor: {} });
  },
};
const todos = createSessionTodosRuntime(options);
await todos.start();
const read = () => todos.read(sessionID, directory);
const first = Promise.all([read(), read()]);
await reading;
const post = (type, fields) => send({ payload: { type, location: { directory }, created: 10, data: { sessionID, id: 'tool', ...fields } } });
post('session.tool.input.started', { name: 'todowrite' });
post('session.tool.called', { input: { todos: [null, { content: 'live', status: 'invalid' }] } });
post('session.tool.success');
release();
const [a, b] = await first;
assert.equal(pages, 2);
assert.equal(a.todos, b.todos);
assert.equal(a.todos, events.at(-1).todos);
assert.deepEqual(a.todos, [{ content: 'live', status: 'pending' }]);
assert.equal((await todos.read(sessionID, 'remote')).state, 'off');
status({ type: 'connect' });
assert.equal((await read()).todos, a.todos);
assert.equal(pages, 3);
post('session.revert.committed');
assert.equal(events.at(-1).todos, null);
assert.equal((await read()).todos[0].content, 'history');
assert.equal(pages, 5);
let route;
registerSessionTodosRoutes({ get(path, handler) { route = handler; } }, { sessionTodosRuntime: todos });
const res = { status(code) { this.code = code; return this; }, json(value) { return value; } };
await route({ params: { sessionId: 'x' }, query: {} }, res);
assert.equal(res.code, 400);
assert.equal((await route({ params: { sessionId: sessionID }, query: { directory } }, res)).state, 'ready');
await todos.stop();
assert.equal(stops, 2);
const saved = JSON.parse(readFileSync(join(root, 'session-todos.json'), 'utf8'));
assert.deepEqual(saved.sessions[sessionID].todos, [{ content: 'history', status: 'pending' }]);
const reloaded = createSessionTodosRuntime(options);
await reloaded.start();
assert.equal((await reloaded.read(sessionID, directory)).todos[0].content, 'history');
assert.equal(pages, 6);
await reloaded.stop();
console.log('Todo flag precedence, concurrent history, live updates, reconnect, revert, route validation and restart passed.');
