import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

const interfaces = networkInterfaces();
assert.deepEqual(Object.keys(interfaces).sort(), ['fixture', 'fixturepeer', 'lo']);
const lan = interfaces.fixture.find(i => i.family === 'IPv4' && i.address.startsWith('192.168.'));
assert.ok(lan);
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const root = await mkdtemp('/private/knowledge-');
const home = `${root}/home`;
const profile = `${home}/.config/openchamber`;
const chats = `${profile}/chats`;
const launch = `${root}/empty`;
const password = randomUUID();
const env = {
  HOME: home, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: launch,
  OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: 'true',
  OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${randomUUID()}`, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
  OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY, OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST,
};
const id = path => `path_${Buffer.from(path).toString('base64url')}`;
const projects = ['Alpha', 'Beta'].map(label => ({
  label, path: `${root}/${label}`, id: id(`${root}/${label}`), defaultModel: 'fixture/local', addedAt: Date.now(),
}));
const denied = `${root}/Gamma`;
const save = (path, data) => writeFile(path, JSON.stringify(data), { mode: 0o600 });
const turns = [];
const model = createServer(async (req, res) => {
  let raw = '';
  for await (const part of req) raw += part;
  const messages = JSON.parse(raw).messages;
  const title = messages[0].content.startsWith('You name conversations');
  const key = JSON.stringify(messages.filter(m => m.role === 'user').at(-1)).match(/Check[A-Z]/)?.[0] ?? 'Goal';
  if (!title) turns.push({ key, notes: raw.match(/Memo[A-Z]/g) ?? [] });
  const result = { id: `chatcmpl-${randomUUID()}`, model: 'local', object: 'chat.completion.chunk', created: 1,
    choices: [{ index: 0, delta: { role: 'assistant', content: `${title ? 'Title' : 'Answer'} ${key}` }, finish_reason: 'stop' }] };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify(result)}\n\ndata: [DONE]\n\n`);
});
let browser, server, exited, origin;
const failures = [];
async function start() {
  server = spawn(process.argv[2], [], { env, cwd: launch, stdio: ['ignore', 'ignore', 'pipe'] });
  exited = once(server, 'exit');
  const lines = createInterface({ input: server.stderr });
  const [first] = await Promise.race([once(lines, 'line'), exited]);
  const port = /^Listening on http:\/\/0\.0\.0\.0:(\d+)$/.exec(first)?.[1];
  assert.ok(port, String(first));
  origin = `http://${lan.address}:${port}`;
}
async function stop() {
  for (const context of browser?.contexts() ?? []) await context.close();
  if (server?.exitCode === null && server.signalCode === null) {
    server.kill();
    const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
}
async function client() {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1540, height: 960 } });
  page.setDefaultTimeout(15000);
  const button = name => page.getByRole('button', { name, exact: true }).first();
  const text = value => page.getByText(value, { exact: true }).filter({ visible: true }).last();
  const composer = page.locator('#root [contenteditable=true]:visible').first();
  const objective = page.getByPlaceholder('Describe the end state the agent should reach and verify…');
  const events = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.eventSourceMessageReceived', ({ data }) => {
    if (data.includes('openchamber:agent-memory-changed')) events.push(JSON.parse(data).properties);
  });
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (response.url.endsWith('/api/session-knowledge/sync')) window.syncReceipt = response.clone().json();
      return response;
    };
  });
  page.on('response', r => {
    const path = new URL(r.url()).pathname;
    if (/^\/api\/(session-knowledge\/|agent-memory|project-context|goals\/|openchamber\/sessions\/[^/]+\/metadata|sessions?\/[^/]+\/view)/.test(path)) {
      if (r.status() >= 400) failures.push([path, r.status()]);
      console.log(r.status(), path);
    }
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  const input = page.locator('input[type=password]').first();
  await input.fill(password);
  await input.press('Enter');
  await composer.waitFor();
  if (await text('Skip').isVisible()) await text('Skip').click();
  await text('Local').waitFor();
  async function send(key) {
    await page.evaluate(() => { delete window.syncReceipt; });
    await composer.fill(key);
    const [sync] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/session-knowledge/sync')), composer.press('Enter'),
    ]);
    assert.equal(sync.status(), 200);
    await text(`Answer ${key}`).waitFor();
    assert.equal((await page.evaluate(() => window.syncReceipt)).synced, true);
    return sync.request().postDataJSON();
  }
  async function select(session) {
    await page.locator(`[data-session-row="${session.sessionId}"] [data-session-row-main]:visible`).first().press('Enter');
  }
  async function panel() {
    const field = page.getByPlaceholder('Capture context, reminders, or links');
    if (!await field.isVisible() && !await text('Memory').isVisible()) await button('Project knowledge').click();
    if (!await field.isVisible()) await text('Notes').click();
    await field.waitFor();
  }
  async function note(value) {
    const field = page.getByPlaceholder('Capture context, reminders, or links');
    await field.click();
    await field.fill(value);
    const [reply] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/notes') && r.request().method() === 'POST'), button('Add note').click(),
    ]);
    assert.equal(reply.status(), 201);
    await text(value).waitFor();
  }
  async function project({ label, path }) {
    await button('New session').click();
    const picker = page.locator('[data-fit-label="project"]:visible').first();
    if (await picker.innerText() !== label) {
      await picker.click();
      await text(label).click();
    }
    await text('Local').waitFor();
    const session = await send(`Check${label[0]}`);
    assert.equal(session.directory, path);
    await panel();
    await note(`Memo${label[0]}`);
    await text('Memory').click();
    await text(`Fact ${label}`).waitFor();
    return session;
  }
  async function goal(value) {
    await button('Manage session goal').click();
    await page.waitForFunction(expected => [...document.querySelectorAll('textarea')].some(field =>
      field.offsetWidth && field.value === expected), value);
    assert.equal(await objective.inputValue(), value);
  }
  async function pauseGoal(value) {
    await button('Start a goal with the next message').click();
    await send(value);
    await button('Pause').click();
    await button('Resume').waitFor();
    await goal(value);
  }
  async function clearGoal() {
    await button('Remove goal').click();
    await button('Start a goal with the next message').waitFor();
  }
  return { page, button, text, send, select, panel, note, events, project, goal, pauseGoal, clearGoal };
}
try {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  for (const path of [profile, `${home}/.config/opencode`, launch, denied, ...projects.map(p => p.path)]) {
    await mkdir(path, { mode: 0o700, recursive: true });
  }
  await save(`${home}/.config/opencode/opencode.json`, { model: 'fixture/local', providers: { fixture: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
    settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
    models: { local: { modelID: 'local', name: 'Local' } },
  } } });
  for (const { path } of projects) {
    const grant = spawnSync('script', ['-qec', '"$SERVER" project allow "$PROJECT"', '/dev/null'],
      { input: 'yes\n', env: { ...env, SERVER: process.argv[2], PROJECT: path }, encoding: 'utf8' });
    assert.equal(grant.status, 0, grant.stdout);
  }
  for (const { path, label } of [...projects, { path: chats, label: 'Chats' }, { path: denied, label: 'Gamma' }]) {
    const dir = `${profile}/projects/${id(path)}`;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await save(`${dir}/memory.json`, { version: 1, entries: [
      { id: 'one', title: `Fact ${label}`, body: `Original ${label}`, type: 'fact', createdAt: 1, updatedAt: 2 },
    ] });
  }
  await save(`${profile}/settings.json`, { agentMemoryToolEnabled: true, projects });
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  await start();
  const first = await client();
  const cold = await first.send('CheckC');
  assert.ok(cold.directory.startsWith(`${chats}/`));
  await first.panel();
  await first.note('MemoC');
  await first.button("Add to this session's context").click();
  await first.button("Remove from this session's context").waitFor();
  await first.send('CheckD');
  assert.deepEqual(turns.find(t => t.key === 'CheckD').notes, ['MemoC']);
  const second = await client();
  await second.select(cold);
  await second.panel();
  await second.text('MemoC').waitFor();
  for (const ui of [first, second]) {
    await ui.text('Memory').click();
    await ui.text('Fact Chats').waitFor();
  }
  await first.text('Fact Chats').click();
  const body = first.page.getByLabel('Memory text');
  await body.fill('Shared fact');
  await body.blur();
  await second.text('Shared fact').waitFor();
  assert.deepEqual(second.events, [{ scope: 'project', projectId: id(chats) }]);
  await first.pauseGoal('CheckH');
  await first.clearGoal();
  const alpha = await first.project(projects[0]);
  const beta = await first.project(projects[1]);
  await second.select(beta);
  await second.text('Answer CheckB').waitFor();
  await second.panel();
  await second.text('MemoB').waitFor();
  await second.text('Memory').click();
  await second.text('Fact Beta').waitFor();
  await first.text('Fact Beta').click();
  await body.fill('Beta change');
  await body.blur();
  await second.text('Beta change').waitFor();
  assert.deepEqual(second.events, [id(chats), projects[1].id].map(projectId => ({ scope: 'project', projectId })));
  await first.pauseGoal('CheckG');
  for (const [path, from] of [
    [`/api/project-context/${id(denied)}`, origin],
    [`/api/agent-memory/all?projectId=${id(denied)}`, origin],
    [`/api/session-knowledge/summary?directory=${encodeURIComponent(denied)}`, origin],
    [`/api/goals/objective/${beta.sessionId}?directory=${encodeURIComponent(denied)}`, origin],
    [`/api/agent-memory/all?projectId=${projects[0].id}`, 'https://other.invalid'],
  ]) {
    const result = await first.page.request.get(origin + path, { headers: { Origin: from } });
    assert.equal(result.status(), 403, path);
  }
  const rejected = await second.page.request.patch(`${origin}/api/agent-memory/one?scope=project&projectId=${id(denied)}`,
    { headers: { Origin: origin }, data: { body: 'Denied write' } });
  assert.equal(rejected.status(), 403);
  assert.equal(second.events.length, 2);
  await stop();
  await start();
  const restored = await client();
  await restored.select(cold);
  await restored.panel();
  await restored.text('MemoC').waitFor();
  await restored.text('Memory').click();
  await restored.text('Shared fact').waitFor();
  await restored.select(alpha);
  await restored.text('Answer CheckA').waitFor();
  await restored.panel();
  await restored.text('MemoA').waitFor();
  assert.equal(await restored.text('MemoB').count(), 0);
  await restored.text('Memory').click();
  await restored.text('Original Alpha').waitFor();
  await restored.select(beta);
  await restored.text('Answer CheckB').waitFor();
  await restored.panel();
  await restored.text('MemoB').waitFor();
  assert.equal(await restored.text('MemoA').count(), 0);
  await restored.text('Memory').click();
  await restored.text('Beta change').waitFor();
  await restored.button('Resume').waitFor();
  await restored.goal('CheckG');
  await restored.clearGoal();
  assert.deepEqual(failures, []);
  console.log('Cold LAN Chats, Alpha, Beta: notes, pinned prompt, two memory events, goals, denied Gamma and origin, restart');
} finally {
  await stop();
  await browser?.close();
  model.closeAllConnections();
  model.close();
  await rm(root, { recursive: true, force: true });
}
