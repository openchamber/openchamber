// The account service both servers of a stand talk to. Everything in it is invented and it never
// leaves this machine. It keeps what a real one keeps: devices, sealed keys and sealed items.
import { createHash, randomBytes } from 'node:crypto';

export const PORT = 28705;
export const ORIGIN = `http://127.0.0.1:${PORT}`;
// What the servers are told. https://account.test is reached only through the proxy of outside.ts.
export const API = process.env.ACCOUNT_API || ORIGIN;

type Json = any;
type Device = { id: string; account: string; token: string; name: string | null; kind: string; platform: string | null; appVersion: string | null; installId: string | null; createdAt: number; live: boolean };
type Flow = { code: string; userCode: string; info: Json; state: 'pending' | 'denied' | 'expired' | string };
type Row = { oid: string; version: number; deleted: boolean; size: number; generation: number; digest: string; body?: string; blobId?: string; writer: string; updatedAt: number };
type Space = { version: number; floor: number; rows: Map<string, Row> };
type Enrolment = { id: string; deviceId: string; createdAt: number; status: string; encPub: string; signPub: string; enrolNonce: string; tag: string; commit?: string; challenge: { nonce: string; deviceId: string } | null; reveal: string | null; fails: number; wrap?: string };
type Keys = { incarnation: string; generation: number; heads: { bytes: string; signature: string }[]; keyring: string; wraps: Map<string, string>; recovery: { box: string; wrap: string; hash: string }; revocations: Set<string>; enrolments: Enrolment[]; spaces: Map<string, Space>; blobs: Map<string, { namespace: string; bytes: Buffer }>; epoch: number };
export type Logged = { at: number; who: string; method: string; path: string; headers: { [name: string]: string }; body: Json; status: number };
type Fault = { match: RegExp; times: number; status: number; body?: Json; text?: string; cut?: boolean; delay?: number };

const digest = (text: string) => createHash('sha256').update(Buffer.from(text, 'base64url')).digest('base64url');
const seconds = () => Math.floor(Date.now() / 1000);
const json = (status: number, body: Json) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const people: { [id: string]: Json } = {
  acc_first: { id: 'acc_first', email: 'first@example.invalid', emailVerified: true, pendingEmail: null, firstName: 'First', lastName: 'Person', avatarUrl: null, managed: null, createdAt: 1700000000 },
  acc_second: { id: 'acc_second', email: 'second@example.invalid', emailVerified: false, pendingEmail: 'next@example.invalid', firstName: null, lastName: null, avatarUrl: null, managed: { orgId: 'org_one', orgName: 'Invented Org' }, createdAt: 1700000001 },
};

export function startService(port = PORT) {
  const accounts = structuredClone(people);
  const devices: Device[] = [];
  const flows = new Map<string, Flow>();
  const keys = new Map<string, Keys>();
  const beats = new Map<string, Json>();
  const claims = new Map<string, string>();
  const grants = new Map<string, { instance: string; device: string }>();
  const sockets = new Map<string, Set<Bun.ServerWebSocket<{ device: string }>>>();
  const log: Logged[] = [];
  const faults: Fault[] = [];
  let enabled = true;
  let interval = 5;
  let expiresIn = 600;
  let count = 0;
  let heartbeatEvery = 300;

  const keysOf = (account: string) => {
    let found = keys.get(account);
    if (!found) {
      found = { incarnation: '', generation: 0, heads: [], keyring: '', wraps: new Map(), recovery: { box: '', wrap: '', hash: '' }, revocations: new Set(), enrolments: [], spaces: new Map(), blobs: new Map(), epoch: 1 };
      keys.set(account, found);
    }
    return found;
  };
  const live = (account: string) => devices.filter((device) => device.account === account && device.live);
  const notify = (account: string, message: Json, except = '') => {
    for (const device of live(account)) if (device.id !== except) for (const socket of sockets.get(device.id) ?? []) socket.send(JSON.stringify(message));
  };
  const head = (store: Keys) => {
    const last = store.heads.at(-1);
    return last ? { seq: store.heads.length, digest: digest(last.bytes) } : null;
  };
  const append = (store: Keys, next: { bytes: string; signature: string }) => {
    const data = JSON.parse(Buffer.from(next.bytes, 'base64url').toString()) as Json;
    if (data.seq !== store.heads.length + 1 || data.prev !== (head(store)?.digest ?? null)) return false;
    store.incarnation = data.incarnation;
    store.generation = data.generation;
    store.heads.push(next);
    return true;
  };
  const space = (store: Keys, name: string) => {
    let found = store.spaces.get(name);
    if (!found) { found = { version: 0, floor: 0, rows: new Map() }; store.spaces.set(name, found); }
    return found;
  };
  const wire = (row: Row) => ({ oid: row.oid, version: row.version, deleted: row.deleted, size: row.size, generation: row.generation, ...(row.body === undefined ? { blobId: row.blobId } : { body: row.body }), writer: row.writer, updatedAt: row.updatedAt });
  const save = (store: Keys, name: string, items: Json[], writer: string) => {
    const at = space(store, name);
    at.version += 1;
    for (const item of items) at.rows.set(item.oid, { oid: item.oid, version: at.version, deleted: item.deleted, size: item.size, digest: item.digest, generation: store.generation, body: item.body, blobId: item.blobId, writer, updatedAt: seconds() });
    return at.version;
  };
  const addDevice = (account: string, info: Json): Device => {
    count += 1;
    const device: Device = { id: `device-invented-${String(count).padStart(4, '0')}`, account, token: `oc_app_invented${String(count).padStart(4, '0')}${'t'.repeat(24)}`,
      name: info.deviceName ?? null, kind: info.kind ?? 'server', platform: info.platform ?? null, appVersion: info.appVersion ?? null, installId: info.installId ?? null, createdAt: seconds(), live: true };
    devices.push(device);
    return device;
  };
  const instanceOf = (device: string) => `inst_${device.slice(-4)}`;

  const route = async (request: Request, url: URL, body: Json, raw: Buffer, device: Device | undefined): Promise<Response> => {
    const { pathname, searchParams } = url;
    const method = request.method;
    const at = `${method} ${pathname}`;
    if (!enabled) return json(404, { error: 'auth_not_enabled' });
    if (at === 'POST /v1/auth/device/start') {
      count += 1;
      const userCode = `INV-${String(count).padStart(4, '0')}`;
      const code = `oc_device_invented${String(count).padStart(4, '0')}`;
      flows.set(code, { code, userCode, info: body, state: 'pending' });
      return json(200, { deviceCode: code, userCode, verificationUri: `${API}/device`, verificationUriComplete: `${API}/device?code=${userCode}`, expiresIn, interval });
    }
    if (at === 'POST /v1/auth/device/token') {
      const flow = flows.get(body?.deviceCode);
      if (!flow) return json(400, { status: 'invalid' });
      if (flow.state === 'pending') return json(202, { status: 'pending' });
      if (flow.state === 'denied' || flow.state === 'expired') return json(400, { status: flow.state });
      flows.delete(flow.code);
      const made = addDevice(flow.state, flow.info);
      return json(200, { status: 'approved', token: made.token, device: { id: made.id }, account: accounts[flow.state] });
    }
    if (!device) return json(401, { error: 'token_revoked' });
    const account = device.account;
    const store = keysOf(account);
    const member = store.wraps.has(device.id) && !store.revocations.has(device.id);
    if (at === 'GET /v1/account') return json(200, { account: accounts[account] });
    if (at === 'DELETE /v1/devices/self') { remove(device); return json(200, { ok: true }); }
    if (at === 'GET /v1/devices') return json(200, { devices: live(account).map((item) => ({ id: item.id, name: item.name, kind: item.kind, platform: item.platform, model: null, appVersion: item.appVersion, createdAt: item.createdAt, lastSeenAt: item.createdAt, current: item.id === device.id, push: false, instance: beats.has(item.id) ? { id: instanceOf(item.id) } : null })) });
    if (at === 'GET /v1/instances') return json(200, { instances: live(account).filter((item) => beats.has(item.id)).map((item) => {
      const beat = beats.get(item.id);
      return { id: instanceOf(item.id), name: beat.name, online: true, lastSeenAt: seconds() - Number(item.id.slice(-4)), version: beat.version, platform: beat.platform, relayServerId: claims.get(item.id) ?? null, endpoints: beat.endpoints, deviceId: item.id, self: item.id === device.id, access: 'owner', owner: { type: 'account', id: account, name: accounts[account].email } };
    }) });
    if (at === 'POST /v1/instances/heartbeat') {
      beats.set(device.id, { ...body, at: seconds() });
      return json(200, { instance: { id: instanceOf(device.id) }, nextHeartbeatSec: heartbeatEvery, owner: { accountId: account, accessEpoch: store.epoch }, liveDeviceIds: live(account).map((item) => item.id), pushDevicesVersion: 'v1' });
    }
    if (at === 'POST /v1/instances/self/relay-claim') {
      const serverId = createHash('sha256').update(JSON.stringify({ crv: 'P-256', kty: 'EC', x: body.publicKeyJwk.x, y: body.publicKeyJwk.y })).digest('base64url');
      if ([...claims].some(([id, claimed]) => id !== device.id && claimed === serverId)) return json(409, { error: 'claimed_by_other' });
      claims.set(device.id, serverId);
      return json(200, { relayServerId: serverId });
    }
    if (at === 'GET /v1/push/devices') return json(200, { version: 'v1', devices: [] });
    if (at === 'POST /v1/connect-grants') {
      const target = live(account).find((item) => instanceOf(item.id) === body?.instanceId);
      if (!target) return json(404, { error: 'unknown_instance' });
      count += 1;
      const grant = `oc_grant_invented${String(count).padStart(4, '0')}`;
      grants.set(grant, { instance: target.id, device: device.id });
      return json(200, { grant, expiresIn: 120 });
    }
    if (at === 'POST /v1/connect-grants/verify') {
      const made = grants.get(body?.grant);
      if (made?.instance !== device.id) return json(404, { error: 'unknown_grant' });
      const from = live(account).find((item) => item.id === made.device);
      if (!from) return json(404, { error: 'unknown_grant' });
      return json(200, { account: { id: account, email: accounts[account]?.email, name: accounts[account]?.name }, access: 'owner', device: { id: from.id, name: from.name, kind: from.kind, platform: from.platform } });
    }
    const wake = /^\/v1\/instances\/([^/]+)\/wake$/.exec(pathname);
    if (wake && method === 'POST') {
      const target = live(account).find((item) => instanceOf(item.id) === wake[1]);
      if (!target) return json(404, { error: 'unknown_instance' });
      for (const socket of sockets.get(target.id) ?? []) socket.send(JSON.stringify({ t: 'connect', instanceId: wake[1] }));
      return json(202, {});
    }
    if (pathname === '/v1/keys' && method === 'GET') {
      const names = new Map(devices.map((item) => [item.id, item]));
      return json(200, { state: store.generation ? 'ready' : 'none', incarnation: store.incarnation || null, generation: store.generation, head: head(store), enrolled: member,
        revocations: [...store.revocations].filter((id) => store.wraps.has(id)), hasRecovery: store.recovery.hash !== '',
        pendingEnrolments: store.enrolments.filter((item) => item.status === 'pending').map(({ id, deviceId, createdAt, encPub, signPub, enrolNonce, tag, commit, challenge, reveal }) => (member
          ? { id, deviceId, createdAt, encPub, signPub, enrolNonce, tag, commit: commit ?? null, challenge, reveal } : { id, deviceId, createdAt })),
        devices: [...store.wraps.keys()].map((id) => ({ id, kind: names.get(id)?.kind ?? 'server', name: names.get(id)?.name ?? null })) });
    }
    if (at === 'POST /v1/keys/setup') {
      if (store.generation) return json(409, { error: 'already_set_up' });
      if (!append(store, body.head)) return json(400, { error: 'invalid_head' });
      store.keyring = body.keyring;
      store.wraps.set(device.id, body.wrap);
      store.recovery = { box: body.recoveryBox, wrap: body.recoveryWrap, hash: body.recoveryAdmissionHash };
      notify(account, { t: 'keys' }, device.id);
      return json(200, { ok: true, head: head(store) });
    }
    if (at === 'POST /v1/keys/recovery/open') {
      if (!store.recovery.hash) return json(404, { error: 'no_recovery' });
      if (digest(body.admission) !== store.recovery.hash) return json(403, { error: 'bad_admission' });
      return json(200, { recoveryBox: store.recovery.box, recoveryWrap: store.recovery.wrap, heads: store.heads, keyring: store.keyring });
    }
    if (pathname === '/v1/keys/heads' && method === 'GET') return store.generation ? json(200, { heads: store.heads.slice(Number(searchParams.get('after') ?? 0)) }) : json(404, { error: 'keys_not_set_up' });
    if (pathname === '/v1/keys/keyring' && method === 'GET') return member ? json(200, { keyring: store.keyring, generation: store.generation }) : json(403, { error: 'not_enrolled' });
    if (pathname === '/v1/keys/wrap' && method === 'GET') return member ? json(200, { wrap: store.wraps.get(device.id), generation: store.generation }) : json(403, { error: 'not_enrolled' });
    if (at === 'POST /v1/keys/enrolments') {
      if (!store.generation) return json(409, { error: 'keys_not_set_up' });
      if (member) return json(409, { error: 'already_enrolled' });
      if (store.enrolments.some((item) => item.deviceId === device.id && item.status === 'pending')) return json(409, { error: 'enrolment_exists' });
      store.enrolments.push({ ...body, deviceId: device.id, createdAt: seconds(), status: 'pending', challenge: null, reveal: null, fails: 0 });
      notify(account, { t: 'enrolment' }, device.id);
      return json(200, { expiresAt: seconds() + 600 });
    }
    const enrolment = /^\/v1\/keys\/enrolments\/([\w-]+)(?:\/(\w+))?$/.exec(pathname);
    if (enrolment) {
      const entry = store.enrolments.find((item) => item.id === enrolment[1]);
      if (!entry) return json(404, { error: 'not_found' });
      const action = enrolment[2] ?? '';
      if (method === 'GET' && !action) return json(200, { status: entry.status, challenge: entry.challenge, reveal: entry.reveal, ...(entry.wrap ? { wrap: entry.wrap } : {}) });
      if (entry.status !== 'pending') return json(409, { error: 'enrolment_not_pending', status: entry.status });
      const done = (status: string) => { entry.status = status; notify(account, { t: 'enrolment' }, device.id); };
      if (method === 'DELETE' && !action) { done('cancelled'); return json(200, { status: 'cancelled' }); }
      if (action === 'deny') { done('denied'); return json(200, { ok: true }); }
      if (action === 'fail') { entry.fails += 1; if (entry.fails >= 3) done('failed'); return json(200, { ok: true, status: entry.status }); }
      if (action === 'challenge') {
        if (entry.challenge && entry.challenge.deviceId !== device.id) return json(409, { error: 'challenge_set' });
        entry.challenge = { nonce: body.nonce, deviceId: device.id };
        notify(account, { t: 'enrolment' }, device.id);
        return json(200, { challenge: entry.challenge });
      }
      if (action === 'reveal') {
        if (entry.reveal) return json(409, { error: 'reveal_set' });
        entry.reveal = body.secret;
        notify(account, { t: 'enrolment' }, device.id);
        return json(200, { ok: true });
      }
      if (action === 'approve') {
        if (!member) return json(403, { error: 'not_enrolled' });
        if (body.prevHead !== head(store)?.digest) return json(409, { error: 'head_changed' });
        if (!append(store, body.head)) return json(400, { error: 'invalid_head' });
        store.wraps.set(entry.deviceId, body.wrap);
        entry.wrap = body.wrap;
        done('approved');
        notify(account, { t: 'keys' }, device.id);
        return json(200, { ok: true, head: head(store) });
      }
    }
    if (at === 'POST /v1/keys/devices/self') {
      if (body.prevHead !== head(store)?.digest) return json(409, { error: 'head_changed' });
      if (!append(store, body.head)) return json(400, { error: 'invalid_head' });
      store.wraps.set(device.id, body.wrap);
      notify(account, { t: 'keys' }, device.id);
      return json(200, { ok: true, head: head(store) });
    }
    if (at === 'POST /v1/keys/rotate') {
      if (!member) return json(403, { error: 'not_enrolled' });
      if (body.prevHead !== head(store)?.digest) return json(409, { error: 'head_changed' });
      if (body.namespaces.some((item: Json) => space(store, item.namespace).version !== item.baseVersion)
        || [...store.spaces].some(([name, item]) => item.version > 0 && !body.namespaces.some((next: Json) => next.namespace === name))) return json(409, { error: 'version_conflict' });
      if (!append(store, body.head)) return json(400, { error: 'invalid_head' });
      store.keyring = body.keyring;
      store.wraps = new Map(body.wraps.map((item: Json) => [item.deviceId, item.wrap]));
      store.recovery = { box: body.newRecovery?.recoveryBox ?? store.recovery.box, wrap: body.recoveryWrap, hash: body.newRecovery?.recoveryAdmissionHash ?? store.recovery.hash };
      for (const item of body.namespaces) save(store, item.namespace, [item.cutover], device.id);
      notify(account, { t: 'keys' }, device.id);
      return json(200, { ok: true, head: head(store) });
    }
    if (pathname.startsWith('/v1/sync')) {
      if (!member) return json(403, { error: 'not_enrolled' });
      if (pathname === '/v1/sync') return json(200, { syncEpoch: 1, generation: store.generation, quota: { used: 0, limit: 100_000_000 },
        namespaces: [...store.spaces].filter(([, item]) => item.version > 0).map(([namespace, item]) => ({ namespace, version: item.version, bytes: 0, items: item.rows.size })) });
      if (at === 'POST /v1/sync/blobs') {
        const sha = createHash('sha256').update(raw).digest('base64url');
        if (searchParams.get('sha256') !== sha || Number(searchParams.get('size')) !== raw.length) return json(400, { error: 'bad_envelope' });
        const blobId = randomBytes(18).toString('base64url');
        store.blobs.set(blobId, { namespace: searchParams.get('namespace') ?? '', bytes: raw });
        return json(200, { blobId });
      }
      const blob = /^\/v1\/sync\/blobs\/([\w-]+)$/.exec(pathname);
      if (blob) {
        const found = store.blobs.get(blob[1] ?? '');
        return found ? new Response(new Uint8Array(found.bytes), { headers: { 'content-type': 'application/octet-stream' } }) : json(404, { error: 'not_found' });
      }
      const name = /^\/v1\/sync\/([a-z][a-z0-9-]{1,40})$/.exec(pathname)?.[1];
      if (!name) return json(404, { error: 'unknown_namespace' });
      const at2 = space(store, name);
      if (method === 'PUT') {
        if (body.incarnation !== store.incarnation) return json(409, { error: 'incarnation_changed' });
        if (body.generation !== store.generation) return json(409, { error: 'generation_stale', generation: store.generation });
        if (body.baseVersion !== at2.version) return json(409, { error: 'version_conflict', currentVersion: at2.version });
        for (const item of body.items) {
          const bytes = item.body === undefined ? store.blobs.get(item.blobId)?.bytes : Buffer.from(item.body, 'base64url');
          if (!bytes || bytes.length !== item.size || createHash('sha256').update(bytes).digest('base64url') !== item.digest) return json(400, { error: 'bad_envelope' });
        }
        const version = save(store, name, body.items, device.id);
        notify(account, { t: 'sync', namespace: name, version }, device.id);
        return json(200, { version });
      }
      if (searchParams.get('snapshot') === '1') {
        const upTo = Number(searchParams.get('at') ?? at2.version);
        const after = searchParams.get('after') ?? '';
        const rows = [...at2.rows.values()].filter((row) => row.version <= upTo && row.oid > after).sort((a, b) => (a.oid < b.oid ? -1 : 1));
        return json(200, { at: upTo, items: rows.map(wire), nextAfter: null });
      }
      const since = Number(searchParams.get('since') ?? 0);
      if (since > at2.version || since < at2.floor) return json(410, { error: 'cursor_expired' });
      const rows = [...at2.rows.values()].filter((row) => row.version > since).sort((a, b) => a.version - b.version || (a.oid < b.oid ? -1 : 1));
      return json(200, { version: at2.version, through: at2.version, floor: at2.floor, items: rows.map(wire) });
    }
    return json(404, { error: 'not_found' });
  };

  const remove = (device: Device) => {
    device.live = false;
    beats.delete(device.id);
    claims.delete(device.id);
    const store = keysOf(device.account);
    if (store.wraps.has(device.id)) store.revocations.add(device.id);
    for (const entry of store.enrolments) if (entry.deviceId === device.id && entry.status === 'pending') entry.status = 'cancelled';
    for (const socket of sockets.get(device.id) ?? []) { socket.send(JSON.stringify({ t: 'revoked' })); socket.close(4001, 'revoked'); }
    notify(device.account, { t: 'keys' });
  };

  const server = Bun.serve<{ device: string }>({
    hostname: '127.0.0.1', port, idleTimeout: 0, maxRequestBodySize: 128 * 1024 * 1024,
    async fetch(request, self) {
      const url = new URL(request.url);
      const offered = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((item) => item.trim()).find((item) => item.startsWith('token.'))?.slice(6);
      const token = offered ?? (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
      const device = devices.find((item) => item.token === token && item.live);
      const known = devices.find((item) => item.token === token);
      const raw = Buffer.from(await request.arrayBuffer());
      let body: Json = null;
      if (raw.length > 0) { try { body = JSON.parse(raw.toString()); } catch { body = `<${raw.length} bytes>`; } }
      const headers = Object.fromEntries([...request.headers].filter(([name]) => !['host', 'connection', 'content-length', 'accept-encoding', 'authorization', 'accept-language', 'sec-fetch-mode'].includes(name) && !name.startsWith('sec-websocket')));
      const entry: Logged = { at: Date.now(), who: known?.id ?? (token ? 'unknown' : 'none'), method: offered ? 'WS' : request.method, path: url.pathname + url.search, headers, body, status: 0 };
      log.push(entry);
      const fault = faults.find((item) => item.times > 0 && item.match.test(`${entry.method} ${entry.path}`));
      if (fault) {
        fault.times -= 1;
        entry.status = fault.status;
        if (fault.delay) await Bun.sleep(fault.delay);
        // An answer that stops in the middle is what a broken network looks like.
        if (fault.cut) return new Response(new ReadableStream({ start(controller) { controller.error(new Error('cut')); } }), { status: 200 });
        if (fault.status) return fault.text === undefined ? json(fault.status, fault.body ?? { error: 'server_error' }) : new Response(fault.text, { status: fault.status });
      }
      if (offered !== undefined || request.headers.get('upgrade')) {
        if (!device || url.pathname !== '/v1/account/channel') { entry.status = 401; return json(401, { error: 'token_revoked' }); }
        entry.status = 101;
        return self.upgrade(request, { data: { device: device.id }, headers: { 'Sec-WebSocket-Protocol': 'openchamber.channel' } }) ? undefined as unknown as Response : json(426, {});
      }
      const reply = await route(request, url, body, raw, device).catch((error) => { console.error('service:', entry.method, entry.path, error); return json(500, { error: 'server_error' }); });
      entry.status = reply.status;
      return reply;
    },
    websocket: {
      open(socket) { const list = sockets.get(socket.data.device) ?? new Set(); list.add(socket); sockets.set(socket.data.device, list); },
      close(socket) { sockets.get(socket.data.device)?.delete(socket); },
      message(socket, data) { if (data === 'ping') socket.send('pong'); },
    },
  });

  return {
    log, devices, accounts, keysOf, notify,
    // The person confirms or refuses a sign-in on the website.
    answer(userCode: string, state: string) { const flow = [...flows.values()].find((item) => item.userCode === userCode); if (!flow) throw new Error(`No sign-in ${userCode}`); flow.state = state; },
    addDevice,
    // The person removes a device on the website.
    remove(id: string) { const device = devices.find((item) => item.id === id && item.live); if (!device) throw new Error(`No device ${id}`); remove(device); },
    fail(match: RegExp, fault: Partial<Omit<Fault, 'match'>> = {}) { faults.push({ times: 1, status: 503, ...fault, match }); },
    heal() { faults.length = 0; },
    set({ enabled: on = enabled, interval: every = interval, expiresIn: life = expiresIn, heartbeat = heartbeatEvery }: { enabled?: boolean; interval?: number; expiresIn?: number; heartbeat?: number }) { enabled = on; interval = every; expiresIn = life; heartbeatEvery = heartbeat; },
    connected: (id: string) => sockets.get(id)?.size ?? 0,
    beat: (id: string) => beats.get(id) ?? null,
    stop: () => server.stop(true),
  };
}
export type Service = ReturnType<typeof startService>;
