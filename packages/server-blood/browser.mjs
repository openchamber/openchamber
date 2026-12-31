import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright-core');
const root = await mkdtemp('/tmp/opencode/oc-site-');
const profile = await mkdtemp('/tmp/opencode/oc-profile-');
const token = randomUUID();
const password = randomUUID();
const privateOnly = process.argv.includes('--private-publication');
const publication = privateOnly || process.argv.includes('--publication');
const hash = (bytes, format = 'base64url') => createHash('sha256').update(bytes).digest(format);
const shares = new Map();
let relayBase;
const relay = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const [, kind, id, action] = req.url.split('/');
  const state = shares.get(id);
  if (kind === 'w' && req.method === 'GET') {
    assert.equal(req.headers.cookie, undefined);
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<iframe sandbox></iframe>');
  }
  if (req.method !== 'POST') return res.writeHead(404).end();
  if (kind === 'p' && action === 'open') {
    assert.equal(req.headers.cookie, undefined);
    if (!state || state.closed) return res.writeHead(410).end();
    if (hash(Buffer.from(JSON.parse(body).auth, 'base64url')) !== state.authHash) return res.writeHead(403).end();
    return res.end(state.blob);
  }
  const pk = Buffer.from(req.headers['x-openchamber-pk'], 'base64url');
  const meta = req.headers['x-openchamber-share'] ?? '';
  const message = [req.headers['x-openchamber-ts'], 'share', hash(pk), 'POST', req.url, hash(body), meta].join('.');
  assert.ok(verify('sha256', Buffer.from(message), {
    key: createPublicKey({ format: 'jwk', key: JSON.parse(pk) }), dsaEncoding: 'ieee-p1363',
  }, Buffer.from(req.headers['x-openchamber-sig'], 'base64url')));
  if (req.url === '/p/states') {
    const { ids } = JSON.parse(body);
    return res.end(JSON.stringify({ states: ids.map(id => ({ id, status: shares.get(id)?.closed ? 'cancelled' : shares.get(id)?.status ?? 'open' })) }));
  }
  if (action === 'close') {
    state.closed = true;
    return res.end(JSON.stringify({ id, status: 'cancelled', closed: true }));
  }
  assert.equal(kind, 'w');
  assert.equal(body[0], 1);
  assert.ok(!body.includes('Review fixture'));
  if (id) {
    state.blob = body;
    return res.end(JSON.stringify({ id }));
  }
  const info = JSON.parse(Buffer.from(meta, 'base64url'));
  if (privateOnly) assert.equal(info.access, 'pin');
  assert.equal(info.kind, 'walkthrough');
  assert.equal(info.wantsAnswer, false);
  assert.ok([1, 24, 168].includes(Math.round((info.expiresAt - Date.now()) / 3600000)));
  const name = randomBytes(16).toString('base64url');
  shares.set(name, { ...info, blob: body });
  res.end(JSON.stringify({ id: name, url: `${relayBase}/w/${name}` }));
});
if (publication) {
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  relayBase = `http://127.0.0.1:${relay.address().port}`;
  const project = { id: `path_${Buffer.from(root).toString('base64url')}`, path: root, label: 'Review', addedAt: Date.now() };
  await writeFile(`${profile}/settings.json`, JSON.stringify({ projects: [project], activeProjectId: project.id, lastDirectory: root }));
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  await writeFile(`${root}/sample.txt`, 'Initial\n');
  execFileSync('git', ['-C', root, 'add', 'sample.txt']);
  execFileSync('git', ['-C', root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Initial']);
  await writeFile(`${root}/sample.txt`, 'Review fixture\n');
  for (const dir of ['pointers', 'entries']) await mkdir(`${profile}/walkthroughs/${dir}`, { recursive: true });
  const sourceKey = 'working-tree:all';
  const cacheKey = hash('review', 'hex');
  const pointer = { repoRoot: root, sourceKey, cacheKey };
  await writeFile(`${profile}/walkthroughs/pointers/${hash(`${root}\0${sourceKey}`, 'hex')}.json`, JSON.stringify(pointer));
  await writeFile(`${profile}/walkthroughs/entries/${cacheKey}.json`, JSON.stringify({
    ...pointer, walkthroughVersion: 1, model: { providerID: 'fixture', modelID: 'local' }, language: 'en', generatedAt: new Date().toISOString(),
    walkthrough: { title: 'Review fixture', focus: 'Summary', droppedAnchors: 0, routine: [], chapters: [
      { id: 'one', title: 'Chapter', icon: 'doc', blurb: 'Overview', stops: [
        { id: 'first', title: 'First change', hunkIds: [], importance: 'context', prose: 'Read this', observations: [] },
      ] },
    ] },
  }));
}
let denySharing = false;
const start = (port = 0) => spawn(process.argv[2], ['--port', String(port)], { env: {
  OPENCHAMBER_ENTERPRISE_MODE: publication ? '1' : undefined,
  OPENCHAMBER_RELAY_URL: publication ? (denySharing ? '' : relayBase.replace('http:', 'ws:') + '/ws') : undefined,
  HOME: publication ? process.env.HOME : root, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: root,
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile,
  OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST,
  OPENCHAMBER_LOCAL_UI_PASSWORD: password,
} });
let child = start();
let exit = once(child, 'exit');
const stop = async () => {
  child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
};
let browser;
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base, value);
  const index = await fetch(base);
  assert.equal(index.status, 200);
  const html = await index.text();
  assert.equal(await (await fetch(`${base}/session/demo`)).text(), html);
  assert.equal((await fetch(`${base}/api/missing`)).status, 404);
  assert.equal((await fetch(`${base}/api/config/settings`)).status, 401);
  assert.equal((await fetch(`${base}/.env`)).status, 400);
  const etag = index.headers.get('etag');
  assert.ok(etag);
  assert.equal((await fetch(base, { headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } })).status, 304);
  const head = await fetch(base, { method: 'HEAD' });
  assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(html));
  assert.equal(await head.text(), '');
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const loaded = new Set();
  const broken = [];
  const failures = [];
  page.on('pageerror', e => failures.push(e.name));
  page.on('response', res => {
    const path = new URL(res.url()).pathname;
    if (path.startsWith('/assets/') && !res.ok()) broken.push(`${path}:${res.status()}`);
    if (res.ok()) loaded.add(path);
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const input = page.locator('input[type=password]').first();
  await input.fill(randomUUID());
  const denied = page.waitForResponse(r => r.url() === `${base}/auth/session` && r.request().method() === 'POST');
  await input.press('Enter');
  assert.equal((await denied).status(), 401);
  assert.equal((await page.context().cookies()).some(c => c.name.startsWith('oc_ui_session_')), false);
  await new Promise(resolve => setTimeout(resolve, 1050));
  await input.fill(password);
  const authenticated = page.waitForResponse(r => r.url() === `${base}/auth/session` && r.request().method() === 'POST');
  await input.press('Enter');
  assert.equal((await authenticated).status(), 200);
  const cookie = (await page.context().cookies()).find(c => c.name.startsWith('oc_ui_session_'));
  assert.ok(cookie?.httpOnly && cookie.sameSite === 'Strict');
  const headers = { cookie: `${cookie.name}=${cookie.value}` };
  const sharePath = '/api/openchamber/share-pages/walkthrough';
  const manage = async (input, status = 200) => {
    const response = await page.evaluate(async ({ path, input }) => {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      return { status: r.status, data: await r.json() };
    }, { path: sharePath, input });
    assert.equal(response.status, status, response.data.error);
    return response.data.publication;
  };
  const readShare = async (link, status = 200, visibleText) => {
    const url = new URL(link.url);
    assert.equal(url.origin, relayBase);
    const client = await browser.newContext();
    try {
      const reader = await client.newPage();
      await reader.goto(link.url);
      const opened = await reader.evaluate(async pin => {
        const key = Uint8Array.fromBase64(location.hash.slice(1), { alphabet: 'base64url' });
        const enc = new TextEncoder();
        const base = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
        const derive = info => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256',
          salt: enc.encode(pin ?? 'openchamber-public-walkthrough-v1'), info: enc.encode(`openchamber-share-v1 ${info}`) }, base, 256);
        const auth = new Uint8Array(await derive('auth')).toBase64({ alphabet: 'base64url', omitPadding: true });
        const response = await fetch(`/p/${location.pathname.split('/')[2]}/open`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auth }),
        });
        if (!response.ok) return { status: response.status };
        const blob = new Uint8Array(await response.arrayBuffer());
        const cipher = await crypto.subtle.importKey('raw', await derive('enc'), 'AES-GCM', false, ['decrypt']);
        const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(1, 13),
          additionalData: enc.encode('openchamber-share-v1 document') }, cipher, blob.slice(13));
        const doc = JSON.parse(new TextDecoder().decode(clear));
        document.querySelector('iframe').srcdoc = doc.html;
        return { status: response.status, doc };
      }, link.pin);
      assert.equal(opened.status, status);
      if (status !== 200) return;
      const { doc } = opened;
      assert.equal(doc.v, 1);
      assert.equal(doc.title, link.title);
      if (visibleText) await reader.frameLocator('iframe').getByText(visibleText, { exact: true }).waitFor({ timeout: 5000 });
      return doc.html;
    } finally { await client.close(); }
  };
  assert.equal((await fetch(`${base}/api/client-auth/pairing/sessions`, { headers: { ...headers, origin: base, 'sec-fetch-site': 'same-origin' } })).status, 200);
  for (const route of ['/api/terminal/ws', '/api/global/event/ws']) {
    assert.equal((await fetch(base + route, { headers })).status, 401);
    assert.equal((await fetch(base + route, { headers: { ...headers, origin: 'https://other.invalid' } })).status, 403);
  }
  const ready = async () => {
    await input.waitFor({ state: 'hidden' });
    await page.locator('#root [contenteditable=true]:visible, #root textarea:visible').first().waitFor({ timeout: 20000 });
    assert.equal(await page.evaluate(async () => (await fetch('/api/config/settings')).status), 200);
  };
  await ready();
  if (publication) {
    const input = { scope: 'short review', action: 'create', access: privateOnly ? 'pin' : 'public', hours: 1, title: 'Review fixture', html: '<p>Review fixture</p>' };
    assert.equal((await fetch(base + sharePath, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).status, 401);
    await manage({ ...input, hours: 2 }, 400);
    const link = await manage(input);
    if (privateOnly) assert.match(link.pin, /^\d{6}$/);
    else assert.equal(link.pin, null);
    assert.equal(await readShare(link), input.html);
    const read = { scope: input.scope, action: 'read' };
    shares.get(link.id).status = 'locked';
    assert.equal((await manage(read)).locked, true);
    shares.get(link.id).status = 'unavailable';
    await manage(read, 502);
    shares.get(link.id).status = 'open';
    assert.equal((await manage(read)).id, link.id);
    await manage(input, 409);
    await manage({ ...input, action: 'update', id: 'x'.repeat(22) }, 409);
    const updated = await manage({ ...input, action: 'update', id: link.id, html: '<p>Updated</p>' });
    assert.ok(updated.url === link.url);
    assert.equal(await readShare(link), '<p>Updated</p>');
    await manage({ scope: input.scope, action: 'revoke', id: link.id });
    await readShare(link, 410);
    console.log(`Walkthrough: ${input.access} create, second reader, duplicate and stale conflicts, update, revoke and denial`);
    await page.getByRole('button', { name: 'Choose project', exact: true }).first().click();
    await page.getByText('Review', { exact: true }).last().click();
    const loadedReview = page.waitForResponse(r => r.url().includes('/api/walkthrough?'), { timeout: 6000 });
    await page.getByRole('button', { name: 'Walkthrough', exact: true }).first().click({ timeout: 5000 });
    const review = await loadedReview;
    const result = await review.json();
    assert.equal(review.status(), 200);
    assert.equal(result.walkthrough?.title, 'Review fixture');
    await page.getByRole('button', { name: 'Export walkthrough' }).click({ timeout: 5000 });
    await page.getByText('Publish', { exact: true }).first().click({ timeout: 5000 });
    const dialog = page.getByRole('dialog');
    const act = async (label, action, status = 200) => {
      const response = page.waitForResponse(r => r.url().endsWith(sharePath) && r.request().postDataJSON().action === action);
      await dialog.getByRole('button', { name: label, exact: true }).click();
      const result = await response;
      assert.equal(result.status(), status);
      return (await result.json()).publication;
    };
    const secret = await act('Publish', 'create');
    assert.ok(/^\d{6}$/.test(secret.pin));
    await readShare({ ...secret, pin: 'invalid' }, 403);
    assert.ok((await readShare(secret, 200, 'Read this')).includes('Review fixture'));
    const store = `${profile}/share-pages/walkthroughs.json`;
    const records = async () => JSON.parse(await readFile(store, 'utf8'));
    const scope = JSON.stringify([root, 'working-tree', 'all']);
    const liveKey = hash(scope, 'hex');
    const expiredKey = hash('expired', 'hex');
    const live = (await records())[liveKey];
    const seedExpired = () => writeFile(store, JSON.stringify({
      [liveKey]: live,
      [expiredKey]: { ...live, expiresAt: Date.now() - 1, key: randomBytes(32).toString('base64url') },
    }));
    for (const target of ['expired', scope]) {
      await seedExpired();
      const current = await manage({ action: 'read', scope: target });
      assert.ok(target === scope ? current?.url === secret.url : current === null);
      const saved = await records();
      assert.deepEqual(Object.keys(saved), [liveKey]);
      assert.ok(saved[liveKey].key === live.key && saved[liveKey].pin === secret.pin);
    }
    await seedExpired();
    const [missing] = await Promise.all([
      manage({ action: 'read', scope: 'expired' }),
      manage({ action: 'update', scope, id: secret.id, title: 'Concurrent edit', html: '<p>Review fixture</p>' }),
    ]);
    assert.ok(missing === null);
    const concurrent = await records();
    assert.deepEqual(Object.keys(concurrent), [liveKey]);
    assert.equal(concurrent[liveKey].title, 'Concurrent edit');
    console.log('Walkthrough: empty and active reads removed expired records on disk, concurrent edit preserved');
    const same = await act('Update at same link', 'update');
    assert.ok(same.url === secret.url && same.pin === secret.pin);
    await manage({ scope, action: 'revoke', id: secret.id });
    await act('Update at same link', 'update', 409);
    await readShare(secret, 410);
    await dialog.getByRole('button', { name: '7 days' }).click();
    const replacement = await act('Publish', 'create');
    assert.notEqual(replacement.id, secret.id);
    assert.equal(Math.round((replacement.expiresAt - Date.now()) / 3600000), 168);
    await dialog.getByRole('button', { name: 'Cancel link' }).click();
    await act('Cancel link', 'revoke');
    await dialog.getByRole('button', { name: 'Publish', exact: true }).waitFor();
    await readShare(replacement, 410);
    denySharing = true;
    console.log('Walkthrough UI: PIN publication, separate browser, wrong PIN, update, stale dialog 409, seven-day link, cancellation and revoked reader');
  }
  console.log('Browser:', await page.title(), 'assets:', [...loaded].filter(p => p.startsWith('/assets/')).length,
    'API reads:', [...loaded].filter(p => p.startsWith('/api/')).slice(0, 10), 'failed assets:', broken.slice(0, 5), 'page errors:', failures);
  assert.ok([...loaded].some(p => p.endsWith('.js')));
  assert.equal(broken.length, 0);
  assert.ok(loaded.has('/api/config/settings') || loaded.has('/auth/session'));
  await page.goto('about:blank');
  await stop();
  child = start(new URL(base).port);
  exit = once(child, 'exit');
  const restarted = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  assert.equal(restarted.value, `Listening on ${base}`);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await ready();
  if (publication) {
    await manage({ scope: 'short review', action: 'read' }, 403);
    assert.equal(shares.size, 3);
    console.log('Enterprise: sharing denied without the local relay pin');
  }
  assert.equal(await page.evaluate(async () => (await fetch('/auth/logout', { method: 'POST' })).status), 200);
  assert.equal((await fetch(`${base}/auth/session`, { headers: { ...headers, 'sec-fetch-site': 'same-origin' } })).status, 401);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await input.waitFor({ state: 'visible' });
  console.log('Chrome: password form, restored settings after restart, logout and revoked cookie');
} finally {
  relay.close();
  await browser?.close();
  if (child.exitCode === null && child.signalCode === null) await stop();
  await rm(root, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
