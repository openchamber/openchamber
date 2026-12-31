import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const store = `${profile}/ui-passkeys.json`;
const secret = `${profile}/jwt-secret`;
const password = ` \uFEFF${randomUUID()}e\u0301\u00a0`;
const dist = mkdtempSync('/tmp/opencode/oc-passkey-ui-');
const stamp = path => {
  if (!existsSync(path)) return null;
  const { ino, atimeNs, mtimeNs, ctimeNs, size } = statSync(path, { bigint: true });
  return { ino, atimeNs, mtimeNs, ctimeNs, size };
};
async function check(protectedUi, count = null, readStore = false) {
  const before = stamp(store);
  const signing = stamp(secret);
  const child = spawn(process.argv[2], [], { env: {
    HOME: process.env.HOME, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: process.env.HOME,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: randomUUID(),
    OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST || dist, OPENCHAMBER_LOCAL_UI_PASSWORD: protectedUi ? password : '',
  } });
  const exit = once(child, 'exit');
  try {
    const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
    assert.ok(base, 'No passkey fixture listener');
    const url = `${base}/auth/passkey/status`;
    const response = await fetch(url);
    assert.equal(response.status, protectedUi && count === null ? 503 : 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(!response.headers.has('set-cookie'));
    const data = await response.json();
    if (!protectedUi) assert.deepEqual(data, { enabled: false, hasPasskeys: false, passkeyCount: 0, rpID: null });
    else if (count === null) assert.ok(data.error === 'Passkey storage is unavailable', 'Unexpected passkey failure');
    else assert.deepEqual(data, { enabled: true, hasPasskeys: count > 0, passkeyCount: count, rpID: '127.0.0.1' });
    assert.equal((await fetch(url, { headers: { origin: 'https://other.invalid' } })).status, 403);
    assert.equal((await fetch(url, { headers: { 'x-forwarded-host': 'other.invalid' } })).status, 403);
  } finally {
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
  }
  const after = stamp(store);
  const signed = stamp(secret);
  if (readStore && after) after.atimeNs = before.atimeNs;
  if (protectedUi && signed) signed.atimeNs = signing.atimeNs;
  assert.deepEqual(after, before);
  assert.deepEqual(signed, signing);
}
try {
  await check(false);
  writeFileSync(store, randomBytes(96), { mode: 0o600 });
  utimesSync(store, 1, 1);
  await check(true);
  writeFileSync(secret, 'malformed', { mode: 0o600 });
  utimesSync(secret, 1, 1);
  await check(false);
  await check(true);
  const jwt = randomBytes(32).toString('hex');
  writeFileSync(secret, jwt);
  await check(true, null, true);
  rmSync(store);
  await check(true, 0);
  const key = rpID => ({ id: randomUUID(), publicKey: randomBytes(64).toString('base64url'), rpID,
    counter: 0, transports: [], deviceType: 'singleDevice', backedUp: false, createdAt: Date.now(), label: 'fixture' });
  writeFileSync(store, JSON.stringify({ version: 1, userID: randomBytes(32).toString('base64url'),
    passwordBinding: createHmac('sha256', jwt).update(password.normalize().trim()).digest('hex'),
    passkeys: [key('localhost'), key('127.0.0.1')] }), { mode: 0o600 });
  await check(true, 1, true);
  await check(true, 1, true);
  writeFileSync(secret, randomBytes(32).toString('hex'));
  await check(true, null, true);
  writeFileSync(secret, jwt);
  await check(true, 1, true);
  console.log('Passkey status: disabled, unavailable, web HMAC, RP filtering, restart and recovery without writes');
} finally {
  rmSync(profile, { recursive: true, force: true });
  rmSync(dist, { recursive: true, force: true });
}
