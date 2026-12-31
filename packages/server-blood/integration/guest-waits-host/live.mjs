import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
const [server, core] = process.argv.slice(2);
assert.ok(server && core?.endsWith('/opencode-server/serve.mjs'));
process.umask(0o077);
const issuerDir = process.env.HOME;
const oauth = /\/guest-account\.[a-zA-Z0-9]+$/.test(issuerDir);
const tmp = await mkdtemp('/tmp/opencode/wake.');
const profile = await mkdtemp('/tmp/opencode/oc-profile-');
const root = `${tmp}/project`, home = `${profile}/home`, path = `${tmp}/panel`;
const token = randomUUID(), password = randomUUID(), serverId = randomUUID();
const steps = [], results = [];
const secret = randomUUID(), access = randomUUID();
let issuer, integration;
if (oauth) {
  issuer = httpsServer({ key: await readFile(`${issuerDir}/key`), cert: await readFile(`${issuerDir}/cert`) }, async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/token') {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      const form = new URLSearchParams(Buffer.concat(body).toString());
      assert.ok(form.get('client_secret') === secret);
      assert.equal(form.get('code'), 'private-build-code');
      res.end(JSON.stringify({ access_token: access }));
      return;
    }
    assert.ok(req.headers.authorization === `Bearer ${access}`);
    assert.equal(req.url, '/build');
    res.end('{"build":13}');
  });
  issuer.listen(0, '11.0.0.1');
  await once(issuer, 'listening');
  const port = issuer.address().port;
  integration = { name: 'Build account', description: 'Private build provider', oauth: {
    apiOrigin: `https://api.test:${port}`, authorizeUrl: `https://login.test:${port}/authorize`,
    tokenUrl: `https://login.test:${port}/token`, scopes: ['read'],
  } };
}
const model = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end();
  const { messages, tools } = JSON.parse(Buffer.concat(chunks));
  const tool = tools?.find(t => t.function?.name === 'openchamber');
  if (steps.length && !tool) console.log('Model tools:', tools?.map(t => t.function?.name));
  if (tool && messages.at(-1)?.role === 'tool') results.push(JSON.parse(messages.at(-1).content));
  const step = tool && steps.shift();
  const delta = step ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
    function: { name: 'openchamber', arguments: JSON.stringify(step) } }] } : { role: 'assistant', content: 'Received' };
  const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ id: 'chatcmpl-test', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
});
let child, exit, base, headers;
async function start() {
  child = spawn(server, [], { cwd: root, env: {
    HOME: home, PATH: '/usr/bin:/bin', XDG_STATE_HOME: `${tmp}/state`, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home,
    OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_SERVER_ID: serverId, OPENCHAMBER_LOCAL_OPENCODE_BINARY: core,
    OPENCHAMBER_LOCAL_UI_PASSWORD: password, OPENCHAMBER_LOCAL_DIST: `${tmp}/dist`,
  } });
  exit = once(child, 'exit');
  const lines = createInterface({ input: child.stderr });
  for await (const line of lines) {
    const url = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
    if (url) {
      base = url;
      headers = { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
      const login = await fetch(`${base}/auth/session`, { method: 'POST', headers, body: JSON.stringify({ password }), signal: AbortSignal.timeout(15000) });
      if (!login.ok) throw new Error(`Login ${login.status}: ${await login.text()}`);
      headers.cookie = login.headers.get('set-cookie').split(';')[0];
      console.log('Managed Core and UI session ready');
      return;
    }
    console.error(line);
  }
  throw new Error('Failed to launch the managed server');
}
async function stop() {
  child?.kill('SIGTERM');
  const timer = setTimeout(() => child?.kill('SIGKILL'), 10000);
  try { await exit; } finally { clearTimeout(timer); }
}
async function api(route, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(`${base}/api/${route}`, { method, body: JSON.stringify(body),
    headers, signal: AbortSignal.timeout(30000) });
  const text = await response.text();
  assert.ok(!text.includes(secret) && !text.includes(access));
  assert.ok(response.ok, `${route}: ${response.status} ${text.slice(0, 256)}`);
  return text && JSON.parse(text);
}
async function until(test, name) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (await test()) return;
    await delay(250);
  }
  throw new Error(`Timeout: ${name}, ${results.length} tool results, ${steps.length} calls left`);
}
try {
  for (const dir of [root, home, path, `${tmp}/state`, `${tmp}/dist`]) await mkdir(dir);
  await writeFile(`${tmp}/dist/index.html`, '<!doctype html><title>Fixture</title>');
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  const id = `path_${Buffer.from(root).toString('base64url')}`;
  await writeFile(`${profile}/settings.json`, JSON.stringify({ projects: [{ id, path: root, label: 'Wait' }],
    activeProjectId: id, lastDirectory: root, agentControlToolEnabled: true }));
  await writeFile(`${root}/opencode.json`, JSON.stringify({ model: 'fixture/local', providers: { fixture: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
    settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
    models: { local: { modelID: 'local', name: 'Local' } },
  } } }));
  const review = { id: 'review-ready', title: 'Review', description: 'Wait for a reviewer',
    params: { branch: { type: 'string', required: true, description: 'Target branch' }, includeDraft: { type: 'boolean' } },
    interval: 11000, stop: true };
  const extra = oauth ? [] : [review, { id: 'quiet', title: 'Quiet', description: 'Finish silently', interval: 10000 },
    { id: 'invalid', title: 'Invalid', description: 'Unreadable response', interval: 10000 },
    { id: 'default', title: 'Default', description: 'Default interval' }];
  await writeFile(`${path}/package.json`, JSON.stringify({ name: 'build-panel', version: '1.0.0', openchamber: {
    apiVersion: 1, contributes: {
      panel: { id: 'build-panel', name: 'build-panel', entry: 'index.html', icon: 'puzzle' },
      service: { runtime: 'host', entry: 'service.mjs' },
      integration,
      waits: [{ id: 'build', title: 'Build', description: 'Report the build result',
        params: { build: { type: 'number', required: true } }, interval: 10000 }, ...extra],
    },
  } }));
  await writeFile(`${path}/index.html`, '<!doctype html><title>Build</title>');
  await writeFile(`${path}/service.mjs`, `
    const stopped = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
      if (req.headers.get('authorization') !== 'Bearer ' + process.env.OPENCHAMBER_SERVICE_TOKEN) return new Response(null, {status:401});
      if (new URL(req.url).pathname === '/health') return Response.json({ok:true});
      const {v, requestId, wait, waits} = await req.json();
      if (v !== 1 || !requestId) return new Response(null, {status:400});
      if (new URL(req.url).pathname === '/waits/stop') {
        stopped.push(wait);
        return Response.json({ok:true});
      }
      if (new URL(req.url).pathname === '/waits/start' && wait.session.id.startsWith('ses_')) {
        if (wait.type === 'review-ready') {
          if (wait.args.branch === 'decline') return Response.json({ok:false,error:'No such branch'});
          return Response.json({ok:true,state:{branch:wait.args.branch},label:'Review ' + wait.args.branch});
        }
        if (wait.type !== 'build') return Response.json({ok:true});
        return Response.json({ok:true, label:'Build ' + wait.args.build, state:{number:wait.args.build}});
      }
      if (new URL(req.url).pathname !== '/waits/check') return new Response(null, {status:400});
      return Response.json({results:waits.map(({id,type,args,state}) => {
        if (type === 'quiet' && state === null) return {id,complete:true};
        if (type === 'invalid') return {id,fired:true,summary:'Wrong',label:'Not allowed'};
        if (type === 'review-ready' && args.includeDraft === false) {
          if (state.branch === 'main' && stopped.length === 1 && stopped[0].state.branch === 'cancel' &&
              stopped[0].args.branch === 'cancel' && stopped[0].type === type && stopped[0].id !== id) {
            return {id,fired:false,state:{pass:2},label:'Reviewer assigned'};
          }
          if (state.pass === 2) return {id,fired:true,summary:'Approved <main>'};
        }
        return {id,fired:true,summary:'Built ' + state.number};
      })});
    } });
    console.log(server.port);
  `);
  await start();
  const { guest } = await api('guests', { path });
  const grant = granted => api('guests/build-panel/capabilities', { granted }, 'PUT');
  const capabilities = guest.capabilities.requested;
  assert.ok(capabilities.includes('service') && capabilities.includes('wake'));
  await grant(capabilities);
  console.log('Installation and approval complete');
  let build = 13;
  if (oauth) {
    assert.ok(capabilities.includes('network'));
    await api('guests/build-panel/oauth/client', { clientId: 'private-build', clientSecret: secret }, 'PUT');
    const url = new URL((await api('guests/build-panel/oauth/start', undefined, 'POST')).authorizationUrl);
    const callback = new URL(url.searchParams.get('redirect_uri'));
    assert.equal(callback.origin, base);
    callback.searchParams.set('state', url.searchParams.get('state'));
    callback.searchParams.set('code', 'private-build-code');
    assert.equal((await fetch(callback)).status, 200);
    assert.equal((await api('guests/build-panel/oauth/status')).connected, true);
    const result = await api('guests/build-panel/request', { method: 'GET', path: '/build' });
    assert.equal(result.status, 200);
    build = JSON.parse(result.body).build;
    assert.equal(build, 13);
    console.log('Build number obtained from the authenticated provider');
  }
  const session = (await api('session', { location: { directory: root }, title: 'Wait',
    model: { id: 'local', providerID: 'fixture' }, metadata: { openchamber: { lead: { at: Date.now() } } } })).data.id;
  const task = build => ({ action: 'wait.start', parameters: { source: 'build-panel/build', args: { build } } });
  const list = { action: 'wait.list', parameters: {} };
  async function run(...calls) {
    const before = results.length;
    steps.push(...calls);
    await api(`session/${session}/prompt`, { text: randomUUID() });
    let active = false;
    await until(async () => {
      const busy = Boolean((await api('session/active')).data[session]);
      if (busy) active = true;
      if (!busy && active && results.length < before + calls.length) {
        const history = (await api(`session/${session}/message`)).data;
        throw new Error(`Turn ended before tool calls: ${JSON.stringify(history.map(row => [row.type, row.error?.name, row.error?.message?.slice(0, 100)]))}`);
      }
      return results.length >= before + calls.length && !busy;
    }, 'tool calls');
    return results.slice(before);
  }
  const wakes = async () => (await api(`session/${session}/message`)).data.filter(row =>
    row.type === 'synthetic' && row.metadata?.extension === 'build-panel');
  const [discovered, cancelled, started] = await run(list, task(12), task(build));
  for (const result of [discovered, cancelled, started]) assert.ok(result.ok, result.error?.message);
  assert.ok(discovered.data.sources.some(src => src.source === 'build-panel/build'));
  assert.equal(started.data.waiting.label, 'Build 13');
  const publicRows = (await api('extension-waits')).waits;
  assert.equal(publicRows.length, 2);
  assert.ok(publicRows.every(row => !('state' in row) && row.sessionID === session));
  const removed = await api(`extension-waits/sessions/${session}?waitId=${cancelled.data.waiting.waitId}`, undefined, 'DELETE');
  assert.equal(removed.stopped, 1);
  assert.deepEqual(removed.waiting, [started.data.waiting]);
  console.log('Two registered waits, one cancelled from the UI');
  await stop();
  await start();
  try {
    await until(async () => (await wakes()).length === 1, 'wake after restart');
  } catch (error) {
    const history = (await api(`session/${session}/message`)).data;
    console.error('History types:', history.map(row => row.type), 'waits:', (await api('extension-waits')).waits);
    throw error;
  }
  assert.equal((await wakes())[0].metadata.summary, 'Built 13');
  console.log('Core received the surviving service result after restart');
  await until(async () => !(await api('session/active')).data[session], 'resumed session');
  const [cleared, pending] = await run(list, task(14));
  assert.deepEqual(cleared.data.waiting, []);
  assert.ok(pending.ok);
  await grant([]);
  await grant(capabilities);
  await stop();
  await start();
  await until(async () => (await wakes()).some(row => row.metadata.outcome === 'ended'), 'host withdrawal notice');
  await until(async () => !(await api('session/active')).data[session], 'withdrawal delivered');
  const [after] = await run(list);
  assert.deepEqual(after.data.waiting, []);
  await delay(12500);
  assert.deepEqual((await wakes()).map(row => row.metadata.outcome).sort(), ['ended', 'fired']);
  console.log(`Guest wait (${oauth ? 'OAuth' : 'service'}): registered, cancelled, restarted, woke Core once, revoked and reapproved without redelivery`);
  if (!oauth) {
    const startWait = (id, args = {}) => ({ action: 'wait.start', parameters: { source: `build-panel/${id}`, args } });
    const [catalog, bad, refused, cancel] = await run(list, startWait(review.id, { branch: 1 }),
      startWait(review.id, { branch: 'decline' }), startWait(review.id, { branch: 'cancel' }));
    assert.deepEqual(catalog.data.sources.find(src => src.source === 'build-panel/review-ready'), {
      source: 'build-panel/review-ready', extension: 'build-panel', title: 'Review', description: review.description, params: review.params });
    assert.equal(bad.ok, false);
    assert.match(refused.error.message, /No such branch/);
    assert.equal(cancel.ok, true);
    const [stopped, active, quiet, invalid] = await run(
      { action: 'wait.stop', parameters: { waitId: cancel.data.waiting.waitId } },
      startWait(review.id, { branch: 'main', includeDraft: false }), startWait('quiet'), startWait('invalid'));
    assert.equal(stopped.data.stopped, 1);
    for (const result of [active, quiet, invalid]) assert.ok(result.ok, result.error?.message);
    await until(async () => (await api('extension-waits')).waits.some(row => row.label === 'Reviewer assigned'), 'pending label');
    await until(async () => (await wakes()).length >= 4 && !(await api('extension-waits')).waits.length, 'review delivery');
    const messages = (await wakes()).map(row => row.metadata);
    assert.equal(messages.length, 4);
    assert.ok(!messages.some(row => row.type === 'quiet' || row.waitId === cancel.data.waiting.waitId));
    const fired = messages.find(row => row.waitId === active.data.waiting.waitId);
    assert.equal(fired.type, review.id);
    assert.equal(fired.subject, 'Review (Reviewer assigned)');
    assert.equal(fired.summary, 'Approved main');
    const ended = messages.find(row => row.waitId === invalid.data.waiting.waitId);
    assert.equal(ended.outcome, 'ended');
    assert.match(ended.summary, /could not read/);
    console.log('Core: typed args, service refusal, stop notice, pending state and label, fired, complete and unreadable');
  }
} finally {
  await stop();
  model.closeAllConnections();
  model.close();
  issuer?.closeAllConnections();
  issuer?.close();
  await rm(tmp, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
