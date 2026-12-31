import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal), 'Loopback only');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const root = process.env.HOME;
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const secret = `${profile}/jwt-secret`;
const store = `${profile}/ui-passkeys.json`;
const token = randomUUID();
const password = randomUUID();
const binary = resolve(process.argv[2]);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true,
  args: ['--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const get = (page, path, body, method = body === undefined ? 'GET' : 'POST', status = 200) =>
  page.evaluate(async ({ path, body, method, status }) => {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status !== status) throw new Error(`Unexpected ${method} ${path.split('/').slice(0, 3).join('/')}: ${res.status}`);
    return res.json();
  }, { path, body, method, status });
const login = page => get(page, '/auth/session', { password });
const list = page => get(page, '/api/passkeys');
const logout = page => get(page, '/auth/logout', {});
const reset = (page, status) => get(page, '/api/auth/reset', {}, 'POST', status);
const socket = page => page.evaluate(() => new Promise((ok, fail) => {
  const ws = new WebSocket(`ws://${location.host}/api/terminal/ws`);
  window.socket = ws;
  ws.onopen = () => ok(true);
  ws.onerror = () => fail(new Error('Socket refused'));
}));
const closed = page => page.waitForFunction(() => window.socket.readyState === WebSocket.CLOSED, null, { timeout: 3000 });
const active = async page => {
  await get(page, '/auth/session');
  assert.ok(await page.evaluate(() => window.socket.readyState === WebSocket.OPEN));
};
const denied = async page => {
  await closed(page);
  await get(page, '/auth/session', undefined, 'GET', 401);
};
const ceremony = async (page, register) => {
  const path = `/auth/passkey/${register ? 'register' : 'authenticate'}`;
  const options = await get(page, `${path}/options`, register ? { label: 'Fixture' } : undefined, 'POST');
  const response = await page.evaluate(async ({ optionsJSON, register }) => {
    const publicKey = register ? PublicKeyCredential.parseCreationOptionsFromJSON(optionsJSON)
      : PublicKeyCredential.parseRequestOptionsFromJSON(optionsJSON);
    const result = register ? await navigator.credentials.create({ publicKey }) : await navigator.credentials.get({ publicKey });
    return result.toJSON();
  }, { optionsJSON: options.optionsJSON, register });
  return { requestId: options.requestId, response };
};
async function serve(test, inject = {}) {
  const child = spawn(binary, [], { env: {
    HOME: root, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_BROWSER_SESSION: 'local', ...inject,
  } });
  const exit = once(child, 'exit');
  const contexts = [];
  try {
    const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const port = /^Listening on http:\/\/127\.0\.0\.1:(\d+)$/.exec(line.value)?.[1];
    assert.ok(port, 'Missing session listener');
    const base = `http://127.0.0.1:${port}`;
    const page = async () => {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      contexts.push(context);
      const p = await context.newPage();
      await p.goto(`http://localhost:${port}/health`);
      return p;
    };
    await test(await page(), await page(), base);
  } finally {
    for (const context of contexts) await context.close();
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
  }
}
async function start(a, b) {
  await login(a);
  await socket(a);
  await login(b);
  await socket(b);
  await active(a);
  await active(b);
}
try {
  await serve(async (a, b, base) => {
    await start(a, b);
    const register = '/auth/passkey/register';
    await get(a, `${register}/options`, { label: false }, 'POST', 400);
    assert.ok(!existsSync(secret) && !existsSync(store));
    const client = await a.context().newCDPSession(a);
    await client.send('WebAuthn.enable');
    await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal',
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const pending = await get(a, `${register}/options`, { label: 'Pending' });
    const confirm = await ceremony(a, true);
    assert.equal((await get(a, `${register}/verify`, confirm)).passkeyCount, 1);
    const id = (await list(b)).passkeys[0].id;
    const key = `/api/passkeys/${encodeURIComponent(id)}`;
    assert.ok((await get(b, key, { label: 'Renamed' }, 'PATCH')).renamed);
    const cookie = (await a.context().cookies()).find(item => item.name.startsWith('oc_local_'));
    assert.ok(cookie?.httpOnly && cookie.sameSite === 'Strict');
    const old = { cookie: `${cookie.name}=${cookie.value}`, 'sec-fetch-site': 'same-origin' };
    const jwt = readFileSync(secret);
    await logout(a);
    await denied(a);
    await active(b);
    assert.equal((await fetch(`${base}/auth/session`, { headers: old })).status, 401);
    assert.ok(jwt.equals(readFileSync(secret)));
    const proof = await ceremony(a, false);
    const verify = '/auth/passkey/authenticate/verify';
    assert.ok((await get(a, verify, proof)).authenticated);
    await socket(a);
    await active(b);
    await get(a, `${register}/verify`, { ...confirm, requestId: pending.requestId }, 'POST', 400);
    assert.equal((await list(a)).passkeys.length, 1);
    assert.equal((await fetch(`${base}/auth/session`, { headers: old })).status, 401);
    await resetRejected(a, b);
    await get(b, key, undefined, 'DELETE');
    assert.equal((await list(a)).passkeys.length, 0);
    await client.send('WebAuthn.disable');
    await client.send('WebAuthn.enable');
    await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal',
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await get(a, `${register}/verify`, await ceremony(a, true));
    console.log('Chrome: two cookies and PTY sockets, virtual registration, rename, logout, passkey login, stale denial, removal');
  });
  const previous = readFileSync(secret);
  const original = readFileSync(store);
  if (process.argv[3]) {
    const adapters = resolve(process.argv[3]);
    for (const fault of ['reject', 'sync']) {
      await serve(async (a, b) => {
        await start(a, b);
        await reset(a, 503);
        if (fault === 'reject') {
          await active(a);
          await active(b);
          assert.ok(original.equals(readFileSync(store)) && previous.equals(readFileSync(secret)));
        } else {
          await denied(a);
          await denied(b);
          assert.ok(!previous.equals(readFileSync(secret)));
        }
      }, { LD_PRELOAD: `${adapters}/fault.so`, FIXTURE_FAULT: fault });
      await serve(async a => {
        await login(a);
        assert.equal((await list(a)).passkeys.length, fault === 'reject' ? 1 : 0);
      });
    }
    console.log('Chrome: before-commit EIO preserves both sessions, after-commit EIO revokes both, clean restarts');
    writeFileSync(store, original);
    writeFileSync(secret, previous);
    const clock = `${root}/offset`;
    writeFileSync(clock, Buffer.alloc(8), { mode: 0o600 });
    const fd = openSync(clock, 'r+');
    const advance = seconds => {
      const data = Buffer.alloc(8);
      data.writeBigUInt64LE(BigInt(seconds));
      assert.equal(writeSync(fd, data, 0, 8, 0), 8);
    };
    await serve(async (a, b, base) => {
      await login(a);
      await socket(a);
      advance(900);
      await login(b);
      await socket(b);
      const signIn = () => fetch(`${base}/auth/session`, { method: 'POST', headers: {
        origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
      }, body: JSON.stringify({ password }) });
      for (let i = 2; i < 128; i++) {
        const reply = await signIn();
        assert.equal(reply.status, 200);
        await reply.text();
      }
      const full = await signIn();
      assert.equal(full.status, 503);
      assert.ok(!full.headers.has('set-cookie'));
      await active(a);
      await active(b);
      advance(1800);
      await get(a, '/auth/session', undefined, 'GET', 401);
      await closed(a);
      await active(b);
      assert.equal((await signIn()).status, 200);
      assert.equal((await signIn()).status, 503);
      advance(2700);
      await denied(b);
      await login(a);
    }, { LD_PRELOAD: `${adapters}/clock.so`, FIXTURE_CLOCK: clock });
    closeSync(fd);
    console.log('Chrome: 128 admitted, 129 refused, expiry isolated, capacity reclaimed');
  }
  await serve(async (a, b) => {
    await start(a, b);
    assert.equal((await list(a)).passkeys.length, 1);
    const result = await reset(a, 200);
    assert.ok(result.signedOutEverywhere && result.clearedPasskeys === 1 && result.cleared);
    await denied(a);
    await denied(b);
    assert.ok(!previous.equals(readFileSync(secret)));
  });
  await serve(async a => {
    await login(a);
    assert.equal((await list(a)).passkeys.length, 0);
  });
  console.log('Global reset: both sockets and cookies revoked, one key removed, rotation survives restart');
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}

async function resetRejected(a, b) {
  await get(a, '/api/auth/reset', { invalid: true }, 'POST', 400);
  await active(a);
  await active(b);
}
