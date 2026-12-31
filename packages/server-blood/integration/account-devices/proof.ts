import '../../profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Browser, Page } from 'playwright-core';
import { startIssuer } from './issuer.ts';

const [on, off, generator = `${import.meta.dir}/main-profile.ts`] = process.argv.slice(2);
const { CHROME_BIN, OC_UI_DIST, OCPROCESS_TEST_BINARY, PLAYWRIGHT_MODULE } = process.env;
assert.ok(on && off && on !== off && CHROME_BIN && OC_UI_DIST && OCPROCESS_TEST_BINARY);
assert.ok(Object.values(networkInterfaces()).flat().every(address => address?.internal), 'Use a private network namespace');
const { chromium } = await import(PLAYWRIGHT_MODULE ?? 'playwright-core');
const root = await mkdtemp('/private/account-');
const issuer = startIssuer();
const running = new Set<() => Promise<void>>();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const text = (page: Page, name: string) => page.getByText(name, { exact: true });
const wait = async (label: string, test: () => boolean | Promise<boolean>) => {
  const until = Date.now() + 45000;
  while (!await test()) {
    if (Date.now() >= until) throw Error(`Timed out: ${label}`);
    await Bun.sleep(125);
  }
};

async function profile(name: string) {
  const home = `${root}/${name}`;
  const project = `${home}/project`;
  const dataDir = `${home}/.config/openchamber`;
  const syncDir = `${dataDir}/account-sync`;
  const snippets = `${home}/.config/opencode/snippet`;
  for (const dir of [project, syncDir, snippets]) await mkdir(dir, { recursive: true, mode: 0o700 });
  const kinds = 'profile themes magic-prompts snippets agents commands skills plugins skill-catalogs secrets ssh-keys sign-ins opencode-config mcp memory notes todos plans tasks extensions folders drafts';
  await writeFile(`${syncDir}/kinds.json`, JSON.stringify(Object.fromEntries(kinds.split(' ').map(k => [k, k === 'snippets' || k === 'profile']))), { mode: 0o600 });
  const snippet = `${snippets}/example.md`;
  return {
    home, project, dataDir, snippet, password: randomUUID(),
    edit: (body: string) => writeFile(snippet, body, { mode: 0o600 }),
    read: () => readFile(snippet, 'utf8'),
    pending: async () => (await readdir(syncDir)).filter(name => name.endsWith('.pending')),
  };
}
type Profile = Awaited<ReturnType<typeof profile>>;

async function launch(browser: Browser, client: Profile, binary = on) {
  const token = randomUUID();
  const child = spawn(binary, ['--port', '0'], { stdio: ['ignore', 'ignore', 'pipe'], env: {
    HOME: client.home, PATH: '/usr/bin:/bin', SHELL: '/bin/sh',
    LD_LIBRARY_PATH: resolve(binary, '../../lib'),
    OPENCHAMBER_LOCAL_DIRECTORY: client.project, OPENCHAMBER_LOCAL_PERSISTENT: '1',
    OPENCHAMBER_LOCAL_PROFILE: client.dataDir, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_UI_PASSWORD: client.password, OPENCHAMBER_LOCAL_DIST: OC_UI_DIST,
    OPENCHAMBER_LOCAL_OPENCODE_BINARY: OCPROCESS_TEST_BINARY,
  } });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stderr });
  const stop = async () => {
    if (!running.delete(stop)) return;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 12000);
    try { assert.deepEqual(await exit, [0, null]); } finally { clearTimeout(timer); }
  };
  running.add(stop);
  const [line] = await Promise.race([once(lines, 'line'), exit]);
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
  assert.ok(base, `Server did not start on loopback: ${String(line).replaceAll(token, '[redacted]').replaceAll(client.password, '[redacted]').slice(0, 180)}`);
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', viewport: { width: 1440, height: 980 } });
  context.setDefaultTimeout(45000);
  const page = await context.newPage();
  page.on('response', r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/openchamber-account/') && r.status() >= 400 && binary !== off) {
      console.log('Account response', path.split('/').at(-1), r.status());
    }
  });
  const status = page.waitForResponse(r => r.url() === `${base}/api/openchamber-account/status` && r.status() !== 401);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const password = page.locator('input[type=password]').first();
  await password.fill(client.password);
  await password.press('Enter');
  await page.locator('#root [contenteditable=true]:visible, #root textarea:visible').first().waitFor();
  const response = await status;
  const state = await response.json();
  await page.keyboard.press('Control+Comma');
  await text(page, 'General').first().waitFor();
  const account = text(page, 'Account');
  if (binary === off) {
    assert.equal(response.status(), 404);
    assert.equal(state.code, 'not_launched');
    assert.equal(await account.count(), 0);
  } else {
    assert.equal(response.status(), 200);
    assert.equal(state.available, true);
    await account.first().click();
  }
  return {
    page, state,
    async close() { await context.close(); await stop(); },
    async sync() {
      const [reply] = await Promise.all([
        page.waitForResponse(r => r.url() === `${base}/api/openchamber-account/sync/now`),
        button(page, 'Sync now').click(),
      ]);
      assert.equal(reply.status(), 200);
      return (await reply.json()).status;
    },
  };
}

async function signIn(page: Page) {
  const context = page.context();
  await button(page, 'Sign in').click();
  const code = await page.locator('code').filter({ hasText: /^[0-9A-F]{8}$/ }).innerText();
  const popup = context.pages().find(p => p !== page);
  const verify = popup ?? (await Promise.all([context.waitForEvent('page'), button(page, 'Open browser').click()]))[0];
  await verify.waitForURL(`${issuer.origin}/verify?code=${code}`);
  assert.equal(await verify.locator('output').innerText(), code);
  await button(verify, 'Authorize device').click();
  await text(verify, 'Device authorized').waitFor();
  await verify.close();
  await page.bringToFront();
  await button(page, 'Sign out').first().waitFor();
}

async function kit(page: Page, action: 'Turn on sync' | 'New recovery kit') {
  await button(page, action).click();
  const last = await page.locator('code').filter({ hasText: /^OCRK1-/ }).locator('span').last().innerText();
  await page.getByPlaceholder('XXXX', { exact: true }).fill(last.slice(-4));
  await button(page, 'I saved it').click();
  await button(page, 'Sync now').waitFor();
}

async function exercise(browser: Browser) {
  const first = await profile('first'), second = await profile('second');
  const disabled = await launch(browser, first, off);
  await disabled.close();
  assert.equal(issuer.requests, 0);
  console.log('OFF: hidden Account, not_launched, no issuer traffic');
  if (on === '--off-only') return;
  const a = await launch(browser, first);
  assert.equal(a.state.accounts.length, 0);
  await signIn(a.page);
  await kit(a.page, 'Turn on sync');
  assert.equal(issuer.generation, 1);
  await first.edit('theirs\n');
  await writeFile(`${first.dataDir}/preferences.json`, JSON.stringify({
    version: 1, fields: { fontSize: { value: 110, updatedAt: Date.now() } },
  }), { mode: 0o600 });
  await a.sync();
  const store = issuer.stores.get('snippets');
  assert.ok(store && store.rows.size === 1);
  const [row] = store.rows.values();
  assert.ok(row.body && !Buffer.from(row.body, 'base64url').includes('theirs'));
  let b = await launch(browser, second);
  assert.equal(b.state.accounts.length, 0);
  await signIn(b.page);
  const [owner, guest] = issuer.devices;
  assert.ok(guest && guest !== owner);
  await button(b.page, 'Add this device').click();
  await button(b.page, 'Show a code to type instead').click();
  const code = await b.page.locator('code').filter({ hasText: /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/ }).innerText();
  assert.equal(await button(b.page, 'Sync now').count(), 0);
  await second.edit('mine\n');
  const input = {
    dataDir: second.dataDir, keyspace: 'acct:owner', incarnation: issuer.incarnation, deviceId: guest,
    key: 'global/example.md', base: 'common\n', local: 'mine\n', q: 1, version: row.version,
    oid: row.oid, digest: row.digest, body: row.body, device: row.writer, generation: row.generation,
  };
  const legacy = JSON.parse(execFileSync(process.execPath, [generator], { input: JSON.stringify(input), encoding: 'utf8' }));
  assert.equal(legacy.key, input.key);
  const stateFile = `${legacy.root}/snippets/state.json`;
  const before = await readFile(stateFile, 'utf8');
  await a.page.bringToFront();
  await text(a.page, 'General').first().click();
  await text(a.page, 'Account').first().click();
  const approval = a.page.getByPlaceholder('XXXX-XXXX-XXXX');
  await approval.fill(code);
  await Promise.all([
    a.page.waitForResponse(r => r.url().endsWith('/approve') && r.ok()),
    button(a.page, 'Approve').click(),
  ]);
  await b.page.bringToFront();
  await text(b.page, 'General').first().click();
  await text(b.page, 'Account').first().click();
  await button(b.page, 'Sync now').waitFor();
  console.log('ON: two browser sign-ins, recovery kit, pending device and typed approval');
  const migrated = await b.sync();
  assert.ok(migrated.namespaces.snippets.conflicts.some((entry: { key: string }) => entry.key === input.key));
  await text(b.page, 'Changed on two devices, needs a choice').first().waitFor();
  assert.equal(await second.read(), 'mine\n');
  assert.equal(await first.read(), 'theirs\n');
  const preferences = JSON.parse(await readFile(`${second.dataDir}/preferences.json`, 'utf8'));
  assert.equal(preferences.fields.fontSize.value, 110);
  assert.equal(await readFile(stateFile, 'utf8'), before);
  assert.ok(!issuer.writes.some(w => w.device === guest && w.namespace === 'snippets'));
  await second.edit('theirs\n');
  await b.sync();
  await second.edit('from second\n');
  await b.sync();
  await a.sync();
  assert.equal(await first.read(), 'from second\n');
  await first.edit('from first\n');
  await a.sync();
  await b.sync();
  assert.equal(await second.read(), 'from first\n');
  console.log('Main profile: conflict retained both versions, then encrypted two-way sync');

  issuer.interruptNext(guest);
  await second.edit('interrupted\n');
  const inode = (await stat(second.snippet)).ino;
  await button(b.page, 'Sync now').click();
  await wait('durable PUT without acknowledgement', () => issuer.interrupted === guest);
  assert.equal((await second.pending()).length, 1);
  const checkpoint = issuer.writes.length;
  await b.close();
  issuer.release();
  assert.equal((await second.pending()).length, 1);
  await a.sync();
  assert.equal(await first.read(), 'interrupted\n');
  await kit(a.page, 'New recovery kit');
  assert.equal(issuer.generation, 2);
  assert.ok([...store.rows.values()].some(item => item.generation === 2));
  b = await launch(browser, second);
  await b.sync();
  assert.equal((await stat(second.snippet)).ino, inode);
  assert.equal(await second.read(), 'interrupted\n');
  assert.deepEqual(await second.pending(), []);
  assert.ok(!issuer.writes.slice(checkpoint).some(w => w.device === guest && w.generation === 1));
  await b.close();
  b = await launch(browser, second);
  await second.edit('new generation\n');
  await b.sync();
  await a.sync();
  assert.equal(await first.read(), 'new generation\n');
  assert.ok(issuer.writes.slice(checkpoint).some(w => w.device === guest && w.generation === 2 && w.accepted));
  console.log('Rotation: interrupted commit recovered without old PUT, clean journal and restart');

  issuer.revoke(guest);
  await wait('issuer denial after revocation', () => issuer.rejected.has(guest));
  await wait('removal of revoked account', async () => {
    const saved = JSON.parse(await readFile(`${second.dataDir}/openchamber-account.json`, 'utf8'));
    return saved.accounts.length === 0;
  });
  await button(b.page, 'Sign in').waitFor();
  await wait('remaining owner rotates after revocation', () => issuer.generation === 3);
  await b.close();
  await second.edit('revoked local only\n');
  b = await launch(browser, second);
  await button(b.page, 'Sign in').waitFor();
  assert.equal(b.state.accounts.length, 0);
  assert.equal(await button(b.page, 'Sync now').count(), 0);
  assert.equal(await first.read(), 'new generation\n');
  await b.close();
  await a.page.bringToFront();
  await a.sync();
  assert.equal(await first.read(), 'new generation\n');
  assert.ok(issuer.writes.some(w => w.device === owner && w.generation === 3 && w.namespace === 'snippets' && w.accepted));
  await button(a.page, 'Sign out').first().click();
  await a.page.getByText('Sign out of owner@example.invalid?', { exact: true }).waitFor();
  await button(a.page, 'Sign out').last().click();
  await button(a.page, 'Sign in').waitFor();
  assert.ok(issuer.signedOut.has(owner));
  await a.close();
  assert.deepEqual(issuer.failures, []);
  console.log('Revocation: signed out after restart, local edits isolated, owner synced generation 3 and signed out');
}

let browser: Browser | undefined;
try {
  browser = await chromium.launch({ executablePath: CHROME_BIN, headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  assert.ok(browser);
  await exercise(browser);
} finally {
  issuer.release();
  await browser?.close();
  await Promise.allSettled([...running].map(stop => stop()));
  await issuer.stop();
  await rm(root, { recursive: true, force: true });
}
