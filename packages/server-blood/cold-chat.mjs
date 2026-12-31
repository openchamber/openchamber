import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright-core');
const interfaces = networkInterfaces();
assert.deepEqual(Object.keys(interfaces).sort(), ['fixture', 'fixturepeer', 'lo']);
const lan = interfaces.fixture.find(i => i.family === 'IPv4' && i.address.startsWith('192.168.'));
assert.ok(lan, 'Assign a private IPv4 address to fixture in the test namespace');
const root = await mkdtemp('/private/cold-');
const home = `${root}/home`;
const profile = `${home}/.config/openchamber`;
const project = `${root}/empty`;
const password = randomUUID();
const file = { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from(randomUUID()) };
const held = Promise.withResolvers();
const calls = [];
const model = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { messages } = JSON.parse(raw);
  const title = messages[0].content.startsWith('You name conversations');
  const prompt = JSON.stringify(messages.findLast(m => m.role === 'user')?.content ?? '');
  const answer = title ? 'Cold conversation' : prompt.includes('queued followup') ? 'Queue delivered'
    : prompt.includes('hold this turn') ? 'Released turn' : prompt.includes('after restart') ? 'Restored answer' : 'First answer';
  if (!title) calls.push({ answer, attachment: raw.includes(file.buffer.toString()) });
  if (answer === 'Released turn') await held.promise;
  const result = { id: `chatcmpl-${randomUUID()}`, model: 'local', object: 'chat.completion.chunk', created: 1,
    choices: [{ index: 0, delta: { role: 'assistant', content: answer }, finish_reason: 'stop' }] };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify(result)}\n\ndata: [DONE]\n\n`);
});
let browser, server, exited, page;
const env = { HOME: home, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: project,
  OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: 'true',
  OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${randomUUID()}`, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
  OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY, OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST };
const replies = [];
const searches = new Set();
const composer = () => page.locator('#root [contenteditable=true]:visible, #root textarea:visible').first();
// History also shows "Local", even before the composer has a model.
const waitForModel = () => page.locator('[data-chat-input-footer]:visible').getByText('Local', { exact: true }).waitFor();
const visible = text => page.getByText(text, { exact: true }).filter({ visible: true }).first();
const button = name => page.getByRole('button', { name, exact: true }).first();
const response = (suffix, method = 'GET') => page.waitForResponse(r =>
  r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix));

async function openFile() {
  await page.keyboard.press('Control+p');
  await page.getByPlaceholder('Search files, sessions, commands...').fill('coldmarker');
  await page.locator('[aria-label="coldmarker.txt"]').first().click();
  await visible('Cold workspace file').waitFor();
}

async function open() {
  server = spawn(process.argv[2], [], { cwd: project, env, stdio: ['ignore', 'ignore', 'pipe'] });
  exited = once(server, 'exit');
  const lines = createInterface({ input: server.stderr });
  const [first] = await Promise.race([once(lines, 'line'), exited]);
  const port = /^Listening on http:\/\/0\.0\.0\.0:(\d+)$/.exec(first)?.[1];
  assert.ok(port, String(first));
  page = await browser.newPage({ locale: 'en-US' });
  page.on('crash', () => console.error('Chrome renderer exited'));
  page.on('pageerror', e => console.error(e.message.slice(0, 180)));
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = async (...args) => {
      const result = await fetch(...args);
      if (result.url.endsWith('/api/session-knowledge/sync')) {
        window.syncReceipt = result.clone().json();
      }
      return result;
    };
  });
  page.on('response', r => {
    const path = new URL(r.url()).pathname;
    if (/^\/api\/(session-knowledge\/|session-todos\/|message-queue|fs\/(find|search)$|sessions?\/[^/]+\/(prompt|view|message)$)/.test(path)) {
      if (path === '/api/fs/find' && r.status() === 200) searches.add(new URL(r.url()).searchParams.get('type'));
      replies.push([path, r.status()]);
      console.log(r.status(), path);
    }
  });
  // Observe the first sidebar read on each fresh login. A retry can hide
  // an empty-index 503 both before and after the server restart.
  const firstChildren = response('/api/openchamber/session-index/children');
  await page.goto(`http://${lan.address}:${port}`, { waitUntil: 'domcontentloaded' });
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  const login = page.locator('input[type=password]').first();
  await login.fill(password);
  await login.press('Enter');
  await composer().waitFor();
  await visible('Skip').click();
  await page.locator('.tour-body').waitFor({ state: 'detached' });
  const children = await firstChildren;
  assert.equal(children.status(), 200, 'First automatic child index read');
  assert.equal(children.request().headers()['x-opencode-directory'], undefined);
  assert.equal(new URL(children.url()).search, '');
  assert.deepEqual(await children.json(), { children: {} });
  console.log('First automatic children GET without a directory: 200');
}

async function stop() {
  await page?.context().close();
  if (server && server.exitCode === null && server.signalCode === null) {
    server.kill();
    const timer = setTimeout(() => server.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
}

try {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  for (const dir of [profile, `${home}/.config/opencode`, project]) await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(`${home}/.config/opencode/opencode.json`, JSON.stringify({
    model: 'fixture/local', providers: { fixture: { name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
      models: { local: { modelID: 'local', name: 'Local' } } } },
  }));
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  await open();
  await waitForModel();
  await composer().fill('first prompt');
  await page.locator('input[type=file]:not([capture])').first().setInputFiles(file);
  await visible(file.name).waitFor();
  const [sync, prompt] = await Promise.all([
    response('/session-knowledge/sync', 'POST'), response('/prompt', 'POST'), composer().press('Enter'),
  ]);
  const { directory, sessionId } = sync.request().postDataJSON();
  assert.ok(directory.startsWith(`${profile}/chats/`));
  assert.equal(prompt.request().postDataJSON().files[0].uri, `data:text/plain;base64,${file.buffer.toString('base64')}`);
  assert.equal((await prompt.json()).data.sessionID, sessionId);
  assert.equal(sync.status(), 200);
  assert.equal((await page.evaluate(() => window.syncReceipt)).synced, true);
  await visible('First answer').waitFor();
  assert.equal(calls[0].attachment, true);
  await writeFile(`${directory}/coldmarker.txt`, 'Cold workspace file');
  await composer().fill('@coldmarker');
  await visible('coldmarker.txt').click();
  assert.deepEqual(searches, new Set(['directory', 'file']));
  assert.match(await composer().innerText(), /coldmarker\.txt/);
  await composer().fill('hold this turn');
  await composer().press('Enter');
  await button('Stop generating').waitFor();
  await composer().fill('queued followup');
  const [added] = await Promise.all([
    response(`/message-queue/sessions/${sessionId}/items`, 'POST'), button('Queue message').click(),
  ]);
  assert.equal(added.status(), 200);
  held.resolve();
  await visible('Queue delivered').waitFor();
  await openFile();
  await stop();
  await open();
  const history = response(`/session/${sessionId}/message`);
  await page.locator(`[data-session-row="${sessionId}"] [data-session-row-main]:visible`).first().press('Enter');
  const messages = JSON.stringify((await (await history).json()).data);
  console.log('History bytes', messages.length);
  assert.ok(messages.includes(file.buffer.toString('base64')));
  assert.ok(messages.includes('first prompt'));
  // The attachment is inline in the same user message as the prompt.
  await page.getByText(/^first prompt\b/).filter({ visible: true }).first().waitFor();
  for (const text of [file.name, 'First answer', 'Queue delivered']) await visible(text).waitFor();
  await waitForModel();
  await composer().click();
  await composer().pressSequentially('after restart');
  const [continued] = await Promise.all([response('/prompt', 'POST'), button('Send message').click()]);
  assert.equal((await continued.json()).data.sessionID, sessionId);
  await visible('Restored answer').waitFor();
  await openFile();
  const outside = `${root}/unregistered`;
  await mkdir(outside);
  const origin = new URL(page.url()).origin;
  for (const [path, folder, caller] of [
    ['/api/fs/find?query=coldmarker&type=file&limit=20', outside, origin],
    [`/api/session-todos/${sessionId}?directory=${encodeURIComponent(outside)}`, outside, origin],
    [`/api/message-queue?directory=${encodeURIComponent(outside)}`, outside, origin],
    ['/api/fs/find?query=coldmarker&type=file&limit=20', directory, 'https://other.invalid'],
  ]) {
    const denied = await page.request.get(origin + path, { headers: { origin: caller, 'x-opencode-directory': folder } });
    assert.equal(denied.status(), 403, path);
  }
  assert.deepEqual(calls.map(c => c.answer), ['First answer', 'Released turn', 'Queue delivered', 'Restored answer']);
  for (const path of ['session-knowledge/summary', `session-todos/${sessionId}`, `sessions/${sessionId}/view`, 'fs/find', 'fs/search']) {
    assert.ok(replies.some(([key, status]) => key === `/api/${path}` && status === 200), path);
  }
  assert.deepEqual(replies.filter(([, status]) => status === 403 || status >= 500), []);
  console.log('Cold LAN Chats: attachment, automatic sync, file mention, queue, fresh login and history');
} catch (error) {
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(-900));
  throw error;
} finally {
  held.resolve();
  await stop();
  await browser?.close();
  model.closeAllConnections();
  model.close();
  await rm(root, { recursive: true, force: true });
}
