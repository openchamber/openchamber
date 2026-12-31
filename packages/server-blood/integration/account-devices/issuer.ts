import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { HeadWire } from '../../../account-core/src/protocol.ts';
import type { CutoverCommit, RotateBody } from '../../../account-core/src/keys/keys-api.ts';

type Item = Omit<CutoverCommit, 'deleted'> & { deleted: boolean };
type Row = Item & { writer: string; version: number; generation: number };
type Store = { version: number; rows: Map<string, Row> };
type Info = { name: string | null; kind: string; platform: string | null; appVersion: string | null; createdAt: number };
type Flow = { device: string; code: string; approved: boolean; expires: number; info: Info };
type Enrolment = { id: string; deviceId: string; createdAt: number; status: string; commit?: string;
  challenge?: { nonce: string; deviceId: string }; reveal?: string };
type Beat = { name: string; version: string; platform: string; endpoints: { loginCallbacks?: string[] }; at: number };
type Login = { machine: string; redirect: string; challenge: string; expires: number };
type Visitor = { id: string; email: string; access: string };
const id = () => randomBytes(18).toString('base64url');
const digest = (body: string) => createHash('sha256').update(Buffer.from(body, 'base64url')).digest('base64url');
type Account = { id: string; email: string };
type Directory = {
  account: Account; delivery: boolean; enrolled(): boolean;
  directory(): { incarnation: string; heads: HeadWire[] };
};
const owner = { id: 'owner', email: 'owner@example.invalid' };
const json = Response.json;
const denied = () => json({ error: 'unauthorized' }, { status: 401 });
const conflict = () => json({ error: 'version_conflict' }, { status: 409 });
const missing = () => json({ error: 'not_found' }, { status: 404 });
const seconds = () => Math.floor(Date.now() / 1000);
const page = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html' } });
const serverIdOf = (jwk: { x: string; y: string }) =>
  createHash('sha256').update(JSON.stringify({ crv: 'P-256', kty: 'EC', x: jwk.x, y: jwk.y })).digest('base64url');

function credential(req: Request) {
  const protocol = req.headers.get('sec-websocket-protocol')?.split(',').map(p => p.trim()).find(p => p.startsWith('token.'));
  return protocol?.slice(6) ?? req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
}

export function startIssuer({ account = owner, port = 28705, peer }: { account?: Account; port?: number; peer?: Account } = {}) {
  const origin = `http://127.0.0.1:${port}`;
  const channels = new Map<string, Bun.ServerWebSocket<string>>();
  const directory: Directory[] = [];
  const accounts = [account, ...(peer ? [peer] : [])].map(identity =>
    createAccount(identity, origin, channels, peer ? directory : undefined));
  directory.push(...accounts);
  const [first, second] = accounts;
  const service = Bun.serve<string>({
    hostname: '127.0.0.1', port, idleTimeout: 120,
    websocket: {
      open(ws) { channels.set(ws.data, ws); },
      close(ws) { if (channels.get(ws.data) === ws) channels.delete(ws.data); },
      message() {},
    },
    error(error) {
      first.failures.push(error.name);
      return json({ error: 'issuer_contract' }, { status: 500 });
    },
    async fetch(req, server) {
      if (req.headers.get('host') !== new URL(origin).host) return denied();
      const { pathname, searchParams } = new URL(req.url);
      let tenant = first;
      if (second) {
        if (pathname === '/v1/auth/device/start') tenant = first.devices.length ? second : first;
        else if (pathname === '/verify') tenant = accounts.find(a => a.hasCode(searchParams.get('code'))) ?? first;
        else if (pathname === '/v1/auth/device/token' && req.method === 'POST') {
          const { deviceCode } = await req.clone().json();
          tenant = accounts.find(a => a.hasFlow(deviceCode)) ?? first;
        } else tenant = accounts.find(a => a.hasToken(credential(req))) ?? first;
      }
      return tenant.fetch(req, server);
    },
  });
  return Object.assign(first, { peer: second, stop() {
    for (const a of accounts) a.release();
    return service.stop(true);
  } });

}

function createAccount(account: Account, origin: string, channels: Map<string, Bun.ServerWebSocket<string>>, accounts?: Directory[]) {
  const flows = new Map<string, Flow>();
  const tokens = new Map<string, string>();
  const devices: string[] = [];
  let delivery = !!accounts, accepted = 0, refused = 0;
  const heads: HeadWire[] = [];
  const stores = new Map<string, Store>();
  const revoked = new Set<string>();
  const rejected = new Set<string>();
  const signedOut = new Set<string>();
  const writes: { device: string; generation: number; namespace: string; accepted: boolean }[] = [];
  const failures: string[] = [];
  const info = new Map<string, Info>();
  const enrolments = new Map<string, Enrolment>();
  const beats = new Map<string, Beat>();
  const relays = new Map<string, string>();
  const grants = new Map<string, { machine: string; device: string; expires: number }>();
  const logins = new Map<string, Login>();
  const allowed = new Set<string>();
  const offline = new Set<string>();
  let down = false, bump = 0, visitor: Visitor | undefined, recovery = { box: '', wrap: '', hash: '' };
  let wraps = new Map<string, string>();
  let generation = 0, incarnation = '', keyring = '', requests = 0;
  let interrupt = '', interrupted = '', resume: (() => void) | undefined;
  const live = () => devices.filter(d => !revoked.has(d) && !signedOut.has(d));
  const state = (e: Enrolment) => e.status === 'pending' && e.createdAt + 300 <= seconds() ? 'expired' : e.status;
  const machineOf = (instance: unknown) => live().find(d => beats.has(d) && instance === `machine-${d}`);
  const epoch = () => 1 + revoked.size + bump;
  const notify = (t: string, except: string) => {
    for (const [device, ws] of channels) if (device !== except && devices.includes(device)) ws.send(JSON.stringify({ t }));
  };
  const pin = () => heads.length ? { seq: heads.length, digest: digest(heads[heads.length - 1].bytes) } : null;
  function append(head: HeadWire, next: number) {
    const data = JSON.parse(Buffer.from(head.bytes, 'base64url').toString());
    assert.equal(data.generation, next);
    if (heads.length) assert.equal(data.incarnation, incarnation);
    incarnation = data.incarnation;
    generation = next;
    heads.push(head);
  }
  function storeFor(namespace: string) {
    let store = stores.get(namespace);
    if (!store) {
      store = { version: 0, rows: new Map() };
      stores.set(namespace, store);
    }
    return store;
  }
  function save(store: Store, items: Item[], writer: string) {
    const version = ++store.version;
    for (const item of items) {
      assert.ok(item.body && digest(item.body) === item.digest);
      store.rows.set(item.oid, { ...item, writer, generation, version });
    }
    return version;
  }
  return {
    account, hasCode: (code: string | null) => [...flows.values()].some(f => f.code === code),
    hasFlow: (code: string) => flows.has(code),
    hasToken: (token?: string) => !!token && tokens.has(token),
    directory: () => ({ incarnation, heads }),
    enrolled: () => live().some(device => wraps.has(device)),
    get delivery() { return delivery; },
    set delivery(value: boolean) { delivery = value; },
    get accepted() { return accepted; },
    get refused() { return refused; },
    connected: (device: string) => channels.has(device),
    authorize(req: Request) {
      const token = req.headers.get('authorization')?.match(/^Bearer (oc_app_[\w-]+)$/)?.[1];
      const device = token && tokens.get(token);
      if (!accounts || req.headers.get('host') !== 'relay.test' || !device || !live().includes(device)) return;
      if (!delivery || !wraps.has(device)) {
        refused++;
        return 'forbidden' as const;
      }
      accepted++;
      return { account: account.id, device };
    },
    async fetch(req: Request, server: Bun.Server<string>): Promise<Response | undefined> {
      requests++;
      const { pathname: path, searchParams } = new URL(req.url);
      if (down) return json({ error: 'service_down' }, { status: 503 });
      if (path === '/v1/auth/device/start' && req.method === 'POST') {
        const deviceCode = `oc_device_${id()}`, code = randomBytes(4).toString('hex').toUpperCase();
        const body = await req.json();
        flows.set(deviceCode, { device: id(), code, approved: false, expires: Date.now() + 120000, info: { name: body.deviceName ?? null,
          kind: body.kind ?? 'server', platform: body.platform ?? null, appVersion: body.appVersion ?? null, createdAt: seconds() } });
        return json({ deviceCode, userCode: code, verificationUri: `${origin}/verify`,
          verificationUriComplete: `${origin}/verify?code=${code}`, expiresIn: 120, interval: 5 });
      }
      if (path === '/verify') {
        const flow = [...flows.values()].find(f => f.code === searchParams.get('code'));
        if (!flow || flow.expires < Date.now() || flow.approved) return denied();
        if (req.method === 'GET') return new Response(
          `<form method="post"><output>${flow.code}</output><button>Authorize device</button></form>`,
          { headers: { 'Content-Type': 'text/html' } });
        if (req.method !== 'POST' || req.headers.get('origin') !== origin) return denied();
        flow.approved = true;
        return new Response('Device authorized');
      }
      // The visitor is always signed in here. The service sends a browser only to an address the machine advertised.
      if (path === '/v1/auth/instance-login') {
        const machine = machineOf(searchParams.get('instance'));
        const redirect = searchParams.get('redirect_uri') ?? '', challenge = searchParams.get('code_challenge') ?? '';
        const sent = searchParams.get('state');
        if (!machine || !sent || !/^[\w-]{43}$/.test(challenge)) return missing();
        if (!allowed.has(redirect) && !beats.get(machine)?.endpoints.loginCallbacks?.includes(redirect)) {
          return json({ error: 'redirect_uri_not_advertised' }, { status: 400 });
        }
        if (req.method === 'GET') return page(
          '<form method="post"><button name="answer" value="allow">Allow sign-in</button><button name="answer" value="cancel">Cancel sign-in</button></form>');
        if (req.method !== 'POST' || req.headers.get('origin') !== origin) return denied();
        const back = new URL(redirect);
        back.searchParams.set('state', sent);
        if ((await req.formData()).get('answer') === 'allow') {
          const code = `oc_login_${id()}`;
          logins.set(code, { machine, redirect, challenge, expires: Date.now() + 60000 });
          back.searchParams.set('code', code);
        } else back.searchParams.set('error', 'access_denied');
        return new Response(null, { status: 303, headers: { Location: back.href, 'Referrer-Policy': 'no-referrer' } });
      }
      if (path === '/v1/auth/device/token' && req.method === 'POST') {
        const { deviceCode } = await req.json();
        const flow = flows.get(deviceCode);
        if (!flow || flow.expires < Date.now()) return json({ status: flow ? 'expired' : 'invalid' }, { status: 400 });
        if (!flow.approved) return json({ status: 'pending' }, { status: 202 });
        flows.delete(deviceCode);
        const token = `oc_app_${id()}`;
        tokens.set(token, flow.device);
        devices.push(flow.device);
        info.set(flow.device, flow.info);
        return json({ status: 'approved', token, device: { id: flow.device }, account });
      }
      const token = credential(req);
      const device = token && tokens.get(token);
      if (device && revoked.has(device)) rejected.add(device);
      if (!device || !live().includes(device)) return denied();
      const members = live().map(id => {
        const { createdAt = 0, ...known } = info.get(id) ?? { kind: 'server', name: null };
        return { id, ...known, createdAt, lastSeenAt: beats.get(id)?.at ?? null, current: id === device,
          instance: beats.has(id) ? { id: `machine-${id}` } : null };
      });
      if (accounts && req.method === 'GET' && path.startsWith('/v1/people')) {
        const lookup = path === '/v1/people';
        const target = accounts.find(a => lookup ? a.account.email === searchParams.get('email') :
          path === `/v1/people/${a.account.id}/heads` && searchParams.get('after') === '0');
        if (!target?.enrolled()) return json({ error: 'missing' }, { status: 404 });
        return json(lookup ? { accountId: target.account.id, deliveryAllowed: target.delivery,
          keyspace: target.directory() } : target.directory());
      }
      const [, enrolmentId, action] = path.match(/^\/v1\/keys\/enrolments\/([\w-]+)(?:\/(\w+))?$/) ?? [];
      if (enrolmentId) {
        const entry = enrolments.get(enrolmentId);
        if (!entry) return missing();
        const own = entry.deviceId === device, member = wraps.has(device);
        if (action ? action === 'reveal' ? !own : action === 'fail' ? !own && !member : !member : !own) return denied();
        if (req.method === 'GET' && !action) return json({ status: state(entry), challenge: entry.challenge ?? null, reveal: entry.reveal ?? null,
          ...state(entry) === 'approved' ? { wrap: wraps.get(device) } : {} });
        if (state(entry) !== 'pending') return json({ error: 'enrolment_not_pending', status: state(entry) }, { status: 409 });
        if (req.method === 'DELETE' && !action) {
          entry.status = 'cancelled';
          notify('enrolment', device);
          return json({ status: 'cancelled' });
        }
        if (req.method !== 'POST') return missing();
        switch (action) {
          case 'challenge':
            if (entry.challenge) return json({ error: 'challenge_set' }, { status: 409 });
            entry.challenge = { nonce: (await req.json()).nonce, deviceId: device };
            notify('enrolment', device);
            return json({ challenge: entry.challenge });
          case 'reveal':
            if (!entry.challenge) return json({ error: 'challenge_missing' }, { status: 409 });
            if (entry.reveal) return json({ error: 'reveal_set' }, { status: 409 });
            entry.reveal = (await req.json()).secret;
            notify('enrolment', device);
            return json({ ok: true });
          case 'deny':
          case 'fail':
            entry.status = action === 'deny' ? 'denied' : 'failed';
            notify('enrolment', device);
            return json({ ok: true, status: entry.status });
          case 'approve': {
            if (wraps.has(entry.deviceId) || !live().includes(entry.deviceId)) return denied();
            const update = await req.json();
            if (update.prevHead !== pin()?.digest) return conflict();
            append(update.head, generation);
            wraps.set(entry.deviceId, update.wrap);
            entry.status = 'approved';
            notify('enrolment', device);
            return json({ ok: true, head: pin() });
          }
        }
        return missing();
      }
      const wake = path.match(/^\/v1\/instances\/([\w-]+)\/wake$/);
      if (wake && req.method === 'POST') return machineOf(wake[1]) ? json({ ok: true }, { status: 202 }) : missing();
      switch (path) {
        case '/v1/instances': return json({ instances: live().filter(d => beats.has(d)).map(d => {
          const { at, ...beat } = beats.get(d)!;
          return { id: `machine-${d}`, ...beat, online: !offline.has(d) && seconds() - at < 900, lastSeenAt: at, relayServerId: relays.get(d) ?? null,
            deviceId: d, self: d === device, access: 'owner', owner: { type: 'account', id: account.id, name: account.email } };
        }) });
        case '/v1/instances/self/relay-claim': {
          const serverId = serverIdOf((await req.json()).publicKeyJwk);
          if ([...relays].some(([d, claimed]) => d !== device && claimed === serverId && live().includes(d))) return json({ error: 'claimed_by_other' }, { status: 409 });
          relays.set(device, serverId);
          return json({ relayServerId: serverId });
        }
        case '/v1/connect-grants': {
          const machine = machineOf((await req.json()).instanceId);
          if (!machine) return missing();
          const grant = `oc_grant_${id()}`;
          grants.set(grant, { machine, device, expires: Date.now() + 120000 });
          return json({ grant, expiresIn: 120 });
        }
        case '/v1/connect-grants/verify': {
          const { grant } = await req.json(), entry = grants.get(grant);
          if (!entry || entry.machine !== device || entry.expires < Date.now() || !live().includes(entry.device)) {
            return json({ error: 'invalid_grant' }, { status: 404 });
          }
          grants.delete(grant);
          const { name = null, kind = 'server', platform = null } = info.get(entry.device) ?? {};
          return json({ account: { ...account, name: account.email }, device: { id: entry.device, name, kind, platform }, access: 'owner' });
        }
        case '/v1/instance-logins/redeem': {
          const { code, codeVerifier, browserDevice } = await req.json(), entry = logins.get(code);
          logins.delete(code);
          if (!entry || entry.machine !== device || entry.expires < Date.now() ||
            createHash('sha256').update(codeVerifier).digest('base64url') !== entry.challenge) return json({ error: 'invalid_code' }, { status: 400 });
          const { access, ...who } = visitor ?? { ...account, access: 'owner' };
          const reply = { account: { ...who, name: who.email, avatarUrl: null, accessEpoch: epoch() }, access };
          if (!browserDevice || visitor) return json(reply);
          const browser = id(), token = `oc_app_${id()}`;
          tokens.set(token, browser);
          devices.push(browser);
          info.set(browser, { name: browserDevice.name, platform: browserDevice.platform, kind: 'browser', appVersion: null, createdAt: seconds() });
          return json({ ...reply, browserDevice: { id: browser, token } });
        }
        case '/v1/push/devices': return json({ version: '0', devices: [] });
        case '/v1/account/channel':
          if (server.upgrade(req, { data: device, headers: { 'Sec-WebSocket-Protocol': 'openchamber.channel' } })) return;
          break;
        case '/v1/account': return json({ account: accounts ? { ...account, pageDelivery: delivery } : account });
        case '/v1/devices': return json({ devices: members });
        case '/v1/devices/self':
          assert.equal(req.method, 'DELETE');
          signedOut.add(device);
          beats.delete(device);
          return json({ ok: true });
        case '/v1/instances/heartbeat':
          beats.set(device, { ...await req.json(), at: seconds() });
          return json({ instance: { id: `machine-${device}` }, nextHeartbeatSec: 120,
            owner: { accountId: account.id, accessEpoch: epoch() }, liveDeviceIds: live() });
        case '/v1/keys':
          return json({ state: generation ? 'ready' : 'none', generation, incarnation: incarnation || null,
            head: pin(), enrolled: wraps.has(device), hasRecovery: !!generation, revocations: [...revoked].filter(d => wraps.has(d)),
            devices: members.filter(m => wraps.has(m.id)), pendingEnrolments: [...enrolments.values()].filter(e => state(e) === 'pending' && live().includes(e.deviceId)) });
        case '/v1/keys/setup': {
          if (generation) return conflict();
          const setup = await req.json();
          append(setup.head, 1);
          keyring = setup.keyring;
          wraps.set(device, setup.wrap);
          recovery = { box: setup.recoveryBox, wrap: setup.recoveryWrap, hash: setup.recoveryAdmissionHash };
          return json({ ok: true, head: pin() });
        }
        case '/v1/keys/heads': return json({ heads: heads.slice(Number(searchParams.get('after'))) });
        case '/v1/keys/keyring': return wraps.has(device) ? json({ generation, keyring }) : denied();
        case '/v1/keys/wrap': return wraps.has(device) ? json({ generation, wrap: wraps.get(device) }) : denied();
        case '/v1/keys/enrolments': {
          const createdAt = Math.floor(Date.now() / 1000);
          const entry = { ...await req.json(), deviceId: device, createdAt, status: 'pending' };
          if (enrolments.has(entry.id) || wraps.has(device)) return json({ error: 'enrolment_exists' }, { status: 409 });
          for (const old of enrolments.values()) if (old.deviceId === device && old.status === 'pending') old.status = 'cancelled';
          enrolments.set(entry.id, entry);
          notify('enrolment', device);
          return json({ expiresAt: createdAt + 300 });
        }
        case '/v1/keys/recovery/open':
          if (!recovery.hash || digest((await req.json()).admission) !== recovery.hash) return json({ error: 'bad_admission' }, { status: 403 });
          return json({ recoveryBox: recovery.box, recoveryWrap: recovery.wrap, heads, keyring });
        case '/v1/keys/devices/self': {
          const update = await req.json();
          if (update.prevHead !== pin()?.digest) return conflict();
          append(update.head, generation);
          wraps.set(device, update.wrap);
          notify('keys', device);
          return json({ ok: true, head: pin() });
        }
        case '/v1/keys/rotate': {
          if (!wraps.has(device)) return denied();
          const rotation: RotateBody = await req.json();
          if (rotation.prevHead !== pin()?.digest || rotation.namespaces.some(n => storeFor(n.namespace).version !== n.baseVersion)) return conflict();
          const next = new Map(rotation.wraps.map(w => [w.deviceId, w.wrap]));
          assert.deepEqual([...next.keys()].sort(), live().filter(d => wraps.has(d)).sort());
          for (const [name, store] of stores) {
            if (store.version) assert.ok(rotation.namespaces.some(n => n.namespace === name));
          }
          append(rotation.head, generation + 1);
          keyring = rotation.keyring;
          wraps = next;
          recovery = { box: rotation.newRecovery?.recoveryBox ?? recovery.box, wrap: rotation.recoveryWrap,
            hash: rotation.newRecovery?.recoveryAdmissionHash ?? recovery.hash };
          for (const n of rotation.namespaces) save(storeFor(n.namespace), [n.cutover], device);
          notify('keys', device);
          return json({ ok: true, head: pin() });
        }
      }
      if (path.startsWith('/v1/sync')) {
        if (!wraps.has(device) || searchParams.get('keyspace') !== `acct:${account.id}`) return denied();
        if (path === '/v1/sync') return json({ generation, namespaces: [...stores].filter(([, s]) => s.version)
          .map(([namespace, s]) => ({ namespace, version: s.version, items: s.rows.size,
            bytes: [...s.rows.values()].reduce((sum, item) => sum + item.size, 0) })) });
        const namespace = path.slice('/v1/sync/'.length);
        const store = storeFor(namespace);
        if (req.method === 'GET') return json({ at: store.version, nextAfter: null,
          items: [...store.rows.values()].sort((a, b) => a.oid < b.oid ? -1 : 1) });
        if (req.method === 'PUT') {
          const commit = await req.json();
          const accepted = commit.generation === generation && commit.incarnation === incarnation && commit.baseVersion === store.version;
          writes.push({ device, namespace, generation: commit.generation, accepted });
          if (!accepted) return conflict();
          const version = save(store, commit.items, device);
          if (interrupt === device && namespace === 'snippets') {
            interrupt = '';
            interrupted = device;
            await new Promise<void>(resolve => { resume = resolve; });
            return json({ error: 'response_lost' }, { status: 503 });
          }
          return json({ version });
        }
      }
      failures.push(`${req.method} ${path.split('/').slice(0, 3).join('/')}`);
      return new Response(null, { status: 404 });
    },
    origin, devices, signedOut, stores, writes, failures, rejected,
    get requests() { return requests; },
    get generation() { return generation; },
    get incarnation() { return incarnation; },
    get interrupted() { return interrupted; },
    interruptNext(device: string) { interrupt = device; },
    // Every request answers 503 while the service is down.
    set down(value: boolean) { down = value; },
    // The owner's access changed: the next heartbeat ends earlier sessions.
    bumpEpoch() { bump++; },
    // Who signs in at instance-login. Undefined means the owner.
    set visitor(value: Visitor | undefined) { visitor = value; },
    allowCallback(url: string) { allowed.add(url); },
    setOnline(device: string, online: boolean) { if (online) offline.delete(device); else offline.add(device); },
    snapshot: () => ({ account: account.id, epoch: epoch(), generation, requests, failures,
      devices: devices.map(d => ({ id: d, ...info.get(d), live: live().includes(d), keys: wraps.has(d), channel: channels.has(d), beat: beats.get(d) ?? null })),
      enrolments: [...enrolments.values()].map(e => ({ id: e.id, deviceId: e.deviceId, status: state(e), challenged: !!e.challenge, revealed: !!e.reveal })) }),
    release() { resume?.(); },
    // A browser device never opens a channel.
    revoke(device: string, connected = true) {
      assert.ok(live().includes(device));
      assert.ok(!connected || channels.has(device), 'Revoked device must have an active notification channel');
      revoked.add(device);
      channels.get(device)?.send(JSON.stringify({ t: 'revoked' }));
      channels.get(device)?.close();
      notify('keys', device);
    },
  };
}
