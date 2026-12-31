import { checkProfile } from './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

const cli = process.env.OCPROCESS_TEST_BINARY;
const binary = path.resolve(process.argv[2]);
const home = await mkdtemp('/tmp/opencode/oc-prompt-');
const profile = await mkdtemp('/tmp/opencode/oc-profile-');
const password = randomUUID();
const token = randomUUID();
const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
const cleanup = [];
async function launch(command, args, extra) {
  const child = spawn(command, args, { cwd: home, env: { ...process.env, ...extra } });
  const exited = once(child, 'exit');
  cleanup.push(async () => {
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Listener startup timed out')), 15000);
    child.once('exit', () => { clearTimeout(timer); reject(Error('Listener exited')); });
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on('line', line => {
        const url = /listening on (http:\/\/127\.0\.0\.1:\d+)/i.exec(line)?.[1];
        if (url) { clearTimeout(timer); resolve(url); }
      });
    }
  });
}
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanup.push(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
try {
  process.chdir(home);
  const calls = [];
  const peer = await listen(createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw).model);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: {"id":"chatcmpl-test","object":"chat.completion.chunk","created":1,"model":"local","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  }));
  await writeFile(path.join(home, 'opencode.json'), JSON.stringify({
    model: 'fixture/local', providers: { fixture: {
      name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: `${peer}/v1`, apiKey: 'fixture' },
      models: { local: { modelID: 'local', name: 'Local' } },
    } },
  }));
  const bundled = cli.endsWith('/serve.mjs');
  const target = await launch(bundled ? 'node' : cli, [...(bundled ? [cli] : []), 'serve', '--hostname', '127.0.0.1', '--port', '0'], {
    OPENCODE_PASSWORD: password, OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
  });
  const port = Number(new URL(target).port);
  const native = await launch(binary, [], {
    OPENCHAMBER_LOCAL_DIRECTORY: home, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: authorization,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
  });
  checkProfile();
  const post = (url, auth, body) => fetch(url, { method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const messages = new Map();
  for (const title of ['first', 'second']) {
    const created = await post(`${target}/api/session`, authorization, { title, location: { directory: home },
      model: { providerID: 'fixture', id: 'local' } });
    assert.equal(created.status, 200);
    const session = (await created.json()).data.id;
    const res = await post(`${native}/api/session/${session}/prompt`, `Bearer ${token}`, { text: 'fixture' });
    assert.equal(res.status, 200);
    const message = (await res.json()).data.id;
    assert.match(message, /^msg_/);
    messages.set(message, session);
  }
  for (let i = 0; i < 80 && calls.length < 2; i++) await sleep(100);
  assert.deepEqual(calls, ['local', 'local']);
  assert.equal(messages.size, 2);
  assert.equal(new Set(messages.values()).size, 2);
  console.log('Blood: text without id, two generated message IDs, two local model calls');
  const search = `${native}/api/openchamber/message-search?q=fixture&role=user`;
  for (let i = 0; i < 100; i++) {
    const res = await fetch(search, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const { hits } = await res.json();
    if (hits.length === 2) {
      assert.deepEqual(new Map(hits.map(hit => [hit.id, hit.sessionId])), messages);
      break;
    }
    assert.ok(i < 99, 'Missing indexed CLI messages');
    await sleep(100);
  }
  console.log('Search: both real OpenCode messages found by text with matching session and message IDs');
} finally {
  for (const close of cleanup.reverse()) await close();
  process.chdir('/tmp/opencode');
  await rm(home, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
