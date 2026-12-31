import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

const root = mkdtempSync('/tmp/opencode/oc-search-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomUUID();
const auth = `Basic ${randomUUID()}`;
const headers = { authorization: `Bearer ${token}` };
const row = (id, directory = root) => ({ id, title: id, location: { directory }, time: { created: 1, updated: 2 } });
const one = row('ses_first');
const two = row('ses_second');
const after = 'page+/=%';
const invisible = [{ ...row('ses_private'), metadata: { hidden: true } }, row('ses_outside', '/foreign')];
let stream, held, mode = 'ok', walks = 0, terminal = 0, text = 'secondneedle', present = true;
const upstream = createServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  assert.ok(req.headers.authorization === auth && !req.headers.cookie, 'Unexpected search credentials');
  assert.equal(req.method, 'GET');
  const list = pathname === '/api/session' && searchParams.has('limit');
  if (list) assert.equal(req.headers['x-opencode-directory'], undefined);
  else assert.equal(decodeURIComponent(req.headers['x-opencode-directory']), root);
  if (pathname === '/api/event') {
    stream = res;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    return res.write(': open\n\n');
  }
  res.setHeader('content-type', 'application/json');
  const reply = obj => res.end(JSON.stringify(obj));
  if (list) {
    const cursor = searchParams.get('cursor');
    if (!cursor) {
      walks++;
      if (mode === 'hold') { held = res; return; }
      return reply({ data: [one, ...invisible], cursor: { next: after } });
    }
    if (cursor === 'end') { terminal++; return reply({ data: [] }); }
    assert.equal(cursor, after);
    if (mode === 'error') return res.writeHead(503).end();
    const flags = {
      partial: { partial: true }, incomplete: { complete: false }, conflict: { next: 'more' },
      invalid: { cursor: { next: 1 } }, cycle: { cursor: { next: after } },
    }[mode];
    if (flags) return reply({ data: [row('ses_outside', '/foreign')], ...flags });
    return reply(present ? { data: [two], cursor: { next: 'end' } } : { data: [] });
  }
  if (pathname === '/api/session') return reply({ data: [] });
  if (pathname === '/api/session/active') return reply({ data: {} });
  const session = [one, two].find(s => pathname.split('/')[3] === s.id);
  assert.ok(session, 'Foreign or hidden session read');
  if (!pathname.endsWith('/message')) return reply({ data: session });
  const type = searchParams.get('type');
  const record = { id: `msg_${type}_${session.id}`, sessionID: session.id, type, time: { created: 3, completed: 4 } };
  if (type === 'user') record.text = session === one ? 'firstneedle' : text;
  else record.content = [{ type: 'text', text: 'answerneedle' }, { type: 'reasoning', text: 'secretneedle' }];
  return reply({ data: [record] });
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const wait = async (label, check) => {
  for (let i = 0; i < 160; i++) {
    if (await check()) return;
    await sleep(50);
  }
  assert.fail(label);
};
async function serve(test) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: profile, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  } });
  const exit = once(child, 'exit');
  try {
    const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
    assert.ok(base);
    const read = async (suffix, status = 200) => {
      const res = await fetch(`${base}/api/openchamber/message-search${suffix}`, {
        headers, method: suffix === '/index' ? 'DELETE' : 'GET',
      });
      assert.equal(res.status, status);
      return res.json();
    };
    const hits = async q => (await read(`?q=${q}`)).hits;
    assert.equal((await read('/status')).state, 'on');
    await test(read, hits);
  } finally {
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
  }
}
const send = (type, data, directory = root) => stream.write(`data: ${JSON.stringify({
  id: randomUUID(), type, location: { directory }, data: { sessionID: two.id, ...data }, created: 10,
})}\n\n`);
try {
  await serve(async (read, hits) => {
    await wait('initial index', async () => (await hits('answerneedle')).length === 2);
    assert.equal(terminal, 1);
    assert.equal((await hits('secondneedle'))[0].sessionId, two.id);
    assert.equal((await hits('secretneedle')).length, 0);
    await read('?q=firstneedle&directory=%2Fforeign', 403);
    send('session.deleted', {}, '/foreign');
    send('session.renamed', { title: 'Updated' });
    await wait('rename', async () => (await hits('secondneedle'))[0]?.sessionTitle === 'Updated');
    send('session.archived', {});
    await wait('archive', async () => (await hits('secondneedle&lifecycle=archived')).length === 1);
    text = 'changedneedle';
    send('session.idle', {});
    await wait('message update', async () => (await hits(text)).length === 1);
    assert.equal((await hits('secondneedle')).length, 0);
    send('message.removed', { messageID: `msg_user_${two.id}` });
    await wait('message removal', async () => (await hits(text)).length === 0);
    send('session.deleted', {});
    await wait('session deletion', async () => (await hits('answerneedle')).length === 1);
    mode = 'hold';
    await read('/index');
    await wait('held walk', () => held);
    mode = 'ok';
    await read('/index');
    await wait('old generation cancelled', () => held.destroyed);
    await wait('rebuild', async () => (await hits(text)).length === 1);
  });
  for (mode of ['partial', 'incomplete', 'conflict', 'invalid', 'cycle', 'error']) {
    const before = walks;
    await serve(async (_, hits) => {
      await wait(`retry ${mode}`, () => walks >= before + 2);
      assert.equal((await hits(text)).length, 1, mode);
    });
  }
  mode = 'ok';
  await serve(async (_, hits) => {
    const before = terminal;
    await wait('recovered terminal', () => terminal > before);
    assert.equal((await hits(text)).length, 1);
    present = false;
    stream.end();
    await wait('reconnect prune', async () => (await hits(text)).length === 0);
    assert.equal((await hits('firstneedle')).length, 1);
  });
  console.log('Search: two sessions, live changes and removal, generation cancellation, six incomplete walks, recovery and pruning');
} finally {
  upstream.closeAllConnections();
  upstream.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
