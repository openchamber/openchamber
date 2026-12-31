import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const home = mkdtempSync(join(tmpdir(), 'lead-core-'));
const password = randomUUID();
let script;
let reply;
const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { messages, tools = [] } = JSON.parse(raw);
  const last = messages.at(-1);
  const delta = { role: 'assistant', content: 'Done' };
  if (last.role === 'user' && tools.some(t => t.function.name === 'execute')) {
    delete delta.content;
    delta.tool_calls = [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
      function: { name: 'execute', arguments: JSON.stringify({ code: script }) } }];
  }
  if (last.role === 'tool') reply = last.content;
  const choices = [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ id: 'chatcmpl-policy', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
writeFileSync(join(home, 'opencode.json'), JSON.stringify({
  model: 'fixture/local', providers: { fixture: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
    settings: { baseURL: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: 'fixture' },
    models: { local: { modelID: 'local', name: 'Local' } },
  } },
}));
const child = spawn(process.execPath, [resolve(process.argv[2]), 'serve', '--hostname', '127.0.0.1', '--port', '0'], {
  cwd: home, env: { HOME: home, PATH: process.env.PATH, OPENCODE_PASSWORD: password,
    OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_CONFIG: join(home, 'opencode.json') },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const exited = once(child, 'exit');
const deadline = setTimeout(() => child.kill('SIGKILL'), 35000);
try {
  let base;
  for await (const line of createInterface({ input: child.stdout })) {
    base = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];
    if (base) break;
  }
  assert.ok(base);
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(`${base}/api/session${path}`, {
      method, body: JSON.stringify(body), headers: { 'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` },
    });
    if (res.status === 204) return;
    const result = await res.json();
    assert.ok(res.ok, JSON.stringify(result));
    return result.data;
  };
  const lead = { openchamber: { lead: { at: 1 } } };
  const { id } = await api('', { title: 'Board', location: { directory: home }, metadata: lead,
    agent: 'build', model: { id: 'local', providerID: 'fixture' },
    permissions: [{ action: '*', resource: '*', effect: 'allow' }] });
  async function run(code) {
    script = code;
    reply = undefined;
    const sent = await api(`/${id}/prompt`, { text: randomUUID() });
    for (let i = 0; i < 100; i++) {
      await delay(100);
      const history = await api(`/${id}/message`);
      if (history[0]?.type === 'idle' && history.some(m => m.id === sent.id) && reply) return reply;
    }
    throw new Error('No tool reply');
  }
  const result = await run(`
    const post = path => fetch("opencode:///api/session"+path, {method:"POST",headers:{"content-type":"application/json"},body:"{}"})
    const outcomes = []
    for (const call of [
      () => tools.opencode.session.create({}),
      () => tools.opencode.session.fork({sessionID}),
      () => post(""),
      () => post("/"+sessionID+"/fork"),
      () => fetch("opencode:///api/session/"+sessionID)
    ]) {
      try { outcomes.push((await call()).status) } catch (e) { outcomes.push(e.message) }
    }
    return outcomes`);
  assert.equal(result.match(/A lead starts work through openchamber/g)?.length, 4);
  assert.match(result, /200/);
  assert.equal((await api('')).length, 1);
  const metadata = await run(`
    const res = await fetch("opencode:///api/session/"+sessionID, {method:"PATCH",
      headers:{"content-type":"application/json"},body:JSON.stringify({metadata:{}})})
    return [res.status,await res.text()]`);
  assert.match(metadata, /managed by OpenChamber/);
  assert.deepEqual((await api(`/${id}`)).metadata.openchamber, lead.openchamber);
  await api(`/${id}`, { metadata: {} }, 'PATCH');
  const ordinary = await run('return await tools.opencode.session.create({})');
  assert.match(ordinary, /ses_/);
  assert.equal((await api('')).length, 2);
  console.log('Core: four lead refusals, session read, protected metadata and live demotion passed');
} finally {
  child.kill();
  await exited;
  clearTimeout(deadline);
  provider.close();
  rmSync(home, { recursive: true, force: true });
}
