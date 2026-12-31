import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const failure = error => ({ name: error.name, message: error.message, code: error.code });
const attempt = work => { try { return { value: work() }; } catch (error) { return { thrown: failure(error) }; } };
const settle = work => work.then(value => ({ value }), error => ({ thrown: failure(error) }));

function text({ toSearchTerms, toMatchExpression, buildSnippet, countMatches, MATCH_START, MATCH_END }) {
  const queries = ['', '  ab  ', 'one two three', 'пошук  сесії', '"quoted" a"b"c', '\u00a0wide\u2003space ', '👍👍👍 👍👍', '\ud800xx ok\udc00z', null, undefined, 12345];
  const bodies = ['', 'short', 'İstanbul one two three', `${'пошук довгого тексту '.repeat(30)}СЕСІЇ one\n\n two ${'tail '.repeat(60)}`,
    'oneoneone twoone', `${'x'.repeat(200)}three${'y'.repeat(200)}`, 'a\ud800one two', null, undefined, 7, new Uint8Array([111, 110, 101])];
  const rows = [MATCH_START, MATCH_END];
  for (const query of queries) {
    const terms = toSearchTerms(query);
    rows.push([terms, toMatchExpression(query)]);
    for (const body of bodies) rows.push([attempt(() => buildSnippet(body, terms)), attempt(() => buildSnippet(body, terms, 12)), countMatches(body, terms)]);
  }
  return rows;
}

const normalize = sql => sql?.replace(/\s+/g, '');
const schemaOf = db => db.all('SELECT type,name,sql FROM sqlite_master ORDER BY name').map(({ type, name, sql }) => [type, name, normalize(sql)]);

function store({ openMessageSearchStore, toMatchExpression }, { loadSqliteOpener }) {
  const opener = loadSqliteOpener();
  const db = opener(':memory:');
  const index = openMessageSearchStore(db);
  const out = [Object.keys(index).sort(), schemaOf(db), index.counts(), index.readSession('none')];
  let seed = 7;
  const next = limit => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  const words = ['common', 'Common', 'needle', 'сесія', 'rare', 'it"s'];
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  for (const id of ids) index.upsertSession({ id, directory: `/d${next(3)}`, title: id, createdAt: next(9), archivedAt: next(2) ? null : 5, lifecycleKnown: next(4) > 0 });
  const messages = Array.from({ length: 160 }, (_, i) => ({
    id: `m${i}`, messageId: i % 5 ? undefined : `base${i % 20}`, sessionId: ids[next(ids.length)], role: next(2) ? 'user' : 'assistant', createdAt: next(40),
    text: Array.from({ length: 1 + next(5) }, () => words[next(words.length)]).join(' '),
  }));
  index.putMessages(messages);
  index.putMessages([{ ...messages[3], text: 'common replaced' }, messages[4]]);
  index.putMessages([]);
  for (const query of ['common', 'needle rare', 'сесія', 'it"s', 'missing']) {
    const match = toMatchExpression(query);
    for (const lifecycle of [undefined, 'active', 'archived', 'all']) for (const role of [null, 'user']) for (const directories of [undefined, ['/d0', '/d2']]) {
      for (const order of [undefined, 'asc']) for (const sessionId of [null, 'b']) {
        const first = index.search({ match, lifecycle, role, directories, order, sessionId, limit: 6 });
        const last = first.at(-1);
        out.push(first, last && index.search({ match, lifecycle, role, directories, order, sessionId, limit: 6, before: { createdAt: last.createdAt, id: last.rowId } }));
      }
      let before = null;
      for (let page = 0; page < 5; page++) {
        const found = index.searchSessions({ match, lifecycle, role, directories, before, limit: 2, exclude: ['c', 'zz'], withTotals: !before });
        out.push(found);
        const last = found.hits.at(-1);
        if (!last) break;
        before = { createdAt: last.createdAt, sessionId: last.sessionId };
      }
    }
  }
  index.setArchiveState('a', 9); index.setArchiveState('b', undefined); index.renameSession('a', 'New'); index.moveSession('a', '/constructor');
  index.setCursor('a', 'user', 'cu', 'au'); index.setCursor('a', 'assistant', 'ca', 'aa'); index.markSynced('a', 77);
  index.upsertSession({ id: 'a', directory: 'constructor', title: null, archivedAt: 1 });
  out.push(index.readSession('a'), index.searchSessions({ match: toMatchExpression('common'), limit: 50, withTotals: true }).totals);
  index.resetSession('a', 'rev'); index.deleteSession('b'); index.markLifecycleComplete(); index.optimizeFts();
  out.push(index.readSession('a'), index.sessionIds(), index.counts());
  out.push(attempt(() => index.upsertSession({ id: 'x', directory: undefined })), attempt(() => index.upsertSession({ id: 'x', directory: null })),
    attempt(() => index.putMessages([{ ...messages[0], id: 'lost' }, { ...messages[1], id: null }])),
    attempt(() => index.search({ match: '"', limit: 1 })));
  return out;
}

function identity({ openMessageSearchStore, toMatchExpression }, { loadSqliteOpener }) {
  const real = loadSqliteOpener()(':memory:');
  const row = { sessionId: 'kept' };
  const reason = new RangeError('consumer');
  let failing = false;
  let returned = 0;
  let closed = 0;
  const index = openMessageSearchStore({ ...real, all: (...args) => failing ? (() => { throw reason; })() : args[0].includes('LIMIT ?') ? [row] : real.all(...args),
    iterate: () => ({ [Symbol.iterator]() { return this; }, next: () => ({ done: false, value: { seq: 1, sessionId: 's', createdAt: 1 } }), return() { returned++; return {}; } }),
    close() { closed++; real.close(); } });
  const match = toMatchExpression('common');
  assert.equal(index.search({ match, limit: 1 })[0], row);
  failing = true;
  assert.throws(() => index.search({ match, limit: 1 }), error => error === reason);
  assert.throws(() => index.searchSessions({ match, limit: 1 }), error => error === reason);
  assert.equal(returned, 1);
  index.close();
  assert.equal(closed, 1);
}

function columnTypes({ openMessageSearchStore }, { loadSqliteOpener }) {
  const real = loadSqliteOpener()(':memory:');
  const rows = [[9n, 'z'], ['7', 'y'], [5, 'x'], [5, 12n], [5, 3n], [5, 40], [5, new Uint8Array([1, 2])], [null, 'w'], [2n, 5n]];
  const picked = [];
  const index = openMessageSearchStore({ ...real, iterate: () => rows.map(([createdAt, sessionId], seq) => ({ seq, createdAt, sessionId })).values(),
    all(sql, params) { picked.push(params.map(String)); return []; } });
  for (const [createdAt, sessionId] of [[5, 'x'], [5, '10'], [6, 'a'], [100, ''], [5, '\ue000']]) {
    assert.throws(() => index.searchSessions({ match: 'm', limit: 20, before: { createdAt, sessionId } }), /Missing message in search snapshot/);
  }
  index.close();
  return picked;
}

function migrations({ openMessageSearchStore, toMatchExpression }, { loadSqliteOpener }) {
  const out = [];
  for (const version of ['3', '4', '2', '5']) {
    const db = loadSqliteOpener()(':memory:');
    openMessageSearchStore(db);
    db.exec(`UPDATE meta SET value='${version}'; INSERT INTO meta VALUES('reasoning','1'); INSERT INTO sessions(id,directory) VALUES('s','/r');
      INSERT INTO messages(id,message_id,session_id,role,created_at,text) VALUES('u','u','s','user',1,'kept text'),('r','r','s','reasoning',1,'kept thought')`);
    if (version === '3') db.exec('ALTER TABLE sessions DROP COLUMN archived_at; ALTER TABLE sessions DROP COLUMN lifecycle_known');
    const executed = [];
    const warnings = [];
    const { warn } = console;
    console.warn = (...args) => warnings.push(args);
    try {
      const index = openMessageSearchStore({ ...db, exec(sql) { executed.push(normalize(sql)); if (sql === 'VACUUM') throw new Error('disk full'); db.exec(sql); } });
      out.push(executed, index.search({ match: toMatchExpression('kept'), limit: 5 }), schemaOf(db), db.all('SELECT * FROM meta ORDER BY key'));
      executed.length = 0;
      const pages = { freelist_count: 5000, auto_vacuum: 0, page_count: 9000 };
      const closing = openMessageSearchStore({ ...db, exec(sql) { executed.push(normalize(sql)); if (sql === 'VACUUM') throw 'plain'; db.exec(sql); },
        get: (sql, params) => { const name = sql.split(' ').at(-1); return sql.startsWith('PRAGMA') && name in pages ? { [name]: pages[name] } : db.get(sql, params); } });
      closing.close({ reclaimSpace: true });
      out.push(executed);
    } finally { console.warn = warn; }
    out.push(warnings);
  }
  return out;
}

async function workers({ openMessageSearchWorkerStore }, { loadSqliteOpener }, { toMatchExpression }, dir) {
  const file = join(dir, 'worker.sqlite');
  const fallback = () => { throw new Error('the worker must own the index'); };
  const started = [];
  const { postMessage, terminate } = Worker.prototype;
  Worker.prototype.postMessage = function(...args) { if (!started.includes(this)) started.push(this); return postMessage.apply(this, args); };
  const out = [];
  try {
    const lost = [];
    const first = await openMessageSearchWorkerStore(file, fallback, { onUnexpectedExit: error => lost.push(failure(error)) });
    await first.upsertSession({ id: 's', directory: '/r', lifecycleKnown: true });
    await Promise.all([first.putMessages([{ id: 'm', sessionId: 's', role: 'user', createdAt: 1, text: 'common words' }]), first.markSynced('s', 4)]);
    out.push(await first.search({ match: toMatchExpression('common'), limit: 2 }), await first.searchSessions({ match: toMatchExpression('common'), limit: 2, withTotals: true }),
      await first.readSession('s'), await first.readSession('none'), await first.sessionIds(), await first.counts(), await first.optimizeFts(),
      await settle(first.upsertSession({ id: 'x', directory: null })), await settle(first.search({ match: '"', limit: 1 })), await settle(first.renameSession('s', () => {})));
    out.push(await first.close(), await first.close(), await settle(first.counts()), lost.slice(), existsSync(`${file}-wal`));
    const second = await openMessageSearchWorkerStore(file, fallback, { onUnexpectedExit: error => lost.push(failure(error)) });
    out.push(await second.counts());
    const ending = terminate.call(started.at(-1));
    const running = settle(second.searchSessions({ match: toMatchExpression('common'), limit: 2 }));
    await ending;
    out.push(await running, await settle(second.counts()), await second.close(), lost);
    out.push(await settle(openMessageSearchWorkerStore(join(dir, 'absent', 'x.sqlite'), fallback)));
    assert.equal(started.length, 2);
  } finally { Worker.prototype.postMessage = postMessage; }
  const db = loadSqliteOpener()(file);
  out.push(schemaOf(db), db.all('SELECT * FROM messages'), db.get('PRAGMA auto_vacuum'));
  db.close();
  return out;
}

const DAY = 86400000;
function openCode() {
  const sessions = Array.from({ length: 4 }, (_, i) => ({ id: `ses_${i}`, title: `Session ${i}`, location: { directory: `/repo/${i % 2}` }, time: { created: DAY + i, updated: DAY + 10 + i } }));
  sessions[3].parentID = 'ses_0';
  sessions[2].revert = { messageID: 'msg_2_user_4' };
  const requests = [];
  const messages = (id, type) => Array.from({ length: 7 }, (_, i) => ({ id: `msg_${id.at(-1)}_${type}_${i}`, type, time: { created: DAY + 100 + i, completed: type === 'assistant' && i < 6 ? 9 : undefined },
    ...type === 'user' ? { text: `question ${i}\n<terminal_context>\nsecret\n</terminal_context>\n` } : { content: [{ type: 'text', text: ` answer ${i} ` }, { type: 'reasoning', text: 'hidden' }, { type: 'text', text: 'end' }] } }));
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const [, , , id, , message] = url.pathname.split('/');
    requests.push([req.method, url.pathname, [...url.searchParams], req.headers['x-opencode-directory'], req.headers.authorization]);
    let body;
    if (!id) body = { data: sessions, cursor: {} };
    else if (message) { const row = messages(id, message.split('_')[2]).find(item => item.id === message); body = row && { data: row }; }
    else if (url.pathname.endsWith('/message')) body = { data: messages(id, url.searchParams.get('type')), cursor: { next: null } };
    else { const row = sessions.find(item => item.id === id); body = row && { data: row }; }
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body ?? { _tag: 'SessionNotFoundError', sessionID: id, message: 'gone' }));
  });
  return { server, requests, sessions };
}

async function runtime({ createMessageSearchRuntime }, { registerMessageSearchRoutes }, dir) {
  const { server, requests, sessions } = openCode();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const hub = new EventEmitter();
  const warnings = [];
  const broken = new Error('overlay unreadable');
  let overlay = async () => ({ ses_1: 55 });
  const live = createMessageSearchRuntime({
    dataDir: dir, buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`, getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic x' }),
    globalEventHub: {
      subscribeEvent: listener => { hub.on('event', listener); return () => hub.off('event', listener); },
      subscribeStatus: listener => { hub.on('status', listener); return () => hub.off('status', listener); },
      isConnected: () => false,
    },
    getArchivedSessions: () => overlay(), readSettings: async () => ({ enabled: true }),
    applyOwnedArchiveState: (session, archived) => archived && session.id in archived ? { ...session, time: { ...session.time, archived: archived[session.id] } } : session,
    logger: { warn: (...args) => warnings.push(args) },
  });
  const routes = new Map();
  registerMessageSearchRoutes({ get: (path, handler) => routes.set(`GET ${path}`, handler), delete: (path, handler) => routes.set(`DELETE ${path}`, handler) }, { messageSearchRuntime: live });
  const call = async (key, query = {}) => {
    const answer = { status: 200 };
    const res = { status(code) { answer.status = code; return res; }, json(body) { answer.body = body; return res; } };
    assert.equal(await routes.get(key)({ query }, res), res);
    if (answer.body.sizeBytes) answer.body.sizeBytes = 'some';
    return JSON.parse(JSON.stringify(answer));
  };
  const base = 'GET /api/openchamber/message-search';
  const until = async check => {
    for (let i = 0; i < 400; i++) {
      const { index } = await live.status();
      if (index && check(index)) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(`index did not settle: ${JSON.stringify(await live.status())} ${JSON.stringify(warnings)}`);
  };
  const out = [live.supported, [...routes.keys()], await call(`${base}/status`)];
  try {
    hub.emit('status', { type: 'connect' });
    await until(({ backfill }) => backfill.state === 'done' && backfill.total > 0);
    out.push(requests.splice(0).map(row => JSON.stringify(row)).sort());
    for (const query of [{ q: 'question' }, { q: 'answer end', limit: '2' }, { q: 'answer', before: `${DAY + 103}:zzz`, order: 'asc', directory: ' /repo/0 ' }, { q: 'answer', lifecycle: 'archived', role: 'assistant', limit: 'x' },
      { q: 'qu' }, { q: ['question'] }, { q: 'secret' }, { q: 'hidden' }, { q: 'question', session: 'ses_2' }, { q: 'question', before: 'bad', limit: '-4', role: 'system' }]) out.push(await call(base, query));
    for (const query of [{ q: 'question' }, { q: 'question', limit: '1' }, { q: 'answer', limit: '1', before: `${DAY + 106}:ses_2` }, { q: 'question', exclude: ['ses_0', ' '], directory: ['/repo/0', '/repo/1'] }, { q: 'qu' }, {},
      { q: 'question', limit: '0' }, { q: 'question', before: 'x' }, { q: 'question', exclude: Array(201).fill('s') }]) out.push(await call(`${base}/sessions`, query));
    const raw = await live.search({ query: 'question', limit: 1 });
    out.push(raw, await live.searchSessions({ query: 'question', limit: 1 }));
    const event = (payload, directory) => hub.emit('event', { directory, translated: () => [payload], payload });
    event({ type: 'session.updated', properties: { sessionID: 'ses_0', info: { title: 'Renamed', directory: '/moved' } } });
    event({ type: 'session.archived', created: 99, data: { sessionID: 'ses_0' }, properties: {} });
    event({ type: 'session.deleted', properties: { sessionID: 'ses_2' } }, 'global');
    await until(({ sessions: count }) => count === 2);
    out.push(await call(`${base}/sessions`, { q: 'question', lifecycle: 'archived' }));
    overlay = async () => { throw broken; };
    event({ type: 'session.unarchived', properties: { sessionID: 'ses_0' } });
    sessions.splice(0, 1);
    hub.emit('status', { type: 'connect' });
    for (let i = 0; warnings.length < 2 && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10));
    out.push(warnings.map(row => [...row]));
    const { terminate } = Worker.prototype;
    out.push(await call('DELETE /api/openchamber/message-search/index'), hub.listenerCount('event'));
    assert.equal(Worker.prototype.terminate, terminate);
    await live.setEnabled(false);
    out.push(await call(`${base}/status`), await call(base, { q: 'question' }), await call(`${base}/sessions`, { q: 'question' }), hub.listenerCount('event'), hub.listenerCount('status'));
  } finally {
    await live.stop();
    server.closeAllConnections();
    server.close();
  }
  const denied = new Error('no status');
  registerMessageSearchRoutes({ get: (path, handler) => routes.set(`GET ${path}`, handler), delete: (path, handler) => routes.set(`DELETE ${path}`, handler) },
    { messageSearchRuntime: { status: () => { throw denied; }, deleteIndex: async () => { throw null; }, search: async () => { throw {}; }, searchSessions: async () => { throw denied; } } });
  for (const key of routes.keys()) out.push(await call(key, { q: 'question' }));
  return out;
}

async function broken({ createMessageSearchRuntime }, dir) {
  const warnings = [];
  const live = createMessageSearchRuntime({ dataDir: join(dir, 'absent'), buildOpenCodeUrl: () => '', getOpenCodeAuthHeaders: () => ({}), readSettings: async () => ({ enabled: true }),
    globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {} }, logger: { warn: (...args) => warnings.push(args) } });
  const status = await live.status();
  await live.stop();
  return [status, warnings];
}

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/message-search/${name}.js`)));
  const names = ['store', 'sqlite', 'worker-store', 'runtime', 'routes', 'indexer'];
  const [storeModule, sqlite, workerStore, runtimeModule, routes, indexer] = await Promise.all(names.map(load));
  await assert.rejects(load('store-worker'), /^Error: message-search store-worker must run inside a worker thread$/);
  const dir = await mkdtemp(join(tmpdir(), 'message-search-'));
  try {
    identity(storeModule, sqlite);
    return {
      exports: [storeModule, workerStore, runtimeModule, routes, indexer].map(module => Object.keys(module)),
      text: text(storeModule), store: store(storeModule, sqlite), migrations: migrations(storeModule, sqlite),
      columnTypes: columnTypes(storeModule, sqlite), workers: await workers(workerStore, sqlite, storeModule, dir), runtime: await runtime(runtimeModule, routes, dir), broken: await broken(runtimeModule, dir),
    };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

const reference = await exercise(process.argv[2]);
const actual = await exercise(process.argv[3]);
for (const [part, expected] of Object.entries(reference)) assert.deepEqual(actual[part], expected, part);
console.log(`Message search matches: ${Object.entries(reference).map(([part, value]) => `${part} ${JSON.stringify(value).length}`).join(', ')} bytes`);
