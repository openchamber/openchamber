import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { lifetime } from '../../scripts/perf/nsh/lifetime.mjs';
import { serverEnvironment } from '../../scripts/perf/nsh/server.mjs';
import { startStream } from '../../scripts/perf/nsh/stream.mjs';

const route = '/api/openchamber/session-index/children';
const roots = [0, 1].map(() => mkdtempSync('/tmp/opencode/oc-links-'));
function allowProject(env, project) {
  const grant = spawnSync('script', ['-qec', '"$SERVER" project allow "$PROJECT"', '/dev/null'],
    { input: 'yes\n', env: { ...env, SERVER: process.argv[2], PROJECT: project }, encoding: 'utf8' });
  assert.equal(grant.status, 0, grant.stdout);
}

async function check(index) {
  const root = roots[index];
  const other = roots[1 - index];
  const profile = mkdtempSync('/tmp/opencode/oc-profile-');
  const token = randomUUID();
  const auth = `Basic ${randomUUID()}`;
  const headers = { authorization: `Bearer ${token}` };
  const pages = [];
  const visible = { id: 'ses_visible', location: { directory: root } };
  const hidden = { id: 'ses_hidden', location: { directory: root }, metadata: { hidden: true } };
  const marks = { previous: 'back', extra: { kept: true } };
  const cursor = { ...marks, next: 'older' };
  let stream;
  let connections = 0;
  const upstream = createServer((req, res) => {
    assert.ok(req.headers.authorization === auth, 'Unexpected upstream authorization');
    assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
    if (req.url === '/api/event') {
      connections++;
      stream = res;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': connected\n\n');
      return;
    }
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/api/session?search=probe')) {
      const { searchParams } = new URL(req.url, 'http://localhost');
      assert.equal(searchParams.has('cursor'), false);
      const probe = searchParams.get('search');
      return res.end(JSON.stringify({
        data: probe === 'probe-empty' ? [] : [visible, hidden],
        cursor: probe === 'probe-null' ? { ...marks, next: null } : cursor,
        extra: 42,
      }));
    }
    if (req.url === '/api/session') return res.end('{"data":[]}');
    if (req.url === '/api/session/active') return res.end('{"data":{}}');
    assert.equal(req.headers['x-opencode-directory'], undefined);
    assert.ok(['/api/session?limit=500', '/api/session?limit=500&cursor=last'].includes(req.url), req.url);
    pages.push({ url: req.url, send: doc => res.end(JSON.stringify(doc)) });
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const child = spawn(process.argv[2], [], { env: {
    HOME: root, PATH: '/nonexistent', OPENCHAMBER_LOCAL_DIRECTORY: root,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port),
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  } });
  const exit = once(child, 'exit');
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base);
    const read = async () => {
      const response = await fetch(base + route, { headers });
      assert.equal(response.headers.get('cache-control'), response.status === 200 ? 'no-cache' : 'no-store');
      const body = await response.json();
      assert.equal(response.status, body.children ? 200 : 503);
      return body;
    };
    const until = async predicate => {
      const end = Date.now() + 5000;
      while (Date.now() < end) {
        const value = await predicate();
        if (value) return value;
        await delay(20);
      }
      assert.fail('Child index did not reach expected state');
    };
    const page = async (tail = false) => {
      const next = await until(() => pages.shift());
      assert.equal(next.url, `/api/session?limit=500${tail ? '&cursor=last' : ''}`);
      return next.send;
    };
    assert.equal((await fetch(base + route)).status, 401);
    assert.equal((await fetch(`${base}${route}?directory=${encodeURIComponent(other)}`, { headers })).status, 403);
    assert.deepEqual(await read(), { state: 'empty' });
    const probe = async (suffix, expectedCursor, data = [visible]) => {
      const response = await fetch(`${base}/api/session?search=probe${suffix}`, { headers });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { data, cursor: expectedCursor, extra: 42 });
    };
    await probe('&limit=3', marks);
    await probe('-empty&limit=1', marks, []);
    await probe('-null&limit=3', { ...marks, next: null });
    await probe('&limit=%33&limit=2', marks);
    for (const suffix of ['', '&limit=2', '&limit=0', '&limit=2.5', '&limit=9007199254740992']) {
      await probe(suffix, cursor);
    }
    const first = await page();
    assert.deepEqual(await read(), { state: 'building' });
    first({ data: [], partial: true });
    await until(async () => (await read()).state === 'stale');
    const row = (id, parentID, directory = root) => ({ id, parentID, location: { directory } });
    const data = [
      row('parent'), row('child', 'parent'), row('foreign', 'parent', other),
      row('external', undefined, other), row('wrong_parent', 'external'),
      { ...row('hidden'), metadata: { hidden: index === 0 } }, row('nested', 'hidden'),
    ];
    (await page())({ data, cursor: { next: 'last' } });
    const end = await page(true);
    assert.deepEqual(await read(), { state: 'building' });
    end({ data: [], cursor: {} });
    const links = await until(async () => (await read()).children);
    assert.deepEqual(Object.keys(links).sort(), index === 0 ? ['child'] : ['child', 'nested']);
    assert.equal(links.child.directory, root);
    assert.equal(links.child.parentID, 'parent');
    assert.equal(connections, 1);
    stream.end();
    await until(async () => (await read()).state === 'stale');
    const rebuild = await page();
    assert.equal(connections, 2);
    assert.deepEqual(await read(), { state: 'building' });
    const reopened = [row('parent'), row('replacement', 'parent'), row('nested', 'hidden')];
    if (index === 0) {
      allowProject({ ...process.env, OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile }, other);
      reopened.push(row('ses_second', undefined, other), row('ses_leaf', 'ses_second', other));
    }
    rebuild({ data: reopened });
    const restored = await until(async () => (await read()).children);
    assert.deepEqual(Object.keys(restored).sort(), index === 0 ? ['replacement', 'ses_leaf'] : ['nested', 'replacement']);
    if (index === 0) {
      stream.write(`data: ${JSON.stringify({ directory: other, payload: { type: 'session.metadata.updated',
        data: { sessionID: 'ses_second', metadata: { hidden: true } } } })}\n\n`);
      await until(async () => {
        const { children } = await read();
        return children && !children.ses_leaf;
      });
      assert.deepEqual(Object.keys((await read()).children), ['replacement']);
    }
  } finally {
    child.kill('SIGTERM');
    upstream.closeAllConnections();
    upstream.close();
    await exit;
    rmSync(profile, { recursive: true, force: true });
  }
}
async function seed(file, sessions, stop) {
  const { DatabaseSync } = await import('node:sqlite');
  for (let i = 0; i < 200; i++) {
    if (existsSync(file)) {
      const reader = new DatabaseSync(file, { readOnly: true });
      try {
        if (reader.prepare("SELECT 1 FROM sqlite_master WHERE name = 'session_v2'").get()) break;
      } finally { reader.close(); }
    }
    await delay(50);
  }
  await stop();
  assert.ok(existsSync(file), 'Managed OpenCode did not initialize its database');
  const db = new DatabaseSync(file);
  try {
    db.exec(`BEGIN;
      INSERT OR IGNORE INTO project(id, worktree, time_created, time_updated, sandboxes)
      VALUES ('global', '/', 1, 1, '[]')`);
    const insert = db.prepare(`INSERT INTO session_v2
      (id, project_id, parent_id, slug, directory, title, version, agent, time_created, time_updated)
      VALUES (?, 'global', ?, ?, ?, ?, '2.11.2', 'build', ?, ?)`);
    for (const row of sessions) {
      insert.run(row.id, row.parentID ?? null, row.id, row.location.directory, row.title, row.time.created, row.time.updated);
    }
    db.exec('COMMIT');
  } finally { db.close(); }
}

async function replay(lan) {
  const run = lifetime();
  const { owned, finish } = run;
  try {
    if (lan) {
      const interfaces = networkInterfaces();
      assert.ok(Object.keys(interfaces).every(name => ['lo', 'fixture', 'fixturepeer'].includes(name)));
      assert.ok(interfaces.fixture?.some(item => item.address === lan && item.family === 'IPv4'));
      assert.ok(process.env.OC_UI_DIST && process.env.PLAYWRIGHT_MODULE && process.env.CHROME_BIN && process.env.OCPROCESS_TEST_BINARY);
    }
    const root = lan ? mkdtempSync('/private/children-') : run.root;
    if (lan) owned.push({ close: () => rmSync(root, { recursive: true, force: true }) });
    const profile = lan ? `${root}/home/.config/openchamber` : run.profile;
    mkdirSync(profile, { recursive: true, mode: 0o700 });
    const time = { created: 1700000000000, updated: 1700000000000 };
    const projects = ['A', 'B', 'C'].map(label => {
      const path = `${root}/home/projects/${label}`;
      mkdirSync(path, { recursive: true });
      return { id: `path_${Buffer.from(path).toString('base64url')}`, label, path };
    });
    const [a, b, c] = projects;
    writeFileSync(`${profile}/settings.json`, JSON.stringify({ projects, activeProjectId: a.id, lastDirectory: a.path, showSubagentSessions: true }));
    const sessions = projects.flatMap(({ id: projectID, label, path: directory }) => {
      const id = `ses_parent${label}`;
      const row = { id, title: `Parent ${label}`, projectID, location: { directory }, time, agent: 'build' };
      return [row, { ...row, id: `ses_child${label}`, parentID: id, title: `Child ${label}` }];
    });
    sessions.push({ ...sessions[1], id: 'ses_foreignParent', parentID: 'ses_parentC' });
    sessions.push({ ...sessions[3], id: 'ses_cross', parentID: 'ses_parentA', title: 'Cross project' });
    const older = { created: time.created - 1, updated: time.updated - 1 };
    for (let i = 0; i < 500; i++) sessions.push({ ...sessions[4], id: `ses_padding${i}`, time: older });
    sessions[3].time = { created: time.created - 2, updated: time.updated - 2 };
    const env = { HOME: `${root}/home`, PATH: '/usr/bin:/bin' };
    if (lan) {
      Object.assign(env, {
        OPENCHAMBER_LOCAL_DIRECTORY: a.path, OPENCHAMBER_LOCAL_PERSISTENT: '1',
        OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST, OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: 'true',
        OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${randomUUID()}`, OPENCHAMBER_LOCAL_UI_PASSWORD: randomUUID(),
        OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY,
      });
    } else {
      const data = { sessions, projects: projects.map(p => ({ id: p.id, canonical: p.path, time })),
        timelineSessions: [], timeline: () => [], messages: () => ({ items: [] }) };
      const stream = await startStream({ root, data, mode: 'off' });
      owned.push(stream);
      Object.assign(env, serverEnvironment({ root, profile, directory: a.path, stream, dist: process.env.OC_UI_DIST, version: '2.11.2' }));
    }
    const binary = process.argv[2];
    allowProject(env, b.path);
    async function start() {
      const server = spawn(binary, [], { env, cwd: a.path });
      const ended = once(server, 'exit');
      owned.push({ async close() { server.kill(); await ended; } });
      const { value } = await createInterface({ input: server.stderr })[Symbol.asyncIterator]().next();
      const port = /^Listening on http:\/\/(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)$/.exec(value)?.[1];
      assert.ok(port, value);
      return `http://${lan || '127.0.0.1'}:${port}`;
    }
    if (lan) {
      await start();
      const file = `${env.HOME}/.local/share/opencode/opencode.db`;
      await seed(file, sessions, () => owned.pop().close());
    }
    let base = await start();
    const headers = { authorization: `Bearer ${env.OPENCHAMBER_LOCAL_TOKEN}`, origin: 'openchamber-ui://app' };
    const get = (extra = {}, query = '') => fetch(base + route + query, { headers: { ...headers, ...extra } });
    const verify = body => {
      assert.deepEqual(Object.keys(body.children).sort(), ['ses_childA', 'ses_childB', 'ses_cross']);
      assert.equal(body.children.ses_cross.directory, b.path);
      assert.equal(body.children.ses_cross.parentID, 'ses_parentA');
      assert.equal(body.children.ses_childB.directory, b.path);
      assert.equal(body.children.ses_childB.parentID, 'ses_parentB');
    };
    async function sidebar() {
      const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
      const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
      owned.push(browser);
      const page = await browser.newPage({ locale: 'en-US' });
      page.setDefaultTimeout(20000);
      const loaded = page.waitForResponse(r => r.url().startsWith(base + route) && r.status() !== 503).catch(() => null);
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      if (lan) assert.ok(await page.evaluate(() => navigator.onLine));
      const password = page.locator('input[type=password]').first();
      await password.fill(env.OPENCHAMBER_LOCAL_UI_PASSWORD);
      await password.press('Enter');
      const result = await loaded;
      assert.ok(result, (await page.locator('body').innerText()).slice(0, 400));
      assert.equal(result.status(), 200);
      verify(await result.json());
      const click = async target => {
        await target.hover();
        await page.mouse.down();
        await page.mouse.up();
      };
      for (const label of ['B', 'A']) {
        const row = page.locator('[data-session-row]').filter({ hasText: `Parent ${label}` }).first();
        await click(row);
        if (!await row.getByLabel('Collapse subsessions').count()) await click(row.getByLabel('Expand subsessions'));
        await page.locator('[data-session-row]').filter({ hasText: `Child ${label}` }).first().waitFor();
      }
      const rows = await page.locator('[data-session-row]').evaluateAll(items => items.map(item => item.dataset.sessionRow));
      if (lan) {
        assert.deepEqual(rows.filter(id => /^ses_(?:parentC|childC|padding|foreignParent)/.test(id)), []);
      }
      if (new URL(base).hostname === lan) {
        const denied = await page.request.get(base + route, { params: { directory: c.path }, headers: { origin: base } });
        assert.equal(denied.status(), 403);
        const foreign = await page.request.get(base + route, { headers: { origin: 'https://other.invalid' } });
        assert.equal(foreign.status(), 403);
      }
      assert.ok(!rows.includes('ses_childC'));
      assert.ok(rows.includes('ses_cross'), rows.join(','));
      await owned.pop().close();
      console.log(`Chrome: cold ${base} loaded both trees and B child of A across pages, child C absent`);
    }
    if (process.env.OC_UI_DIST && process.env.PLAYWRIGHT_MODULE && process.env.CHROME_BIN) {
      await sidebar();
      if (lan) {
        await owned.pop().close();
        base = await start();
        await sidebar();
        base = base.replace(lan, '127.0.0.1');
        await sidebar();
      }
    }
    let response = await get();
    for (let i = 0; response.status === 503 && i < 100; i++) {
      await delay(50);
      response = await get();
    }
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), headers.origin);
    verify(await response.json());
    verify(await (await get({ 'x-opencode-directory': b.path })).json());
    verify(await (await get({}, `?directory=${encodeURIComponent(b.path)}`)).json());
    assert.equal((await get({ 'x-opencode-directory': c.path })).status, 403);
    assert.equal((await get({}, `?directory=${encodeURIComponent(c.path)}`)).status, 403);
    assert.equal((await get({ origin: 'https://other.invalid' })).status, 403);
    const list = `${base}/api/session?directory=${encodeURIComponent(b.path)}&limit=50`;
    const preflight = await fetch(list, { method: 'OPTIONS', headers: {
      origin: headers.origin, 'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization,x-openchamber-roots-only,x-opencode-directory',
    } });
    assert.equal(preflight.status, 200);
    assert.match(preflight.headers.get('access-control-allow-headers'), /x-openchamber-roots-only/);
    const roots = await fetch(list, { headers: { ...headers, 'x-opencode-directory': b.path, 'x-openchamber-roots-only': '1' } });
    assert.equal(roots.status, 200);
    assert.deepEqual((await roots.json()).data.map(row => row.id), ['ses_parentB']);
    assert.equal(spawnSync(binary, ['project', 'revoke', b.path], { env }).status, 0);
    assert.deepEqual(Object.keys((await (await get()).json()).children), ['ses_childA']);
    assert.equal((await get({ 'x-opencode-directory': b.path })).status, 403);
    console.log('NSH: desktop A+B, settings-only C and wrong origin denied, live revocation');
  } finally { await finish(); }
}
try {
  await Promise.all([check(0), check(1)]);
  await replay(process.argv[3]);
  console.log('Children: raw session page cursors, cache headers, two roots, empty/building/stale, partial retry, terminal page, hidden parents and reconnect');
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}
