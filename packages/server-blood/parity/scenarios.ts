// Fixed sequences that random search does not reach. One state file has the old server
// twice and, when present, the new one; old against old must show no difference.
//   bun scenarios.ts <state.json>
import { createHash, generateKeyPairSync, sign as signData } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Pair, quietHeaders, type Diff, type Reply, type Seen } from './compare.ts';
import { PAIRING, PASSWORD, PASSKEY_ID, type Frame } from './fixtures.ts';
import { groups, type Call, type Catalog, type Json } from './model.ts';
import type { Server } from './stand.ts';

const [statePath = ''] = process.argv.slice(2);
if (!statePath) throw new Error('Usage: scenarios.ts <state.json>');
const state = await Bun.file(statePath).json() as { old: string; servers: Server[] };
const servers = state.servers;
if (servers.length < 2) throw new Error('A scenario stand needs an old server twice and optionally a new one');
const group = groups.signin!;

// Every sequence starts from the seeded files. Read them once from the first old server.
const baseline: Record<string, string> = {};
for (const name of group.state) {
  const file = path.join(servers[0]!.dir, 'data', name);
  if (existsSync(file)) baseline[name] = readFileSync(file, 'utf8');
}
const catalog: Catalog = { keys: [], values: {}, bodies: {}, schemas: 0, background: [], ignored: {}, baseline };
const pair = new Pair(group, catalog, servers);
await pair.reset();

const trim = (value: Json | undefined, max = 180) => {
  const text = value === undefined ? 'nothing' : typeof value === 'string' ? value : JSON.stringify(value);
  const clean = text.replaceAll(/\s+/g, ' ');
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
};
// Cookies carry a random session, and their expiry follows the clock. Everything else stays.
const calmHeader = (name: string, value: string) => {
  if (name === 'set-cookie') {
    return value
      .replace(/Expires=[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT/g, 'Expires=<date>')
      .replace(/(oc_[^=;,\s]+)=[^;\s,]*/gi, '$1=<cookie>');
  }
  return value;
};
const calmReply = (reply: Reply): Reply => ({
  ...reply,
  headers: Object.fromEntries(Object.entries(reply.headers).map(([name, value]) => [name, calmHeader(name, value)])),
});
const headerDiff = (old: Reply, now: Reply) => {
  const rows: string[] = [];
  for (const key of new Set([...Object.keys(old.headers), ...Object.keys(now.headers)]).values()) {
    if (key in quietHeaders) continue;
    if (old.headers[key] !== now.headers[key]) rows.push(`${key}: ${trim(old.headers[key] ?? 'nothing', 80)} -> ${trim(now.headers[key] ?? 'nothing', 80)}`);
  }
  return rows.length === 0 ? 'headers same' : rows.join('; ');
};

const lines: string[] = [];
let compared = 0;
let differing = 0;

const normalize = (seen: Seen): Seen => ({ ...seen, reply: calmReply(seen.reply) });
const step = async (label: string, build: (server: Server, index: number) => Call | Promise<Call>): Promise<Seen[]> => {
  const calls = await Promise.all(servers.map((server, index) => Promise.resolve(build(server, index))));
  let rawSeen: Seen[];
  try {
    rawSeen = await Promise.all(servers.map((server, index) => pair.ask(server, calls[index]!)));
  } catch (error) {
    compared += 1;
    differing += 1;
    lines.push(`${label} | ${calls[0]!.method} ${calls[0]!.target} | error: ${String(error).replaceAll(/\s+/g, ' ').slice(0, 300)}`);
    return [];
  }
  const seen = rawSeen.map(normalize);
  const first = seen[0]!;
  const last = seen.at(-1)!;
  let diffs: Diff[] = pair.judge(calls[0]!, first, last, []);
  if (seen.length > 2) {
    const noise = new Set(pair.judge(calls[0]!, first, seen[1]!, []).map((diff) => diff.name));
    diffs = diffs.filter((diff) => !noise.has(diff.name));
  }
  compared += 1;
  differing += diffs.length;
  for (const diff of diffs) {
    const address = `${calls[0]!.method} ${calls[0]!.target}`;
    lines.push(`${label} | ${address} | old=${first.reply.status} ${trim(first.reply.body)} | new=${last.reply.status} ${trim(last.reply.body)} | ${diff.name}: old=${trim(diff.old, 100)} new=${trim(diff.now, 100)} | ${headerDiff(first.reply, last.reply)}`);
  }
  return rawSeen;
};

const call = (method: string, target: string, auth: string, options: { body?: string | null; headers?: Record<string, string>; route?: string; frame?: Frame } = {}): Call => {
  const body = options.body ?? null;
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (body !== null && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !('content-type' in headers)) {
    headers['content-type'] = 'application/json';
  }
  const pathOnly = target.split('?')[0] ?? target;
  return {
    method, route: options.route ?? `${method} ${pathOnly}`, target, auth, frame: options.frame ?? 'plain',
    headers, body, fields: [], shape: '', odd: false,
  };
};
const rawObject = (seen: Seen | undefined): Record<string, any> => {
  if (!seen) return {};
  const raw = seen.raw;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, any> : {};
};
const cookiePair = (seen: Seen | undefined) => {
  if (!seen) return '';
  const setCookie = seen.rawHeaders?.['set-cookie'] ?? seen.reply.headers['set-cookie'] ?? '';
  const match = setCookie.match(/(oc_[a-z0-9_]+)=([^;,\s]+)/i);
  return match ? `${match[1]}=${match[2]}` : '';
};

// 1. Login rate limit: lockout with headers, another forwarded client apart, and success clearing the count.
const wrong = (password: string, forwarded: string, trustDevice?: boolean): Call =>
  call('POST', '/auth/session', 'none', { headers: { 'x-forwarded-for': forwarded }, body: JSON.stringify(trustDevice === undefined ? { password } : { password, trustDevice }) });
for (let i = 1; i <= 10; i += 1) await step(`1 wrong password ${i}`, () => wrong(`invented-wrong-${i}`, '203.0.113.10'));
await step('1 wrong password locked 11', () => wrong('invented-wrong-locked-11', '203.0.113.10'));
await step('1 wrong password locked 12', () => wrong('invented-wrong-locked-12', '203.0.113.10'));
await step('1 other forwarded address counted apart', () => wrong('invented-wrong-other', '203.0.113.11'));
for (let i = 1; i <= 3; i += 1) await step(`1 success clears count wrong ${i}`, () => wrong(`invented-wrong-before-${i}`, '203.0.113.12'));
await step('1 success clears count login', () => wrong(PASSWORD, '203.0.113.12'));
await step('1 success clears count after', () => wrong('invented-wrong-after', '203.0.113.12'));

// 2. Pairing redeem limit. Use the cancelled session so the valid one stays free.
for (let i = 1; i <= 10; i += 1) {
  await step(`2 redeem limit ${i}`, () => call('POST', '/api/client-auth/pairing/redeem', 'none', {
    body: JSON.stringify({ pairingId: PAIRING.cancelledId, secret: `invented-wrong-secret-${i}`, clientKind: 'mobile' }),
  }));
}
await step('2 redeem limit 11', () => call('POST', '/api/client-auth/pairing/redeem', 'none', {
  body: JSON.stringify({ pairingId: PAIRING.cancelledId, secret: 'invented-wrong-secret-11', clientKind: 'mobile' }),
}));

// 3. Passkey registration, rename and sign-in with a software authenticator (ES256, none attestation).
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const publicJwk = publicKey.export({ format: 'jwk' }) as { x?: string; y?: string };
if (!publicJwk.x || !publicJwk.y) throw new Error('No P-256 public key');
const x = Buffer.from(publicJwk.x, 'base64url');
const y = Buffer.from(publicJwk.y, 'base64url');
const COSE_KEY = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), x, Buffer.from('225820', 'hex'), y]);
const CREDENTIAL_BYTES = Buffer.from('invented-cred-01', 'utf8');
const CREDENTIAL_ID = CREDENTIAL_BYTES.toString('base64url');
const b64url = (value: Buffer | string) => Buffer.from(value).toString('base64url');
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest();
const cborText = (text: string) => Buffer.concat([Buffer.from([0x60 + Buffer.byteLength(text)]), Buffer.from(text, 'utf8')]);
const cborBytes = (bytes: Buffer) => bytes.length < 256
  ? Buffer.concat([Buffer.from([0x58, bytes.length]), bytes])
  : Buffer.concat([Buffer.from([0x59, bytes.length >> 8, bytes.length & 0xff]), bytes]);
const registrationAttestation = (origin: string, challenge: string) => {
  const rpId = new URL(origin).hostname;
  const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }), 'utf8');
  const authData = Buffer.concat([
    sha256(rpId), Buffer.from([0x45]), Buffer.from([0, 0, 0, 0]), Buffer.alloc(16),
    Buffer.from([CREDENTIAL_BYTES.length >> 8, CREDENTIAL_BYTES.length & 0xff]), CREDENTIAL_BYTES, COSE_KEY,
  ]);
  const attestation = Buffer.concat([
    Buffer.from([0xa3]), cborText('fmt'), cborText('none'), cborText('attStmt'), Buffer.from([0xa0]),
    cborText('authData'), cborBytes(authData),
  ]);
  return { clientDataJSON: b64url(clientData), attestationObject: b64url(attestation), transports: ['internal'] };
};
const assertionResponse = (origin: string, challenge: string, userHandle: string, counter: number) => {
  const rpId = new URL(origin).hostname;
  const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }), 'utf8');
  const authData = Buffer.concat([sha256(rpId), Buffer.from([0x05]), Buffer.from([(counter >>> 24) & 255, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255])]);
  const message = Buffer.concat([authData, sha256(clientData)]);
  const signature = signData('sha256', message, privateKey);
  return { clientDataJSON: b64url(clientData), authenticatorData: b64url(authData), signature: b64url(signature), userHandle };
};

await step('3 passkey status before', (server) => call('GET', '/auth/passkey/status', 'owner', { route: 'GET /auth/passkey/status', frame: 'plain' }));
const registeredOptions = await step('3 passkey register options', () => call('POST', '/auth/passkey/register/options', 'owner', {
  route: 'POST /auth/passkey/register/options', body: JSON.stringify({ label: 'Invented software key' }),
}));
const registrationState = registeredOptions.map((seen) => {
  const body = rawObject(seen);
  const options = body.optionsJSON && typeof body.optionsJSON === 'object' ? body.optionsJSON as Record<string, any> : {};
  return { requestId: String(body.requestId ?? ''), challenge: String(options.challenge ?? ''), userID: String(options.user?.id ?? '') };
});
await step('3 passkey register verify', (server, index) => {
  const entry = registrationState[index] ?? { requestId: '', challenge: '', userID: '' };
  const response = registrationAttestation(server.url, entry.challenge);
  return call('POST', '/auth/passkey/register/verify', 'owner', {
    route: 'POST /auth/passkey/register/verify',
    body: JSON.stringify({ requestId: entry.requestId, response: { id: CREDENTIAL_ID, rawId: CREDENTIAL_ID, type: 'public-key', response, clientExtensionResults: {} } }),
  });
});
await step('3 passkey list after register', () => call('GET', '/api/passkeys', 'owner'));
await step('3 passkey rename', (server) => call('PATCH', `/api/passkeys/${encodeURIComponent(CREDENTIAL_ID)}`, 'owner', {
  route: 'PATCH /api/passkeys/{id}', body: JSON.stringify({ label: 'Renamed software key' }),
}));
const authOptions = await step('3 passkey authenticate options', () => call('POST', '/auth/passkey/authenticate/options', 'none', {
  route: 'POST /auth/passkey/authenticate/options', body: '{}',
}));
const authenticationState = authOptions.map((seen, index) => {
  const body = rawObject(seen);
  const options = body.optionsJSON && typeof body.optionsJSON === 'object' ? body.optionsJSON as Record<string, any> : {};
  return { requestId: String(body.requestId ?? ''), challenge: String(options.challenge ?? ''), userHandle: registrationState[index]?.userID ?? PASSKEY_ID };
});
await step('3 passkey sign-in verify', (server, index) => {
  const entry = authenticationState[index] ?? { requestId: '', challenge: '', userHandle: '' };
  const response = assertionResponse(server.url, entry.challenge, entry.userHandle, 1);
  return call('POST', '/auth/passkey/authenticate/verify', 'none', {
    route: 'POST /auth/passkey/authenticate/verify',
    body: JSON.stringify({ requestId: entry.requestId, trustDevice: false, response: { id: CREDENTIAL_ID, rawId: CREDENTIAL_ID, type: 'public-key', response, clientExtensionResults: {} } }),
  });
});
await step('3 passkey list after sign-in', () => call('GET', '/api/passkeys', 'owner'));

// 4. Trusted session flag: seven days instead of twelve hours; use the new cookie afterwards.
const trusted = await step('4 trusted session login', () => wrong(PASSWORD, '203.0.113.14', true));
for (const [index, server] of servers.entries()) {
  const cookie = cookiePair(trusted[index]);
  if (cookie) server.cookie = cookie;
}
await step('4 trusted session status', () => call('GET', '/auth/session', 'owner'));

// 5. Cookie, url-token and global reset; the old cookie and old url-token stop working.
await step('5 cookie session status', () => call('GET', '/auth/session', 'owner'));
const issuedToken = await step('5 url-token issue', () => call('POST', '/auth/url-token', 'owner', { body: '{}' }));
const urlTokens = issuedToken.map((seen) => String(rawObject(seen).token ?? ''));
const rawPath = encodeURIComponent('/p/project/opencode.json');
await step('5 url-token works', (server, index) => call('GET', `/api/fs/raw?path=${rawPath}&oc_url_token=${encodeURIComponent(urlTokens[index] ?? '')}`, 'none', {
  route: 'GET /api/fs/raw',
}));
await step('5 reset refuses no credential', () => call('POST', '/api/auth/reset', 'none'));
await step('5 reset owner', () => call('POST', '/api/auth/reset', 'owner'));
await step('5 old cookie refused', () => call('GET', '/api/client-auth/clients', 'owner'));
await step('5 old url-token refused', (server, index) => call('GET', `/api/fs/raw?path=${rawPath}&oc_url_token=${encodeURIComponent(urlTokens[index] ?? '')}`, 'none', {
  route: 'GET /api/fs/raw',
}));
const relogin = await step('5 login again after reset', () => wrong(PASSWORD, '203.0.113.16', false));
for (const [index, server] of servers.entries()) {
  const cookie = cookiePair(relogin[index]);
  if (cookie) server.cookie = cookie;
}

// 6. Pairing sessions: valid, expired, single use, then a created device key.
const validRedeem = await step('6 valid pairing redeem', () => call('POST', '/api/client-auth/pairing/redeem', 'none', {
  body: JSON.stringify({ pairingId: PAIRING.pendingId, secret: PAIRING.pendingSecret, clientKind: 'mobile', deviceName: 'Invented valid phone', devicePlatform: 'android', appVersion: '1.0.0' }),
}));
if (validRedeem.length === 0) throw new Error('valid pairing did not answer');
await step('6 used pairing refused', () => call('POST', '/api/client-auth/pairing/redeem', 'none', {
  body: JSON.stringify({ pairingId: PAIRING.pendingId, secret: PAIRING.pendingSecret, clientKind: 'mobile' }),
}));
await step('6 expired pairing refused', () => call('POST', '/api/client-auth/pairing/redeem', 'none', {
  body: JSON.stringify({ pairingId: PAIRING.expiredId, secret: PAIRING.expiredSecret, clientKind: 'mobile' }),
}));
const createdInvite = await step('6 create pairing session', () => call('POST', '/api/client-auth/pairing/sessions', 'owner', {
  body: JSON.stringify({ label: 'Invented created pairing', clientName: 'Invented new device' }),
}));
const invites = createdInvite.map((seen) => {
  const body = rawObject(seen);
  const pairing = body.pairing && typeof body.pairing === 'object' ? body.pairing as Record<string, any> : {};
  return { id: String(pairing.id ?? ''), secret: String(pairing.secret ?? '') };
});
const redeemed = await step('6 redeem created pairing', (server, index) => {
  const invite = invites[index] ?? { id: '', secret: '' };
  return call('POST', '/api/client-auth/pairing/redeem', 'none', {
    body: JSON.stringify({ pairingId: invite.id, secret: invite.secret, clientKind: 'desktop', clientLabel: 'Invented new device', deviceName: 'Invented new desktop', devicePlatform: 'linux' }),
  });
});
const devices = redeemed.map((seen) => {
  const body = rawObject(seen);
  const client = body.client && typeof body.client === 'object' ? body.client as Record<string, any> : {};
  return { token: String(body.clientToken ?? ''), id: String(client.id ?? '') };
});
await step('6 use device key', (server, index) => call('GET', '/api/client-auth/clients', 'created device', {
  headers: { authorization: `Bearer ${devices[index]?.token ?? ''}` },
}));
await step('6 device key on system info', (server, index) => call('GET', '/api/system/info', 'created device', {
  headers: { authorization: `Bearer ${devices[index]?.token ?? ''}` },
}));
await step('6 revoke device key', (server, index) => {
  const device = devices[index] ?? { token: '', id: '' };
  return call('DELETE', `/api/client-auth/clients/${encodeURIComponent(device.id)}`, 'created device', {
    route: 'DELETE /api/client-auth/clients/{id}', headers: { authorization: `Bearer ${device.token}` },
  });
});
await step('6 revoked device key refused', (server, index) => call('GET', '/api/client-auth/clients', 'created device', {
  headers: { authorization: `Bearer ${devices[index]?.token ?? ''}` },
}));
await step('6 remove all revoked clients', () => call('DELETE', '/api/client-auth/clients', 'owner'));
await step('6 purged device key refused', (server, index) => call('GET', '/api/client-auth/clients', 'created device', {
  headers: { authorization: `Bearer ${devices[index]?.token ?? ''}` },
}));
await step('6 clients after purge', () => call('GET', '/api/client-auth/clients', 'owner'));

// 7. Shutdown last: refusals first, then the owner, and compare that the process ends.
await step('7 shutdown refuses no credential', () => call('POST', '/api/system/shutdown', 'none'));
await step('7 shutdown refuses wrong cookie', () => call('POST', '/api/system/shutdown', 'wrong cookie'));
await step('7 shutdown refuses unknown bearer', () => call('POST', '/api/system/shutdown', 'unknown bearer'));
await step('7 still alive before shutdown', (server) => call('GET', '/health', 'none', { frame: 'plain' }));
await step('7 shutdown owner', () => call('POST', '/api/system/shutdown', 'owner'));
const ended = await Promise.all(servers.map(async (server) => {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const reply = await fetch(`${server.url}/health`);
      if (reply.status > 0) { await Bun.sleep(100); continue; }
    } catch {
      return true;
    }
    await Bun.sleep(100);
  }
  return false;
}));
compared += 1;
if (ended[0] !== ended.at(-1)) {
  differing += 1;
  lines.push(`7 shutdown process ended | POST /api/system/shutdown | old=${servers[0]!.name} ended=${ended[0]} | new=${servers.at(-1)!.name} ended=${ended.at(-1)} | process end differs`);
}

for (const line of lines) console.log(line);
console.error(`${compared} steps compared on ${servers.length} servers, ${differing} difference lines`);
process.exit(compared === 0 ? 2 : differing > 0 ? 1 : 0);
