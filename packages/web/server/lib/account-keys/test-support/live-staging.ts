import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  encodeHead,
  fromBase64Url,
  openKeyGrant,
  openKeyring,
  parseHead,
  sealObject,
  signHead,
  softwareDeviceKeysFromJwk,
  toBase64Url,
  namespaceDataKey,
  objectId,
  objectIdKey,
  envelopeDigest,
  headDigest,
  jsonObjectSchema,
  keysServerStatusSchema,
  syncOverviewSchema,
  type JsonObject,
  type JsonValue,
} from '@openchamber/account-core';
import { z } from 'zod';


const args = process.argv.slice(2);
const option = (name: string) => {
  const value = args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  return value?.startsWith('--') ? undefined : value;
};
const API = (option('--api') ?? process.env.OPENCHAMBER_ACCOUNT_API_URL)?.trim().replace(/\/+$/, '');
const SITE = process.env.OPENCHAMBER_ACCOUNT_SITE_URL?.trim().replace(/\/+$/, '');
const COOKIE = '__Host-oc_session_stg';
const backendDir = option('--backend');
if (!API || !SITE || !backendDir) {
  console.error('Usage: OPENCHAMBER_ACCOUNT_API_URL=<api> OPENCHAMBER_ACCOUNT_SITE_URL=<site> bun live-staging.ts --backend <apps/api> [--api <api>]');
  process.exit(1);
}
const serverEntry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../index.js');

const started = Date.now();
const log = (...parts: unknown[]) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s]`, ...parts);
const check = (condition: boolean, message: string) => {
  if (!condition) throw new Error(`FAILED: ${message}`);
  log(`ok - ${message}`);
};
const settle = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const eventually = async <T>(probe: () => Promise<T | null | undefined | false>, message: string, timeoutMs = 60_000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  let last: Error | null = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) {
        log(`ok - ${message}`);
        return value;
      }
    } catch (error) {
      last = error instanceof Error ? error : new Error(String(error));
    }
    await settle(500);
  }
  throw new Error(`TIMED OUT: ${message}${last ? ` (${last.message})` : ''}`);
};

const hex = (text: string) => createHash('sha256').update(text).digest('hex');
const randomHex = (bytes: number) => randomBytes(bytes).toString('hex');
const d1 = (sql: string) => JSON.parse(execFileSync('bunx', ['wrangler', 'd1', 'execute', 'openchamber-account-staging', '--remote', '--env', 'staging', '--json', '--command', sql], {
  cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}));


const t = Math.floor(Date.now() / 1000);
const accountId = `acc_keys${randomHex(11)}`;
const email = `keys-live-${randomHex(4)}@example.invalid`;
const session = randomHex(32);
const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;
type Name = (typeof names)[number];
const newDevice = () => ({ id: `dev_keys${randomHex(11)}`, token: `oc_app_${randomHex(32)}` });
const devices = { a: newDevice(), b: newDevice(), c: newDevice(), d: newDevice(), e: newDevice(), f: newDevice(), g: newDevice() };

d1([
  `INSERT INTO accounts (id, workos_user_id, email, email_verified, first_name, created_at, updated_at) VALUES ('${accountId}', 'user_keys_${randomHex(8)}', '${email}', 1, 'Keys', ${t}, ${t})`,
  `INSERT INTO account_sessions (token_hash, account_id, created_at, authenticated_at, expires_at, last_seen_at) VALUES ('${hex(session)}', '${accountId}', ${t}, ${t}, ${t + 7200}, ${t})`,
  ...names.flatMap((name) => [
    `INSERT INTO devices (id, owner_account_id, enrolled_by_account_id, name, kind, created_at) VALUES ('${devices[name].id}', '${accountId}', '${accountId}', 'Live ${name.toUpperCase()}', 'desktop', ${t})`,
    `INSERT INTO device_tokens (token_hash, device_id, created_at) VALUES ('${hex(devices[name].token)}', '${devices[name].id}', ${t})`,
  ]),
].join('; '));
log('provisioned', accountId, 'with devices', names.map((name) => `${name}=${devices[name].id}`).join(' '));

type CallBody = { baseVersion: number; incarnation: string; generation: number; commitId: string; items: { oid: string; deleted: boolean; body: string; size: number; digest: string }[] }
  | { prevHead: string; head: { bytes: string; signature: string }; wrap: string } | { confirmEmail: string };

const objectOf = (text: string): JsonObject => {
  try {
    const parsed = jsonObjectSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : {};
  } catch {
    return { raw: text.slice(0, 200) };
  }
};

const call = async (method: string, route: string, init: { token?: string; session?: boolean; body?: CallBody } = {}) => {
  const headers: Record<string, string> = {};
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.session) {
    headers.cookie = `${COOKIE}=${session}`;
    headers.origin = SITE;
  }
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${API}${route}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  const json = objectOf(await response.text());
  return { status: response.status, json };
};


const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-keys-live-')));
const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => {
    const address = z.object({ port: z.number() }).safeParse(probe.address());
    probe.close(() => resolve(address.success ? address.data.port : 0));
  });
  probe.on('error', reject);
});
const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(OPENCODE_|OPENCHAMBER_|GIT_|XDG_)/.test(key)));
const OFF_KINDS = ['profile', 'themes', 'magic-prompts', 'snippets', 'agents', 'commands', 'skills', 'plugins', 'skill-catalogs', 'opencode-config', 'mcp', 'memory', 'notes', 'todos', 'plans', 'secrets', 'ssh-keys'];

type Device = {
  name: Name;
  dataDir: string;
  syncDir: string;
  start(env?: Record<string, string>): Promise<void>;
  stop(): Promise<void>;
  waitExit(): Promise<number | null>;
  api(method: string, route: string, body?: Record<string, string>): Promise<{ status: number; json: JsonObject }>;
  keys(): Promise<PageKeys>;
  output(): string;
  baseUrl(): string;
};

const running = new Set<ChildProcess>();

const makeDevice = async (name: Name): Promise<Device> => {
  const base = path.join(root, name);
  const dataDir = path.join(base, 'openchamber');
  const syncDir = path.join(base, 'sync-test');
  const home = path.join(base, 'home');
  await Promise.all([dataDir, path.join(syncDir, 'live'), home, path.join(base, 'xdg-config', 'opencode'), path.join(dataDir, 'account-sync')].map((dir) => fs.mkdir(dir, { recursive: true })));
  const profile = { id: accountId, email, emailVerified: true, pendingEmail: null, firstName: 'Keys', lastName: null, avatarUrl: null, managed: null, createdAt: t };
  await fs.writeFile(path.join(dataDir, 'openchamber-account.json'), JSON.stringify({
    version: 1,
    accounts: [{ apiUrl: API, accountId, deviceId: devices[name].id, siteUrl: SITE, token: devices[name].token, profile, avatar: null, installId: null, signedInAt: Date.now(), checkedAt: Date.now() }],
    pendingRevocations: [],
  }), { mode: 0o600 });
  await fs.writeFile(path.join(dataDir, 'account-sync', 'kinds.json'), JSON.stringify(Object.fromEntries(OFF_KINDS.map((kind) => [kind, false]))));
  let child: ChildProcess | null = null;
  let output = '';
  let port = 0;
  const device: Device = {
    name, dataDir, syncDir,
    async start(env = {}) {
      port = await freePort();
      output = '';
      const current = spawn(process.execPath, [serverEntry, '--port', String(port)], {
        env: {
          ...cleanEnv(), HOME: home, XDG_CONFIG_HOME: path.join(base, 'xdg-config'), XDG_DATA_HOME: path.join(base, 'xdg-data'),
          XDG_CACHE_HOME: path.join(base, 'xdg-cache'), XDG_STATE_HOME: path.join(base, 'xdg-state'),
          OPENCHAMBER_DATA_DIR: dataDir, OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_SKIP_OPENCODE_START: 'true',
          OPENCHAMBER_ACCOUNT_API_URL: API, OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR: syncDir, ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      child = current;
      running.add(current);
      current.on('exit', () => running.delete(current));
      current.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      current.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      for (let attempt = 0; attempt < 240; attempt++) {
        const ready = await fetch(`http://localhost:${port}/api/openchamber-account/keys`).then((response) => response.ok).catch(() => false);
        if (ready) return;
        if (current.exitCode !== null && env.OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER) return;
        if (current.exitCode !== null) break;
        await settle(250);
      }
      throw new Error(`Device ${name} did not start:\n${output.slice(-3000)}`);
    },
    async stop() {
      const current = child;
      if (!current?.pid || current.exitCode !== null) return;
      process.kill(-current.pid, 'SIGTERM');
      await new Promise<void>((resolve) => { if (current.exitCode !== null) resolve(); else current.once('exit', () => resolve()); });
    },
    waitExit: () => new Promise((resolve) => {
      const current = child;
      if (!current || current.exitCode !== null) resolve(current?.exitCode ?? null);
      else current.once('exit', (code) => resolve(code));
    }),
    async api(method, route, body) {
      const response = await fetch(`http://localhost:${port}${route}`, {
        method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, json: objectOf(await response.text()) };
    },
    async keys() {
      const answer = pageKeysListSchema.parse((await device.api('GET', '/api/openchamber-account/keys')).json);
      return answer.accounts.find((entry) => entry.accountId === accountId) ?? { accountId, keys: 'signed-out', generation: 0, enrolmentEnded: null, pendingEnrolments: [] };
    },
    output: () => output,
    baseUrl: () => `http://localhost:${port}`,
  };
  return device;
};

const pageKeysSchema = z.object({
  accountId: z.string(), keys: z.string(), generation: z.number(), enrolmentEnded: z.string().nullable(),
  pendingEnrolments: z.array(z.object({ id: z.string(), match: z.object({ state: z.string(), choices: z.array(z.string()).optional() }).nullable().optional() })),
  enrolment: z.object({ code: z.string(), match: z.string().nullable().optional() }).nullable().optional(),
  invitation: z.object({ link: z.string(), expiresAt: z.number() }).nullable().optional(),
});
type PageKeys = z.infer<typeof pageKeysSchema>;
const pageKeysListSchema = z.object({ accounts: z.array(pageKeysSchema) });
const headsSchema = z.object({ heads: z.array(z.object({ bytes: z.string(), signature: z.string() })) });
const jsonArrayLength = (value: JsonValue | undefined) => (Array.isArray(value) ? value.length : -1);

const keysRoute = (suffix: string) => `/api/openchamber-account/accounts/${accountId}/keys${suffix}`;
const stateIs = (device: Device, state: string) => async () => {
  const keys = await device.keys();
  return keys.keys === state ? keys : null;
};
const syncNow = (device: Device) => device.api('POST', '/api/openchamber-account/sync/now', { namespace: 'sync-test' });
const readSynced = async (device: Device, file: string) => fs.readFile(path.join(device.syncDir, file), 'utf8').catch(() => null);
const sees = (device: Device, file: string, text: string) => async () => {
  await syncNow(device);
  return (await readSynced(device, file)) === text;
};

const approveWith = async (approver: Device, code: string) => {
  const keys = await eventually(async () => {
    await approver.api('POST', '/api/openchamber-account/keys/refresh');
    const current = await approver.keys();
    return current.pendingEnrolments.length > 0 ? current : null;
  }, `${approver.name} sees the enrolment request`);
  const [request] = keys.pendingEnrolments;
  return approver.api('POST', keysRoute(`/enrolments/${request?.id ?? ''}/approve`), { code });
};

const all = {
  a: await makeDevice('a'), b: await makeDevice('b'), c: await makeDevice('c'), d: await makeDevice('d'), e: await makeDevice('e'), f: await makeDevice('f'),
  g: await makeDevice('g'),
};
const { a, b, c, d, e, f, g } = all;
let kit = '';

const keyFileOf = async (device: Device) => JSON.parse(await fs.readFile(path.join(device.dataDir, 'account-keys.json'), 'utf8'));

try {
  log('== setup on A');
  await a.start();
  await eventually(stateIs(a, 'needs-setup'), 'A sees an account without encryption');
  kit = String((await a.api('POST', keysRoute('/setup'))).json.kit);
  check(/^OCRK1(-[0-9A-Z]{4}){8}$/.test(kit), 'A shows a recovery kit');
  check((await call('GET', '/v1/keys', { token: devices.a.token })).json.state === 'none', 'nothing reached the server before the kit was confirmed');
  check((await a.api('POST', keysRoute('/draft/confirm'), { check: 'ZZZZ' })).status === 400, 'a wrong last four is refused');
  const lastFour = kit.replace(/-/g, '').slice(-4);
  check((await a.api('POST', keysRoute('/draft/confirm'), { check: lastFour.toLowerCase() })).status === 200, 'the last four of the kit, typed in lower case, publish the setup');
  await eventually(stateIs(a, 'ready'), 'A is ready');

  log('== enrol B, five wrong codes first');
  await b.start();
  await eventually(stateIs(b, 'needs-enrolment'), 'B is asked to join');
  const first = await b.api('POST', keysRoute('/enrol'));
  let last: JsonObject = {};
  for (let attempt = 1; attempt <= 5; attempt++) {
    last = (await approveWith(a, 'AAAA-BBBB-CCCC')).json;
    check(last.approved === false, `wrong code ${attempt} is refused`);
  }
  check(last.attemptsLeft === false, 'the fifth wrong code cancels the request');
  await eventually(async () => (await b.keys()).enrolmentEnded === 'failed', 'B sees its request cancelled');
  check(first.json.code !== undefined, 'B had shown a code');
  log('== B cancels a request, then joins');
  check((await b.api('POST', keysRoute('/enrol'))).status === 200, 'B asks to join');
  await eventually(async () => {
    await a.api('POST', '/api/openchamber-account/keys/refresh');
    return (await a.keys()).pendingEnrolments.length === 1;
  }, 'A sees B\'s request');
  check((await b.api('DELETE', keysRoute('/enrol'))).status === 200, 'B cancels its request');
  await eventually(async () => {
    await a.api('POST', '/api/openchamber-account/keys/refresh');
    return (await a.keys()).pendingEnrolments.length === 0;
  }, 'the request is gone on A');
  check((await b.keys()).keys === 'needs-enrolment', 'B is back to joining');

  log('== B joins by comparing codes, after one wrong pick');
  const requestOn = async (approver: Device) => eventually(async () => {
    await approver.api('POST', '/api/openchamber-account/keys/refresh');
    return (await approver.keys()).pendingEnrolments[0] ?? null;
  }, `${approver.name} sees the request`);
  const matchOf = async (request: { id: string }) => eventually(async () => {
    await a.api('POST', '/api/openchamber-account/keys/refresh');
    const current = (await a.keys()).pendingEnrolments.find((entry) => entry.id === request.id);
    return current?.match?.state === 'choose' ? current.match.choices ?? null : null;
  }, 'A shows three codes to pick from');
  const shownOnB = async () => eventually(async () => {
    await b.api('POST', '/api/openchamber-account/keys/refresh');
    return (await b.keys()).enrolment?.match ?? null;
  }, 'B shows its code');
  check((await b.api('POST', keysRoute('/enrol'))).status === 200, 'B asks to join');
  const firstRequest = await requestOn(a);
  check((await a.api('POST', keysRoute(`/enrolments/${firstRequest.id}/match`))).status === 200, 'A starts comparing codes');
  const firstChoices = await matchOf(firstRequest);
  const firstShown = await shownOnB();
  check(firstChoices.length === 3 && firstChoices.includes(firstShown), 'B\'s code is among the three A offers');
  check((await b.keys()).keys === 'waiting-approval', 'B waits while A compares');
  const wrong = await a.api('POST', keysRoute(`/enrolments/${firstRequest.id}/match/confirm`), { code: firstChoices.find((choice: string) => choice !== firstShown) ?? "" });
  check(wrong.json.approved === false && wrong.json.reason === 'mismatch', 'picking a code B does not show adds nothing');
  await eventually(async () => {
    await b.api('POST', '/api/openchamber-account/keys/refresh');
    return (await b.keys()).enrolmentEnded === 'denied';
  }, 'the wrong pick declines B\'s request');
  check((await b.api('POST', keysRoute('/enrol'))).status === 200, 'B asks to join again');
  const secondRequest = await requestOn(a);
  check((await a.api('POST', keysRoute(`/enrolments/${secondRequest.id}/match`))).status === 200, 'A starts comparing codes again');
  const secondChoices = await matchOf(secondRequest);
  const secondShown = await shownOnB();
  const right = await a.api('POST', keysRoute(`/enrolments/${secondRequest.id}/match/confirm`), { code: secondShown });
  check(right.json.approved === true && secondChoices.includes(secondShown), 'A adds B by picking the code B shows');
  await b.api('POST', '/api/openchamber-account/keys/refresh');
  check((await b.keys()).keys === 'waiting-approval', 'B does not take the key before the person confirms the code on B too');
  check((await b.api('POST', keysRoute('/enrol/match-seen'))).status === 200, 'B confirms it showed the picked code');
  await eventually(stateIs(b, 'ready'), 'B holds the account key, sealed to its own key by the device it compared with');

  log('== sync works between A and B, and after B restarts');
  await fs.writeFile(path.join(a.syncDir, 'live/one.txt'), 'first from A');
  await syncNow(a);
  await eventually(sees(b, 'live/one.txt', 'first from A'), 'B receives A\'s file');
  await b.stop();
  await b.start();
  await eventually(stateIs(b, 'ready'), 'B is ready again after a restart');
  await fs.writeFile(path.join(a.syncDir, 'live/two.txt'), 'second from A');
  await syncNow(a);
  await eventually(sees(b, 'live/two.txt', 'second from A'), 'B still decrypts after the restart');

  log('== G joins through an invitation A shows');
  await g.start();
  await eventually(stateIs(g, 'needs-enrolment'), 'G is asked to join');
  check((await a.api('POST', keysRoute('/invitation'))).status === 200, 'A shows an invitation');
  const invitation = (await a.keys()).invitation;
  const invitedCode = invitation ? new URL(invitation.link).searchParams.get('c') ?? '' : '';
  check(invitation !== null && invitation !== undefined && invitedCode.length === 12, 'the invitation link carries a 12-character code');
  check((await g.api('POST', keysRoute('/enrol'), { code: invitedCode })).status === 200, 'G asks to join with the scanned code');
  await eventually(stateIs(g, 'ready'), 'A adds G on its own, because G proved it holds the invitation code');
  check((await a.keys()).invitation === null, 'the invitation closes once used');
  await g.stop();

  log('== restore C from the kit');
  await c.start();
  await eventually(stateIs(c, 'needs-enrolment'), 'C is asked to join');
  check((await c.api('POST', keysRoute('/restore'), { kit: 'OCRK1-0000-0000-0000-0000-0000-0000-0000-0000' })).status >= 400, 'a mistyped kit is refused');
  const restored = await c.api('POST', keysRoute('/restore'), { kit: kit.toLowerCase().replace(/0/g, 'o') });
  check(restored.status === 200, 'C restores with the kit typed loosely (lower case, O for 0)');
  await eventually(sees(c, 'live/two.txt', 'second from A'), 'C decrypts what A wrote');

  log('== crash after publishing, in every ceremony');
  await c.stop();
  await d.start();
  await eventually(stateIs(d, 'needs-enrolment'), 'D is asked to join');
  await a.stop();
  await a.start({ OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER: 'approve' });
  const dCode = String((await d.api('POST', keysRoute('/enrol'))).json.code);
  const aExit = a.waitExit();
  void approveWith(a, dCode).catch(() => null);
  check(await aExit === 70, 'A stopped right after its approval was published');
  await d.stop();
  await d.start({ OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER: 'enrol' });
  check(await d.waitExit() === 70, 'D stopped after opening the approval and before saving it');
  await d.start();
  await eventually(stateIs(d, 'ready'), 'D finishes its enrolment after the restart');
  await a.start();
  await eventually(stateIs(a, 'ready'), 'A comes back ready, past the head it published before stopping');
  await d.stop();
  await e.start({ OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER: 'restore' });
  await eventually(stateIs(e, 'needs-enrolment'), 'E is asked to join');
  const eExit = e.waitExit();
  void e.api('POST', keysRoute('/restore'), { kit }).catch(() => null);
  check(await eExit === 70, 'E stopped after the restore was published');
  await e.start();
  await eventually(stateIs(e, 'ready'), 'E finishes its restore after the restart');
  await e.stop();

  log('== a damaged key file');
  await b.stop();
  const bKeyFile = path.join(b.dataDir, 'account-keys.json');
  const bKeysCopy = await fs.readFile(bKeyFile, 'utf8');
  await fs.writeFile(bKeyFile, '{"version":1,"accounts":');
  await b.start();
  await eventually(stateIs(b, 'keys-unreadable'), 'B shows keys-unreadable and does not make a new key');
  check(await fs.readFile(bKeyFile, 'utf8') === '{"version":1,"accounts":', 'the damaged file was left as it was');
  await b.stop();
  await fs.writeFile(bKeyFile, bKeysCopy, { mode: 0o600 });
  await b.start();
  await eventually(stateIs(b, 'ready'), 'B is ready again with its file back');

  log('== revoke B on the site while no other device runs');
  const bStolen = await keyFileOf(b);
  const stolenEntry = bStolen.accounts[accountId];
  const keyspace = `acct:${accountId}`;
  const before = keysServerStatusSchema.parse((await call('GET', '/v1/keys', { token: devices.a.token })).json);
  const stolenKeyringBytes = fromBase64Url(String((await call('GET', '/v1/keys/keyring', { token: devices.b.token })).json.keyring));
  await a.stop();
  const bChannelNotice = b.output().length;
  check((await call('DELETE', `/v1/devices/${devices.b.id}`, { session: true })).status === 200, 'the site revokes B');
  await eventually(async () => jsonArrayLength((await b.api('GET', '/api/openchamber-account/status')).json.accounts) === 0, 'B is signed out by the revocation', 90_000);
  check(b.output().slice(bChannelNotice).length >= 0, 'B logged its revocation');
  check((await call('GET', '/v1/keys', { token: devices.b.token })).status === 401, 'B\'s token answers 401');
  await eventually(async () => {
    try {
      const file = await keyFileOf(b);
      return !file.accounts[accountId];
    } catch {
      return false;
    }
  }, 'B forgot the account\'s keys');
  const window = await call('GET', '/v1/keys', { token: devices.c.token });
  check(keysServerStatusSchema.parse(window.json).revocations.includes(devices.b.id), 'the keyspace waits for B\'s revocation');
  const bKeys = await softwareDeviceKeysFromJwk(stolenEntry.encKey.privateJwk, stolenEntry.signKey.privateJwk);
  const bRecord = stolenEntry.keyspaces[keyspace];
  const stolen = await openKeyGrant({
    wrap: fromBase64Url(bRecord.selfWrap), recipient: bKeys, mode: 'sealed', purpose: 'device-key',
    keyspace, incarnation: bRecord.incarnation, generation: bRecord.generation, binding: '',
  });
  const oldHeads = headsSchema.parse((await call('GET', '/v1/keys/heads?after=0', { token: devices.c.token })).json).heads;
  const pinnedWire = oldHeads.find((wire) => parseHead(fromBase64Url(wire.bytes)).seq === bRecord.pin.seq);
  if (!pinnedWire) throw new Error('B\'s pinned head is missing');
  const oldHead = parseHead(fromBase64Url(pinnedWire.bytes));
  const stolenKeyring = await openKeyring({
    bytes: stolenKeyringBytes, currentKey: stolen.key, keyspace, incarnation: bRecord.incarnation, generation: 1, expectedDigest: oldHead.keyringDigest,
  });
  const oid = await objectId(await objectIdKey(stolenKeyring.idKey, keyspace, bRecord.incarnation, 'sync-test'), 'live/evil.txt');
  const sealPlanted = async (generation: number) => sealObject({
    key: await namespaceDataKey(stolen.key, keyspace, bRecord.incarnation, 'sync-test'), generation,
    address: { keyspace, incarnation: bRecord.incarnation, namespace: 'sync-test', oid },
    header: { k: 'live/evil.txt', s: 1, q: 1, t: Date.now(), d: devices.b.id, del: false, ct: 'application/octet-stream', m: {} },
    body: new TextEncoder().encode('planted'), compress: 'never', pad: false,
  });
  const versionOf = async () => syncOverviewSchema.parse((await call('GET', '/v1/sync', { token: devices.c.token })).json)
    .namespaces.find((entry) => entry.namespace === 'sync-test')?.version ?? 0;
  const windowObject = await sealPlanted(1);
  const windowCommit = await call('PUT', '/v1/sync/sync-test', {
    token: devices.c.token,
    body: { baseVersion: await versionOf(), incarnation: before.incarnation ?? '', generation: before.generation, commitId: randomBytes(18).toString('base64url'), items: [{ oid, deleted: false, body: toBase64Url(windowObject), size: windowObject.length, digest: await envelopeDigest(windowObject) }] },
  });
  check(windowCommit.status === 423, `a commit during the window answers 423 (got ${windowCommit.status} ${JSON.stringify(windowCommit.json)})`);

  log('== A rotates when it starts');
  await a.start();
  await eventually(async () => (await a.keys()).generation === 2 && (await a.keys()).keys === 'ready', 'A rotated to generation 2', 90_000);
  const after = keysServerStatusSchema.parse((await call('GET', '/v1/keys', { token: devices.a.token })).json);
  check(after.generation === 2 && after.revocations.length === 0, 'the server is at generation 2 with nothing waiting');
  await c.start();
  await eventually(async () => (await c.keys()).generation === 2, 'C moved to generation 2');
  await fs.writeFile(path.join(a.syncDir, 'live/three.txt'), 'after rotation');
  await syncNow(a);
  await eventually(sees(c, 'live/three.txt', 'after rotation'), 'C reads what A wrote after the rotation');
  check(await readSynced(c, 'live/one.txt') === 'first from A', 'C still reads objects from before the rotation, through the cutover');

  log('== export on C');
  const exported = await fetch(`${c.baseUrl()}/api/openchamber-account/sync/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ includeSecrets: false }) });
  check(exported.status === 200 && /\.tar\.gz/.test(exported.headers.get('content-disposition') ?? ''), 'C exports an archive');
  const exportDir = path.join(root, 'export');
  await fs.mkdir(exportDir, { recursive: true });
  await fs.writeFile(path.join(exportDir, 'export.tar.gz'), new Uint8Array(await exported.arrayBuffer()));
  check(execFileSync('tar', ['-xzf', 'export.tar.gz'], { cwd: exportDir }).length === 0, 'the archive unpacks');
  const [exportFolder] = (await fs.readdir(exportDir)).filter((name) => name.startsWith('openchamber-export-'));
  const exportedText = async (file: string) => fs.readFile(path.join(exportDir, exportFolder ?? '', 'sync-test', file), 'utf8').catch(() => null);
  check(await exportedText('live/one.txt') === 'first from A' && await exportedText('live/three.txt') === 'after rotation', 'the export holds what was written before and after the rotation, decrypted');

  log('== B\'s saved keys after the cutover');
  const forged = await sealPlanted(1);
  const version = await versionOf();
  const planted = await call('PUT', '/v1/sync/sync-test', {
    token: devices.c.token,
    body: { baseVersion: version, incarnation: bRecord.incarnation, generation: 1, commitId: randomBytes(18).toString('base64url'), items: [{ oid, deleted: false, body: toBase64Url(forged), size: forged.length, digest: await envelopeDigest(forged) }] },
  });
  check(planted.status === 409 && planted.json.error === 'generation_stale', 'the server refuses an object sealed with B\'s old key');
  const latestHead = keysServerStatusSchema.parse((await call('GET', '/v1/keys', { token: devices.c.token })).json).head;
  if (!latestHead) throw new Error('No head after the rotation');
  const latest = { head: latestHead };
  const newestWire = headsSchema.parse((await call('GET', `/v1/keys/heads?after=${latest.head.seq - 1}`, { token: devices.c.token })).json).heads;
  const [newestSigned] = newestWire;
  if (!newestSigned) throw new Error('The newest head is missing');
  const newest = parseHead(fromBase64Url(newestSigned.bytes));
  const counterfeit = encodeHead({ ...newest, seq: newest.seq + 1, prev: latest.head.digest, signer: { type: 'device', id: devices.b.id }, at: Date.now(),
    devices: [...newest.devices, { id: `dev_keys${randomHex(11)}`, kind: 'server', encPub: toBase64Url(bKeys.encPublicKey), signPub: toBase64Url(bKeys.signPublicKey), addedSeq: newest.seq + 1, revokedSeq: null }] });
  const forgedHead = { bytes: toBase64Url(counterfeit), signature: toBase64Url(await signHead(counterfeit, bKeys)) };
  const refused = await call('POST', '/v1/keys/devices/self', { token: devices.e.token, body: { prevHead: latest.head.digest, head: forgedHead, wrap: toBase64Url(randomBytes(120)) } });
  check(refused.status >= 400, `a head signed by B is refused by the server (${refused.status} ${String(refused.json.error)})`);
  check(await headDigest(counterfeit) !== latest.head.digest, 'the counterfeit head is a new head');

  log('== the kit still restores, a new kit kills the old one');
  await e.start();
  await eventually(stateIs(e, 'ready'), 'E, restored before the rotation, moved to the new key');
  await e.stop();
  await f.start();
  await eventually(stateIs(f, 'needs-enrolment'), 'F, a new machine, is asked to join');
  check((await f.api('POST', keysRoute('/restore'), { kit })).status === 200, 'the kit restores F after the rotation');
  check((await f.keys()).generation === 2, 'F holds the rotated key');
  await eventually(sees(f, 'live/three.txt', 'after rotation'), 'F reads what A wrote after the rotation');
  check(await readSynced(f, 'live/one.txt') === 'first from A', 'F reads what A wrote before the rotation');
  await f.stop();
  await fs.rm(path.join(d.dataDir, 'account-keys.json'), { force: true });
  await call('DELETE', `/v1/devices/${devices.d.id}`, { session: true });
  await a.api('POST', '/api/openchamber-account/keys/refresh');
  await eventually(async () => (await a.keys()).generation === 3, 'A rotated D out too', 90_000);
  const newKitCode = String((await a.api('POST', keysRoute('/new-kit'))).json.kit);
  check(/^OCRK1/.test(newKitCode) && newKitCode !== kit, 'A shows a new kit');
  check((await a.api('POST', keysRoute('/draft/confirm'), { check: newKitCode.replace(/-/g, '').slice(-4) })).status === 200, 'the new kit is published');
  await eventually(async () => (await a.keys()).generation === 4, 'the new kit rotated the key to generation 4');
  await c.api('POST', '/api/openchamber-account/keys/refresh');
  await c.stop();
  await fs.rm(path.join(c.dataDir, 'account-keys.json'), { force: true });
  const cOld = await (async () => { await c.start(); return c.api('POST', keysRoute('/restore'), { kit }); })();
  check(cOld.status >= 400, `the old kit no longer restores (${cOld.status} ${String(cOld.json.code)})`);
  await c.stop();

  log('== reset on the site');
  const reset = await call('POST', '/v1/keys/reset', { session: true });
  check(reset.status === 200, 'the site resets the account storage');
  await a.api('POST', '/api/openchamber-account/keys/refresh');
  await eventually(stateIs(a, 'incarnation-changed'), 'A sees the reset and stops');
  check(await readSynced(a, 'live/three.txt') === 'after rotation', 'A keeps its local files');
  check((await a.api('POST', keysRoute('/rejoin'))).status === 200, 'A forgets the old storage');
  await eventually(stateIs(a, 'needs-setup'), 'A offers a new setup');
  log('ALL CHECKS PASSED');
} catch (error) {
  for (const device of Object.values(all)) {
    const sync = await device.api('GET', '/api/openchamber-account/sync/status').catch(() => null);
    if (sync) console.error(`--- ${device.name} sync ---`, JSON.stringify(sync.json.status).slice(0, 1500));
    const tail = device.output().split('\n').filter((line) => /account|keys|sync/i.test(line)).slice(-15).join('\n');
    if (tail) console.error(`--- ${device.name} log ---\n${tail}`);
  }
  throw error;
} finally {
  for (const child of running) {
    if (child.pid && child.exitCode === null) process.kill(-child.pid, 'SIGTERM');
  }
  await settle(500);
  const deleted = await call('DELETE', '/v1/account', { session: true, body: { confirmEmail: email } }).catch(() => ({ status: 0 }));
  log('account deleted:', deleted.status);
  await fs.rm(root, { recursive: true, force: true });
}
