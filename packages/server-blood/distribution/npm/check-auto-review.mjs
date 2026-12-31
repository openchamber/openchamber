import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const A = 'ses_original';
const B = 'ses_review';
const directory = '/repo with spaces';
const prompts = {
  reviewStart: 'Review {{ handoff }} and {{handoff}}.', reviewRules: 'Review rules.',
  feedbackToImplementer: 'Feedback:\n{{review_feedback}}', responseToReviewer: 'Response: {{implementation_response}}',
};
const input = (extra = {}) => ({
  originalSessionID: A, reviewSessionID: B, directory, prompts,
  handoff: { text: 'Write a handoff.', instructions: 'Handoff rules.' }, ...extra,
});
const settled = status => run => run && run.status === status;
const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(read, what) {
  for (const end = Date.now() + 20_000; Date.now() < end; await pause(5)) {
    const value = await read();
    if (value) return value;
  }
  throw new Error(`Timed out: ${what}`);
}

async function openCode(replies = {}, { active = {}, children = [], onRequest } = {}) {
  const records = new Map();
  const seen = new Map();
  const log = [];
  const state = { records, seen, log, active, reverts: new Set(), fail: () => 0, missing: new Set(), onRequest, replies };
  const list = id => records.get(id) ?? records.set(id, []).get(id);
  let turn = 0;
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const { pathname, searchParams } = new URL(request.url, 'http://local');
    const body = raw ? JSON.parse(raw) : undefined;
    const reply = (value, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (request.method === 'POST' || pathname.endsWith('/message')) {
      log.push([request.method, request.url, request.headers.authorization, ...body ? [body] : []]);
    }
    await state.onRequest?.({ pathname, body });
    const status = state.fail(pathname, body);
    if (status) return reply({ error: 'boom' }, status);
    if (pathname === '/api/session/active') return reply({ data: state.active });
    const [, id, action] = /^\/api\/session\/([^/]+)(?:\/(.+))?$/.exec(pathname) ?? [];
    if (!id || state.missing.has(id)) return reply({ error: 'gone' }, 404);
    if (!action) {
      const parentID = children.find(([child]) => child === id)?.[1];
      return reply({ data: { id, parentID, revert: state.reverts.has(id) ? { messageID: 'x' } : null } });
    }
    if (action === 'revert/commit') {
      state.reverts.delete(id);
      return response.writeHead(204).end();
    }
    if (action === 'message') {
      const from = Number(searchParams.get('cursor') ?? 0);
      const data = list(id).toReversed().slice(from, from + Number(searchParams.get('limit')));
      return reply({ data, cursor: data.length ? { next: String(from + data.length) } : {} });
    }
    const type = action === 'prompt' ? 'user' : 'synthetic';
    if (seen.has(body.id)) {
      return seen.get(body.id) === `${id}:${type}` ? reply({ data: { id: body.id } })
        : reply({ _tag: 'ConflictError', message: 'conflict', resource: body.id }, 409);
    }
    seen.set(body.id, `${id}:${type}`);
    list(id).push({ type, id: body.id, text: body.text });
    const scripted = type === 'user' ? state.replies[id]?.shift() : undefined;
    if (scripted !== undefined) {
      const { text, error, outcome = 'succeeded' } = scripted.at ? { text: scripted } : scripted;
      const created = ++turn;
      list(id).push({
        type: 'assistant', id: `msg_reply${created}`, content: text ? [{ type: 'text', text }] : [],
        time: { created, completed: created }, error: error && { message: error },
      }, { type: 'idle', id: `msg_idle${created}`, outcome, time: { created } });
    }
    return reply({ data: { id: body.id } });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return Object.assign(state, {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); },
  });
}

const load = root => import(pathToFileURL(resolve(root, 'lib/auto-review/runtime.js')));
function counter(start) {
  let at = start;
  return () => ++at;
}
function runtimeFor(api, url, dataDir, extra = {}) {
  const calls = [];
  const on = {};
  const hub = {
    subscribeEvent: handler => { on.event = handler; return () => calls.push('unsubscribed'); },
    subscribeStatus: handler => { on.status = handler; return () => {}; },
  };
  const runtime = api.createAutoReviewRuntime({
    globalEventHub: hub, buildOpenCodeUrl: route => `${url}${route}`, getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic local' }),
    broadcastUiEvent: event => calls.push(event), onRunSettled: id => calls.push(['settled', id]),
    onRunEnded: ended => calls.push(['ended', ended]), routeSend: send => { calls.push(['route', send]); },
    sessionKnowledgeRuntime: { sync: async (...args) => { calls.push(['sync', ...args]); return true; } },
    dataDir, now: counter(1_800_000_000_000), quietMs: 0, retryDelayMs: () => 5, subagentRecheckMs: 5, settleRecheckMs: 5, ...extra,
  });
  const written = async () => { await runtime.flush(); await pause(5); };
  return {
    runtime, calls, written, connect: () => on.status({ type: 'connect' }),
    emit: (type, properties) => on.event({ translated: () => [{ type, properties }] }),
    find: (id = A) => runtime.snapshot().runs.find(run => run.originalSessionID === id),
    async end() { await written(); runtime.stop(); await runtime.flush(); },
  };
}

async function scenarios(root, reference) {
  const { random } = Math;
  Math.random = () => 0.5;
  const api = await load(root);
  const work = await mkdtemp(join(tmpdir(), 'auto-review-'));
  const out = {};
  const printed = [];
  for (const level of ['log', 'warn']) console[level] = (...args) => printed.push([level, ...args.map(String)]);
  const plain = text => text.replaceAll(work, '<work>').replace(/127\.0\.0\.1:\d+/g, '<host>').replaceAll(`.${process.pid}.tmp`, '.<pid>.tmp');
  const { FINAL_MARKER_CLEAN: clean, FINAL_MARKER_DISPUTED: disputed } = api;
  async function scenario(name, replies, act, { extra, seed, ...options } = {}) {
    const dataDir = join(work, name);
    const server = await openCode(replies, options);
    if (seed !== undefined) {
      await mkdir(dataDir);
      await writeFile(join(dataDir, 'auto-review.json'), seed);
    }
    printed.length = 0;
    const host = runtimeFor(api, server.url, dataDir, extra);
    const result = await act({ ...host, server, dataDir });
    await host.end();
    const files = {};
    for (const file of await readdir(dataDir).catch(() => [])) {
      const path = join(dataDir, file);
      if ((await stat(path)).isFile()) files[file] = [(await stat(path)).mode & 0o777, await readFile(path, 'utf8')];
    }
    await server.close();
    out[name] = JSON.parse(plain(JSON.stringify({ result, calls: host.calls, log: server.log, files, printed })));
  }
  const review = (status, extra) => async ({ runtime, find, written }) => {
    runtime.start();
    const first = await runtime.startRun(input(extra));
    await until(() => settled(status)(find()), status);
    await written();
    return [first, runtime.snapshot(), runtime.speaksFor(B, 0), runtime.speaksFor(A, Infinity), runtime.hasLiveWork()];
  };
  const alone = { handoff: undefined };

  try {
    out.values = {
      exports: Object.entries(api).map(([key, value]) => value instanceof Function ? [key, value.name, value.length] : [key, value]).sort(),
      verdicts: ['', ' \n\n', clean, `x\r\n ${clean.toLowerCase()} \n\u00a0\n`, `a\n\n${disputed}`, `${clean} because`, `\ufeffa\n${clean}\nb`,
        `\ud800 lone\n${clean}`].map(api.readReviewVerdict),
      disputes: ['none', 'Disputed findings:', 'Disputed findings: old\n> **Disputed Findings:** `new` one\nmore', 'x\n## disputed findings:\n\n',
        '\ud83d\ude00'.repeat(1500), 'y'.repeat(2000), 'y'.repeat(2001)].map(api.readDisputeSummary),
    };
    await scenario('loop', { [A]: ['The $& handoff $1 {{handoff}}.', 'Fixed \ud83d\ude00.'], [B]: ['1. Blocker: $`.', `Nit: a name.\n${clean}`] }, review('clean'));
    await scenario('silent', { [B]: [clean] }, review('clean', alone));
    await scenario('disputed', { [B]: [`Fine.\n**Disputed findings:**\n2. Mine.\n${disputed}`] }, review('disputed', alone));
    await scenario('bareDispute', { [B]: [disputed] }, review('disputed', alone));
    const rounds = who => Array.from({ length: 7 }, (_, i) => `${who} ${i}`);
    await scenario('limit', { [A]: rounds('fixed'), [B]: rounds('open') }, review('limit', alone));
    await scenario('failedTurn', { [A]: [{ outcome: 'failed', error: 'e'.repeat(3000) }] }, review('failed'));
    await scenario('interrupted', { [A]: [{ outcome: 'interrupted', text: 'half' }] }, review('stopped'));
    await scenario('emptyReply', { [B]: [{}] }, review('failed', alone));
    await scenario('sendFails', {}, async host => {
      host.server.fail = path => path.endsWith('/prompt') ? 500 : 0;
      return review('failed')(host);
    });
    await scenario('sendGone', {}, async host => {
      host.server.fail = path => path.endsWith('/synthetic') ? 404 : 0;
      return review('failed', alone)(host);
    });
    await scenario('sessionGone', {}, async host => {
      host.server.missing.add(B);
      return review('failed', alone)(host);
    });
    await scenario('stagedRevert', { [A]: ['handoff'], [B]: [clean] }, async host => {
      host.server.reverts.add(A).add(B);
      return review('clean')(host);
    });
    await scenario('conflict', { [A]: ['handoff'], [B]: [clean] }, async host => {
      let once = true;
      host.server.onRequest = ({ pathname, body }) => {
        if (once && pathname.endsWith(`${A}/prompt`)) { host.server.seen.set(body.id, 'ses_other:user'); once = false; }
      };
      return review('clean')(host);
    });
    await scenario('conflictTwice', {}, async host => {
      host.server.onRequest = ({ pathname, body }) => {
        if (pathname.endsWith('/prompt')) host.server.seen.set(body.id, 'ses_other:user');
      };
      return review('failed')(host);
    });
    await scenario('subagents', { [B]: [clean] }, async host => {
      setTimeout(() => { host.server.active = {}; }, 60);
      return (await review('clean', alone)(host)).length;
    }, { active: { ses_child: { type: 'running' } }, children: [['ses_child', B]] });
    await scenario('stop', {}, async ({ runtime, find, emit, written, server }) => {
      const held = [runtime.holdsDelivery(A)];
      runtime.start();
      await runtime.startupLoad;
      held.push(runtime.holdsDelivery(A));
      server.active = { [A]: { type: 'running' } };
      await runtime.startRun(input());
      held.push(runtime.holdsDelivery(A), runtime.hasLiveWork());
      await runtime.flush();
      const removed = await runtime.removeRun(A);
      held.push(removed, await runtime.removeRun(A), runtime.isRunning(A), runtime.hasLiveWork());
      await runtime.startRun(input());
      emit('session.deleted', { sessionID: A });
      await until(() => !find(), 'deleted');
      await written();
      emit('session.deleted', {});
      emit('session.status', { sessionID: A, status: {} });
      return held;
    });
    await scenario('reviewerDeleted', {}, async ({ runtime, emit, find, server }) => {
      runtime.start();
      server.active = { [B]: { type: 'running' } };
      await runtime.startRun(input(alone));
      await pause(40);
      const before = server.log.length;
      server.active = {};
      server.missing.add(B);
      emit('session.status', { sessionID: B, status: { type: 'busy' } });
      emit('session.deleted', { sessionID: B });
      await until(() => settled('failed')(find()), 'reviewer deleted');
      return [before, find()];
    });
    await scenario('refusals', {}, async ({ runtime, server }) => {
      runtime.start();
      server.active = { [A]: { type: 'running' }, [B]: { type: 'running' } };
      const both = await Promise.allSettled([runtime.startRun(input()), runtime.startRun(input({ directory: '/second' }))]);
      const bad = [undefined, {}, input({ reviewSessionID: A }), input({ directory: '  ' }), input({ originalSessionID: 'a/b' }),
        input({ prompts: { ...prompts, reviewRules: 'x'.repeat(100_001) } }), input({ handoff: { text: '', instructions: '' } })];
      const refused = await Promise.allSettled([...bad.map(value => runtime.startRun(value)), runtime.removeRun('x'), runtime.removeRun(null)]);
      const describe = ({ status, value, reason }) => [status, value, reason?.name, reason?.message, reason?.status];
      return [...both, ...refused].map(describe);
    });
    const saved = (extra = {}) => ({
      originalSessionID: A, reviewSessionID: B, directory, status: 'running', step: 'review', round: 1, prompts,
      send: { sessionID: B, text: 'Review this.', context: ['Rules.', ' '], contextIDs: ['msg_context01', 'msg_context02'], messageID: 'msg_prompt001', afterIdleID: null },
      awaiting: null, startedAt: 1, updatedAt: 1, ...extra,
    });
    const file = (...runs) => JSON.stringify({ version: 1, revision: 7, runs });
    const resume = status => async ({ runtime, find }) => {
      runtime.start();
      await runtime.startupLoad;
      await until(() => settled(status)(find()), `resume ${status}`);
      return runtime.snapshot();
    };
    await scenario('resume', { [B]: [`${disputed}`] }, resume('disputed'),
      { seed: file(saved({ extra: 'dropped' }), { originalSessionID: 'ses_broken', reviewSessionID: 'ses_other', directory, status: 'nonsense' }, null, 'x') });
    await scenario('resumeWithoutIds', {}, resume('failed'),
      { seed: file(saved({ send: { sessionID: B, text: 't', context: ['Rules.'], messageID: 'msg_prompt001' } })) });
    const loaded = async ({ runtime }) => { runtime.start(); await runtime.startupLoad; await runtime.startRun(input()); return runtime.snapshot(); };
    const idle = { active: { [A]: { type: 'running' } } };
    await scenario('notJson', {}, loaded, { ...idle, seed: '{"runs":' });
    await scenario('notReviews', {}, loaded, { ...idle, seed: '[]' });
    const old = Array.from({ length: 103 }, (_, i) => saved({ originalSessionID: `ses_old${i}`, status: 'clean', send: null, updatedAt: (i * 37) % 11 }));
    await scenario('crowded', {}, loaded, { ...idle, seed: file(...old) });
    await scenario('unwritable', {}, async ({ runtime, dataDir }) => {
      await mkdir(dataDir);
      await chmod(dataDir, 0o500);
      runtime.start();
      const [failed] = await Promise.allSettled([runtime.startRun(input())]);
      await chmod(dataDir, 0o700);
      return [failed.status, failed.reason?.code, runtime.snapshot()];
    });
    await scenario('hub', {}, async ({ runtime, connect, find, written, server }) => {
      let calls = 0;
      server.fail = path => path.endsWith('/active') && ++calls === 1 ? 503 : 0;
      const release = runtime.start();
      await runtime.startRun(input({ handoff: undefined }));
      await until(() => calls === 1, 'first read');
      await pause(20);
      server.replies[B] = [clean];
      connect();
      await until(() => settled('clean')(find()), 'after connect');
      await written();
      release();
      release();
      return calls > 1;
    }, { extra: { retryDelayMs: () => 60_000 } });
    Math.random = random;
    await scenario('parallel', {}, async ({ runtime, calls, written, server }) => {
      const ids = Array.from({ length: 12 }, (_, i) => String(i).padStart(2, '0'));
      for (const i of ids) {
        server.replies[`ses_o${i}`] = [`handoff ${i}`, `fixed ${i}`];
        server.replies[`ses_r${i}`] = [`open ${i}`, clean];
      }
      runtime.start();
      await Promise.all(ids.map(i => runtime.startRun(input({ originalSessionID: `ses_o${i}`, reviewSessionID: `ses_r${i}` }))));
      await until(() => runtime.snapshot().runs.every(settled('clean')), 'parallel');
      await written();
      const sent = server.log.filter(([method]) => method === 'POST').map(([, url, , body]) => `${url} ${body.text}`).sort();
      calls.length = server.log.length = 0;
      return sent;
    }, { extra: { now: Date.now } });
    Math.random = () => 0.5;
    delete out.parallel.files;
    delete out.parallel.printed;

    const express = createRequire(join(reference, 'index.js'))('express');
    const busy = await openCode({}, { active: { [A]: { type: 'running' } } });
    const host = runtimeFor(api, busy.url, join(work, 'routes'));
    host.runtime.start();
    const app = express().use(express.json());
    api.registerAutoReviewRoutes(app, host.runtime);
    const http = await new Promise(done => { const started = app.listen(0, '127.0.0.1', () => done(started)); });
    out.routes = [];
    for (const [method, path, body] of [['GET', ''], ['POST', '/runs', input()], ['POST', '/runs', input()], ['POST', '/runs', {}], ['GET', ''],
      ['DELETE', `/runs/${A}`], ['DELETE', `/runs/${A}`], ['DELETE', '/runs/a%20b']]) {
      const response = await fetch(`http://127.0.0.1:${http.address().port}/api/auto-review${path}`, {
        method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
      });
      out.routes.push([response.status, await response.json()]);
    }
    const responses = [];
    const response = { status(code) { responses.push(code); return this; }, json(body) { responses.push(body); } };
    const handlers = [];
    const take = (_path, handler) => handlers.push(handler);
    for (const error of [Object.assign(new Error('full'), { status: 507 }), Object.assign(new Error('odd'), { status: '409' }), new TypeError('bad'), null, 'text']) {
      api.registerAutoReviewRoutes({ get: take, post: take, delete: take }, { load: () => Promise.reject(error) });
      await handlers.at(-3)({ params: {} }, response);
    }
    out.routes.push(responses);
    await new Promise(done => { http.close(done); http.closeAllConnections(); });
    await host.end();
    await busy.close();
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  return out;
}

const self = fileURLToPath(import.meta.url);
function child(...args) {
  const running = spawn(process.execPath, [self, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  let text = '';
  running.stdout.on('data', chunk => { text += chunk; });
  return { running, done: new Promise(done => running.on('close', (code, signal) => done({ code, signal, text }))) };
}

async function restart(first, second, killAt) {
  const dataDir = await mkdtemp(join(tmpdir(), 'auto-review-kill-'));
  let kill;
  const killed = new Promise(done => { kill = done; });
  const server = await openCode({ [A]: ['handoff', 'fixed'], [B]: ['open', FINISH] });
  let requests = 0;
  server.onRequest = async ({ pathname }) => {
    if (!/\/(prompt|synthetic)$/.test(pathname) || ++requests !== killAt) return;
    kill();
    await pause(30);
  };
  try {
    const one = child('--resume', first, server.url, dataDir, 'start');
    await Promise.race([killed, one.done.then(({ code }) => { throw new Error(`Finished before the kill: ${code}`); })]);
    one.running.kill('SIGKILL');
    assert.equal((await one.done).signal, 'SIGKILL');
    await pause(40);
    const two = await child('--resume', second, server.url, dataDir, 'continue').done;
    assert.equal(two.code, 0);
    const shown = [A, B].map(id => server.records.get(id).filter(({ type }) => type === 'user' || type === 'synthetic').map(({ type, text }) => [type, text]));
    return { shown, final: JSON.parse(two.text) };
  } finally {
    await server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}
const FINISH = 'FINAL_REVIEW_STATUS: no_remaining_findings';

const [mode, ...rest] = process.argv.slice(2);
if (mode === '--scenarios') {
  const result = await scenarios(...rest);
  process.stdout.write(JSON.stringify(result));
} else if (mode === '--resume') {
  const [root, url, dataDir, phase] = rest;
  console.log = console.warn = () => {};
  const host = runtimeFor(await load(root), url, dataDir, { now: Date.now });
  host.runtime.start();
  await host.runtime.startupLoad;
  if (phase === 'start') await host.runtime.startRun(input());
  const run = await until(() => settled('clean')(host.find()) && host.find(), 'finish after a restart');
  await host.end();
  const { startedAt, updatedAt, ...stable } = run;
  assert(updatedAt >= startedAt);
  process.stdout.write(JSON.stringify(stable));
} else {
  const [actual, reference] = [mode, ...rest].map(root => resolve(root));
  const run = async root => {
    const { code, text } = await child('--scenarios', root, reference).done;
    assert.equal(code, 0, `Scenarios failed for ${root}`);
    return JSON.parse(text);
  };
  const result = await run(actual);
  const expected = await run(reference);
  for (const key of Object.keys(expected)) assert.deepEqual(result[key], expected[key], key);
  assert.deepEqual(result, expected);
  const pairs = [[reference, reference], [actual, actual], [reference, actual], [actual, reference]];
  const [sends, handoffAndFeedback, reviewAndAnswer] = [[1, 2, 4, 5, 6, 8], 3, 5];
  for (const killAt of sends) {
    const outcomes = await Promise.all(pairs.map(([first, second]) => restart(first, second, killAt)));
    for (const outcome of outcomes) assert.deepEqual(outcome, outcomes[0], `Restart at send ${killAt}`);
    assert.deepEqual(outcomes[0].shown.map(rows => rows.length), [handoffAndFeedback, reviewAndAnswer], `Repeated or lost messages at send ${killAt}`);
  }
  console.log(`${Object.keys(result).length} auto-review scenarios and ${sends.length * pairs.length} restarts match 2.12.1`);
}
