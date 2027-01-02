// What people do with an account. Scenes of a chain follow one another on the same two computers.
import { brought } from './brought.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tokens } from '../fixtures.ts';
import type { Machine, Play } from './play.ts';
import type { Phone } from './core.ts';

export type Scene = (play: Play) => Promise<void>;
type Chain = { [name: string]: Scene };
const ACCOUNT = '/accounts/acc_first';
const settle = (ms = 1500) => Bun.sleep(ms);
const checkOf = (kit: string) => kit.replaceAll('-', '').slice(-4);
const data = (at: Machine, name: string) => path.join(at.server.dir, 'data', name);
const mine = (body: any, account = 'acc_first') => body?.accounts?.find((item: any) => item.accountId === account);
const store = (play: Play, step: string, at: Machine) => { play.file(step, at, 'openchamber-account.json'); play.file(step, at, 'account-keys.json'); };
const client = async (play: Play, at: Machine, body: any) => (await play.send(at, 'POST', '/api/client-auth/clients', { body })).body?.token as string ?? 'none';

const all: [string, string, any?][] = [
  ['GET', '/status'], ['POST', '/refresh', {}], ['POST', '/sign-in', {}], ['DELETE', '/sign-in'], ['GET', '/keys'], ['POST', '/keys/refresh', {}], ['GET', '/sign-ins'],
  ['GET', `${ACCOUNT}/avatar`], ['GET', `${ACCOUNT}/machines`], ['POST', `${ACCOUNT}/connect-grant`, { instanceId: 'inst_0001', machineDeviceId: 'device-invented-0001' }], ['POST', '/wake', { instanceId: 'inst_0001' }],
  ['POST', `${ACCOUNT}/sign-out`, {}], ['POST', `${ACCOUNT}/keys/setup`, {}], ['POST', `${ACCOUNT}/keys/new-kit`, {}], ['GET', `${ACCOUNT}/keys/draft`], ['DELETE', `${ACCOUNT}/keys/draft`],
  ['POST', `${ACCOUNT}/keys/draft/confirm`, { check: 'AAAA' }], ['POST', `${ACCOUNT}/keys/enrol`, {}], ['DELETE', `${ACCOUNT}/keys/enrol`], ['POST', `${ACCOUNT}/keys/enrol/match-seen`, {}],
  ['POST', `${ACCOUNT}/keys/invitation`, {}], ['DELETE', `${ACCOUNT}/keys/invitation`], ['POST', `${ACCOUNT}/keys/restore`, { kit: 'nonsense' }], ['POST', `${ACCOUNT}/keys/rejoin`, {}],
  ['POST', `${ACCOUNT}/keys/enrolments/one/approve`, { code: 'AAAA-AAAA-AAAA' }], ['POST', `${ACCOUNT}/keys/enrolments/one/check`, { code: 'AAAA-AAAA-AAAA' }], ['POST', `${ACCOUNT}/keys/enrolments/one/match`, {}],
  ['POST', `${ACCOUNT}/keys/enrolments/one/match/confirm`, { code: '123456' }], ['POST', `${ACCOUNT}/keys/enrolments/one/deny`, {}],
  ['GET', '/sync/status'], ['PUT', '/sync/kinds', { snippets: true }], ['POST', '/sync/first-sync', { choice: 'local' }], ['POST', '/sync/resolve', { namespace: 'snippets', key: 'x', token: 'y' }],
  ['POST', '/sync/retire', { namespace: 'snippets', retired: true }], ['POST', '/sync/confirm-deletes', { namespace: 'snippets', token: 'x' }], ['GET', '/sync/conflict?namespace=snippets&key=x'],
  ['GET', '/sync/plan-conflict?key=x'], ['POST', '/sync/plan-resolve', { key: 'x', token: 'y', local: 'z', text: 'w' }], ['POST', '/sync/now', {}], ['POST', '/sync/export', { includeSecrets: false }],
];
const every = async (play: Play, at: Machine, who: string, label: string, kept = all) => { for (const [method, target, body] of kept) await play.ask(`${label}: ${method} ${target}`, at, method, target, { who, body: method === 'GET' ? undefined : body }); };

const signin: Chain = {
  'nobody is signed in': async (play) => {
    await every(play, play.a, 'owner', 'owner');
    await play.told('owner', play.a);
    play.passed('owner');
    store(play, 'after', play.a);
  },
  'who may ask': async (play) => {
    const phone = await client(play, play.a, { label: 'Phone' });
    const hub = await client(play, play.a, { label: 'Hub', clientKind: 'hub', hubServerId: play.b.server.serverId });
    await every(play, play.a, 'none', 'nobody');
    await every(play, play.a, tokens.unknown, 'unknown key');
    await every(play, play.a, hub, 'another computer');
    await every(play, play.a, phone, 'phone');
    await every(play, play.a, 'owner', 'foreign page', all.filter(([method]) => method !== 'GET').slice(0, 3));
    await play.ask('foreign origin', play.a, 'POST', '/sign-in', { body: {}, headers: { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site' } });
    await play.ask('foreign origin reads', play.a, 'GET', '/status', { headers: { origin: 'https://evil.invalid', 'sec-fetch-site': 'cross-site' } });
    await play.ask('broken text without sign-in', play.a, 'POST', '/sign-in', { raw: '{"a":', who: 'none' });
  },
  'addresses written another way': async (play) => {
    for (const target of ['/status/', '/STATUS', '/api/OpenChamber-Account/status', '/status?x=1', '/nothing', '', '/']) await play.ask(`GET ${target}`, play.a, 'GET', target);
    for (const method of ['HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE', 'POST']) await play.ask(`${method} /status`, play.a, method, '/status');
    for (const method of ['HEAD', 'PUT', 'GET']) await play.ask(`${method} /sign-in`, play.a, method, '/sign-in');
  },
  'bodies of a sign-in': async (play) => {
    const bodies: [string, any][] = [['nothing', { raw: '' }], ['a list', { raw: '[]' }], ['a number', { raw: '1' }], ['null', { raw: 'null' }], ['broken', { raw: '{"installId":' }], ['short id', { body: { installId: 'abc' } }],
      ['long id', { body: { installId: 'x'.repeat(129) } }], ['good id', { body: { installId: '  invented-install-id  ' } }], ['number id', { body: { installId: 5 } }], ['extra', { body: { installId: 'invented-install-id', other: 1 } }],
      ['twice', { raw: '{"installId":"invented-one-id","installId":"invented-two-id"}' }], ['too big', { body: { installId: 'x'.repeat(5000) } }], ['plain text', { raw: '{"installId":"invented-install-id"}', headers: { 'content-type': 'text/plain' } }],
      ['form', { raw: 'installId=invented-install-id', headers: { 'content-type': 'application/x-www-form-urlencoded' } }], ['charset', { raw: '{"installId":"invented-install-id"}', headers: { 'content-type': 'application/json; charset=latin9' } }]];
    for (const [name, options] of bodies) { await play.ask(name, play.a, 'POST', '/sign-in', options); play.passed(name); }
    await play.ask('status', play.a, 'GET', '/status');
    await play.ask('cancel', play.a, 'DELETE', '/sign-in');
    await play.ask('cancel again', play.a, 'DELETE', '/sign-in');
    await play.told('after', play.a);
  },
  'a sign-in that ends without an account': async (play) => {
    const first = await play.ask('start', play.a, 'POST', '/sign-in', { body: {} });
    play.service.answer(first.body.userCode, 'denied');
    await play.until('denied', play.a, '/status', (body) => body.signIn?.state !== 'waiting', 15);
    await play.told('denied', play.a);
    await play.ask('start over', play.a, 'POST', '/sign-in', { body: {} });
    const again = await play.ask('start twice', play.a, 'POST', '/sign-in', { body: {} });
    play.service.answer(again.body.userCode, 'expired');
    await play.until('expired', play.a, '/status', (body) => body.signIn?.state !== 'waiting', 15);
    play.service.set({ expiresIn: 3 });
    await play.ask('short lived', play.a, 'POST', '/sign-in', { body: {} });
    await play.until('ran out', play.a, '/status', (body) => body.signIn?.state !== 'waiting', 15);
    play.service.set({ expiresIn: 600 });
    await play.ask('cancel', play.a, 'DELETE', '/sign-in');
    await play.told('after', play.a);
    play.passed('after');
  },
  'the service does not let a sign-in start': async (play) => {
    const start = /POST \/v1\/auth\/device\/start/;
    for (const [name, fault] of [['500', { status: 500 }], ['503', { status: 503 }], ['429', { status: 429 }], ['401', { status: 401 }], ['page', { status: 200, text: '<html>' }], ['cut', { status: 200, cut: true }], ['other answer', { status: 200, body: { deviceCode: 'x' } }],
      ['bad address', { status: 200, body: { deviceCode: 'oc_device_x', userCode: 'ABCD', verificationUri: 'nowhere', expiresIn: 5 } }], ['redirect', { status: 302, text: '' }]] as const) {
      play.service.fail(start, fault);
      await play.ask(name, play.a, 'POST', '/sign-in', { body: {} });
      await play.ask(`${name}: status`, play.a, 'GET', '/status');
      play.service.heal();
    }
    play.service.set({ enabled: false });
    await play.ask('not enabled', play.a, 'POST', '/sign-in', { body: {} });
    play.service.set({ enabled: true });
    await play.told('after', play.a);
  },
  'the service is slow while a person confirms': async (play) => {
    const token = /POST \/v1\/auth\/device\/token/;
    play.service.fail(token, { status: 503 });
    const started = await play.ask('start', play.a, 'POST', '/sign-in', { body: {} });
    play.service.answer(started.body.userCode, 'acc_first');
    await play.until('signed in after an error', play.a, '/status', (body) => body.accounts?.length === 1 && body.machine?.instanceId, 20);
    await settle();
    await play.told('after', play.a);
    play.passed('after');
    store(play, 'after', play.a);
  },
  'a second account': async (play) => {
    await play.signIn(play.a, 'acc_second', true);
    await settle();
    await play.ask('keys', play.a, 'GET', '/keys');
    await play.ask('sync', play.a, 'GET', '/sync/status');
    await play.told('after', play.a);
    play.passed('after');
    store(play, 'after', play.a);
  },
  'the same account again': async (play) => {
    await play.signIn(play.a, 'acc_first');
    await settle();
    await play.ask('status', play.a, 'GET', '/status');
    await play.ask('keys', play.a, 'GET', '/keys');
    await play.told('after', play.a);
    play.passed('after');
    await play.ask('refresh', play.a, 'POST', '/refresh');
    play.passed('refresh');
    store(play, 'after', play.a);
  },
  'another name and picture': async (play) => {
    const person = play.service.accounts.acc_first;
    await play.ask('no picture', play.a, 'GET', `${ACCOUNT}/avatar`);
    await play.send(play.a, 'PUT', '/api/config/settings', { body: { outboundProxyUrl: play.outside.url } });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    play.outside.pictures.set('/one.png', { status: 200, type: 'image/png; charset=binary', body: png });
    play.outside.pictures.set('/page', { status: 200, type: 'text/html', body: png });
    play.outside.pictures.set('/large', { status: 200, type: 'image/png', body: Buffer.alloc(2 * 1024 * 1024 + 1) });
    play.outside.pictures.set('/empty', { status: 200, type: 'image/png', body: Buffer.alloc(0) });
    for (const [name, url] of [['picture', 'https://pictures.test/one.png'], ['a page instead', 'https://pictures.test/page'], ['too large', 'https://pictures.test/large'], ['empty', 'https://pictures.test/empty'], ['gone', 'https://pictures.test/gone'], ['no https', 'http://pictures.test/one.png'], ['none', null]] as const) {
      Object.assign(person, { avatarUrl: url, firstName: `First ${name}`, lastName: null });
      const before = play.outside.asked.length;
      await play.ask(`${name}: refresh`, play.a, 'POST', '/refresh');
      const reply = await play.ask(`${name}: avatar`, play.a, 'GET', `${ACCOUNT}/avatar`);
      play.note(`${name}: same picture`, reply.text === png.toString('latin1'));
      play.note(`${name}: asked`, play.outside.asked.slice(before));
      play.files(name, play.a, 'openchamber-account-avatars');
    }
    Object.assign(person, { avatarUrl: 'https://pictures.test/one.png' });
    await play.ask('back: refresh', play.a, 'POST', '/refresh');
    // The host of the picture goes past the saved proxy, and nothing answers to its name outside of it.
    await play.again(play.a, play.a.kind, { NO_PROXY: 'pictures.test' });
    for (const [name, url] of [['past the proxy', 'https://pictures.test/page?past'], ['another host still through it', 'https://account.test/v1/picture']] as const) {
      Object.assign(person, { avatarUrl: url });
      const before = play.outside.connected.length;
      await play.ask(`${name}: refresh`, play.a, 'POST', '/refresh');
      play.note(`${name}: asked the proxy for`, [...new Set(play.outside.connected.slice(before))]);
    }
    await play.again(play.a);
    Object.assign(person, { avatarUrl: 'https://pictures.test/one.png' });
    await play.ask('back again: refresh', play.a, 'POST', '/refresh');
    // What a start asks about by itself belongs to this scene.
    await settle(3000);
    await play.ask('avatar of nobody', play.a, 'GET', '/accounts/acc_other/avatar');
    await play.ask('avatar of a bad name', play.a, 'GET', '/accounts/a.b/avatar');
    store(play, 'after', play.a);
  },
  'the service cannot be reached': async (play) => {
    play.service.fail(/GET \/v1\/account/, { status: 503, times: 99 });
    await play.ask('refresh', play.a, 'POST', '/refresh');
    await play.ask('status', play.a, 'GET', '/status');
    play.service.heal();
    await play.ask('back', play.a, 'POST', '/refresh');
    play.service.fail(/GET \/v1\/account/, { status: 200, times: 99, body: { account: { id: 'acc_first' } } });
    await play.ask('half an answer', play.a, 'POST', '/refresh');
    play.service.heal();
    await play.ask('back again', play.a, 'POST', '/refresh');
    await play.told('after', play.a);
  },
  'signed out': async (play) => {
    await play.ask('unknown account', play.a, 'POST', '/accounts/acc_other/sign-out');
    await play.ask('bad name', play.a, 'POST', '/accounts/a.b/sign-out');
    play.service.fail(/DELETE \/v1\/devices\/self/, { status: 503, times: 99 });
    await play.ask('the service is down', play.a, 'POST', `${ACCOUNT}/sign-out`);
    await settle(500);
    store(play, 'the service is down', play.a);
    play.files('the service is down', play.a, 'openchamber-account-avatars');
    await play.told('the service is down', play.a);
    play.service.heal();
    await play.ask('refresh sends it later', play.a, 'POST', '/refresh');
    play.passed('later');
    store(play, 'later', play.a);
    await play.ask('signed out', play.a, 'POST', '/accounts/acc_second/sign-out');
    await settle(500);
    await play.ask('status', play.a, 'GET', '/status');
    await play.ask('keys', play.a, 'GET', '/keys');
    await play.told('signed out', play.a);
    play.passed('signed out');
    store(play, 'signed out', play.a);
  },
  'removed on the website': async (play) => {
    // A picture and the first heartbeat race each other.
    Object.assign(play.service.accounts.acc_first, { avatarUrl: null });
    const first = await play.signIn(play.a, 'acc_first');
    await play.signIn(play.a, 'acc_second');
    await settle();
    await play.drained(play.a);
    play.service.remove(first);
    await play.until('noticed', play.a, '/status', (body) => body.accounts?.length === 1 && body.machine?.relay === 'claimed', 20);
    await settle();
    await play.ask('keys', play.a, 'GET', '/keys');
    await play.told('after', play.a, /^openchamber:account/, true);
    store(play, 'after', play.a);
    play.passed('after');
  },
  'started again': async (play) => {
    await play.again(play.a);
    await play.ask('status', play.a, 'GET', '/status');
    await play.until('keys', play.a, '/keys', (body) => body.accounts?.[0]?.keys !== 'checking', 15);
    store(play, 'after', play.a);
    await play.wait(() => play.service.log.slice(play.seen).some((item) => item.path === '/v1/instances/heartbeat'), 15);
    await settle(1500);
    play.passed('after', (item) => item.path !== '/v1/account');
  },
  'damaged files': async (play) => {
    for (const [name, text] of [['not json', '{"version":1,'], ['another version', '{"version":2,"accounts":[],"pendingRevocations":[]}'], ['no accounts', '{"version":1}'], ['empty', '']] as const) {
      writeFileSync(data(play.a, 'openchamber-account.json'), text, { mode: 0o600 });
      await play.ask(`${name}: status`, play.a, 'GET', '/status');
      await play.ask(`${name}: keys`, play.a, 'GET', '/keys');
    }
    await play.signIn(play.a, 'acc_first', true);
    await settle(1500);
    play.file('a sign-in replaces it', play.a, 'openchamber-account.json');
    await play.keysAre(play.a, 'needs-setup');
    await settle(3000);
    writeFileSync(data(play.a, 'account-keys.json'), '{"version":1,', { mode: 0o600 });
    await play.ask('keys: refresh', play.a, 'POST', '/keys/refresh');
    await play.ask('keys: setup', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('sign-out', play.a, 'POST', `${ACCOUNT}/sign-out`);
    await settle(500);
    store(play, 'after', play.a);
  },
};

const keys: Chain = {
  'first keys': async (play) => {
    await play.signIn(play.a);
    await play.keysAre(play.a, 'needs-setup');
    await play.ask('needs keys', play.a, 'GET', '/keys');
    for (const account of ['acc_other', 'a.b']) { await play.ask(`${account}: setup`, play.a, 'POST', `/accounts/${account}/keys/setup`); await play.ask(`${account}: draft`, play.a, 'GET', `/accounts/${account}/keys/draft`); }
    await play.ask('not ready: new kit', play.a, 'POST', `${ACCOUNT}/keys/new-kit`);
    await play.ask('not ready: invitation', play.a, 'POST', `${ACCOUNT}/keys/invitation`);
    await play.ask('not ready: enrol', play.a, 'POST', `${ACCOUNT}/keys/enrol`, { body: {} });
    await play.ask('no draft', play.a, 'GET', `${ACCOUNT}/keys/draft`);
    await play.ask('no draft: confirm', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: 'AAAA' } });
    const draft = await play.ask('setup', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('setup again', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('draft', play.a, 'GET', `${ACCOUNT}/keys/draft`);
    await play.ask('keys with a draft', play.a, 'GET', '/keys');
    store(play, 'draft', play.a);
    await play.ask('thrown away', play.a, 'DELETE', `${ACCOUNT}/keys/draft`);
    await play.ask('thrown away twice', play.a, 'DELETE', `${ACCOUNT}/keys/draft`);
    // The open channel makes both servers look again, and without keys a look asks for the
    // devices too. It belongs to this step however late the channel opens.
    await play.wait(() => {
      const asked = play.service.log.slice(play.seen).map((item) => `${item.method} ${item.path}`);
      const channel = asked.indexOf('WS /v1/account/channel');
      const look = channel < 0 ? -1 : asked.indexOf('GET /v1/keys', channel);
      return look >= 0 && asked.indexOf('GET /v1/devices', look) >= 0 && asked.filter((item) => item === 'GET /v1/devices').length > 1;
    }, 15);
    await play.told('draft', play.a);
    play.passed('draft');
    const second = await play.ask('a new draft', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    play.note('another kit', draft.body.kit !== second.body.kit);
    for (const [name, check] of [['empty', ''], ['wrong', 'ZZZZ'], ['long', 'x'.repeat(17)], ['number', 5]] as const) await play.ask(`check ${name}`, play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check } });
    await play.ask('check broken', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { raw: '{' });
    play.service.fail(/POST \/v1\/keys\/setup/, { status: 503 });
    await play.ask('the service is down', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: checkOf(second.body.kit) } });
    await play.ask('keys after it', play.a, 'GET', '/keys');
    store(play, 'after it', play.a);
    await play.ask('confirmed', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: checkOf(second.body.kit).toLowerCase() } });
    await settle();
    await synced(play, play.a);
    await play.ask('ready', play.a, 'GET', '/keys');
    await play.ask('setup when ready', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('enrol when ready', play.a, 'POST', `${ACCOUNT}/keys/enrol`, { body: {} });
    await play.ask('sync', play.a, 'GET', '/sync/status');
    store(play, 'ready', play.a);
    await play.told('ready', play.a, /account-keys/);
    play.passed('ready', (item) => !item.path.startsWith('/v1/sync'));
    play.files('ready', play.a, 'account-sync');
  },
  'a phone reads what this computer made': async (play) => {
    const phone = await play.core.phone(play.service);
    play.note('phone', phone.state().keys);
    const started = await phone.runtime.startEnrolment('acc_first');
    const shown = await play.until('the request', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15);
    const id = mine(shown.body)?.pendingEnrolments[0]?.id;
    await play.told('the request', play.a, /account-keys/);
    for (const [name, code] of [['bad', 'abc'], ['wrong', 'AAAA-AAAA-AAAA'], ['good', started.code], ['good without lines', started.code.replaceAll('-', '').toLowerCase()], ['number', 5], ['none', undefined]] as const) await play.ask(`check ${name}`, play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/check`, { body: { code } });
    play.note('the phone shows the same', (await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/check`, { body: { code: started.code } })).body?.check === started.check);
    await play.ask('check of nothing', play.a, 'POST', `${ACCOUNT}/keys/enrolments/nothing/check`, { body: { code: started.code } });
    await play.ask('approve of nothing', play.a, 'POST', `${ACCOUNT}/keys/enrolments/nothing/approve`, { body: { code: started.code } });
    await play.ask('approve wrong', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/approve`, { body: { code: 'AAAA-AAAA-AAAA' } });
    await play.ask('approve', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/approve`, { body: { code: started.code } });
    await phone.runtime.refresh();
    play.note('the phone', { ...phone.state(), devices: phone.state().devices.length });
    await play.ask('keys', play.a, 'GET', '/keys');
    store(play, 'after', play.a);
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
    const again = await play.core.phone(play.service);
    await again.runtime.startEnrolment('acc_first');
    const next = await play.until('another request', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15);
    const other = mine(next.body)?.pendingEnrolments[0]?.id;
    for (let n = 1; n <= 3; n += 1) await play.ask(`three mistakes: ${n}`, play.a, 'POST', `${ACCOUNT}/keys/enrolments/${other}/approve`, { body: { code: 'AAAA-AAAA-AAAA' } });
    await play.ask('a fourth', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${other}/approve`, { body: { code: 'AAAA-AAAA-AAAA' } });
    await again.runtime.startEnrolment('acc_first');
    const last = await play.until('and another', play.a, '/keys', (body) => mine(body)?.pendingEnrolments[0]?.deviceName && mine(body).pendingEnrolments[0].id !== other, 15);
    await play.ask('denied', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(last.body)?.pendingEnrolments[0]?.id}/deny`);
    await play.ask('denied twice', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(last.body)?.pendingEnrolments[0]?.id}/deny`);
    await again.runtime.refresh();
    play.note('the refused phone', again.state());
    play.service.remove(again.id);
    await play.told('after', play.a, /account-keys/);
  },
  'numbers compared on both screens': async (play) => {
    const phone = await play.core.phone(play.service);
    await phone.runtime.startEnrolment('acc_first');
    const shown = await play.until('the request', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15);
    const id = mine(shown.body)?.pendingEnrolments[0]?.id;
    await play.ask('confirm before it starts', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match/confirm`, { body: { code: '123456' } });
    await play.ask('match of nothing', play.a, 'POST', `${ACCOUNT}/keys/enrolments/nothing/match`);
    await play.ask('match', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match`);
    await play.ask('match again', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match`);
    for (let n = 0; n < 20 && !phone.state().enrolment?.match; n += 1) { await phone.runtime.refresh(); await Bun.sleep(500); }
    const choose = await play.until('choices', play.a, '/keys', (body) => mine(body)?.pendingEnrolments[0]?.match?.state === 'choose', 15);
    const choices = mine(choose.body)?.pendingEnrolments[0]?.match?.choices ?? [];
    play.note('three numbers, one of them on the phone', [choices.length, choices.includes(phone.state().enrolment?.match)]);
    await play.ask('bad number', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match/confirm`, { body: { code: '12' } });
    await play.ask('right number', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match/confirm`, { body: { code: phone.state().enrolment?.match ?? '000000' } });
    await phone.runtime.confirmMatchHere('acc_first').catch((error: Error) => play.note('the phone refused', error.message));
    await phone.runtime.refresh();
    play.note('the phone', phone.state().keys);
    await play.told('after', play.a, /account-keys/);
    const wrong = await play.core.phone(play.service);
    await wrong.runtime.startEnrolment('acc_first');
    const next = (await play.until('another request', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    const other = mine(next)?.pendingEnrolments[0]?.id;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${other}/match`);
    for (let n = 0; n < 20 && !wrong.state().enrolment?.match; n += 1) { await wrong.runtime.refresh(); await Bun.sleep(500); }
    const offered = mine((await play.until('', play.a, '/keys', (body) => mine(body)?.pendingEnrolments[0]?.match?.state === 'choose', 15)).body)?.pendingEnrolments[0]?.match?.choices ?? [];
    await play.ask('wrong number', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${other}/match/confirm`, { body: { code: offered.find((item: string) => item !== wrong.state().enrolment?.match) ?? '000000' } });
    await wrong.runtime.refresh();
    play.note('the other phone', wrong.state().enrolmentEnded);
    play.service.remove(wrong.id);
  },
  'an invitation': async (play) => {
    await play.until('', play.a, '/keys', (body) => mine(body)?.pendingEnrolments.length === 0, 20);
    await play.ask('open', play.a, 'POST', `${ACCOUNT}/keys/invitation`);
    await play.drained(play.a);
    await play.ask('open again', play.a, 'POST', `${ACCOUNT}/keys/invitation`);
    await play.ask('close', play.a, 'DELETE', `${ACCOUNT}/keys/invitation`);
    await play.ask('close again', play.a, 'DELETE', `${ACCOUNT}/keys/invitation`);
    const opened = await play.ask('open for a phone', play.a, 'POST', `${ACCOUNT}/keys/invitation`);
    const link = mine(opened.body)?.invitation?.link ?? '';
    const code = /[?&#]c(?:ode)?=([^&]+)/.exec(link)?.[1] ?? link.split(/[^0-9A-Z-]/i).find((part: string) => /^[0-9A-Z]{4}-?[0-9A-Z]{4}-?[0-9A-Z]{4}$/.test(part)) ?? '';
    const phone = await play.core.phone(play.service);
    await phone.runtime.startEnrolment('acc_first', decodeURIComponent(code)).catch((error: Error) => play.note('the phone refused', error.message));
    await play.until('joined', play.a, '/keys', (body) => Boolean(mine(body)?.joined) && mine(body)?.pendingEnrolments.length === 0, 15);
    await phone.runtime.refresh();
    play.note('the phone', phone.state().keys);
    await play.told('after', play.a, /account-keys/);
  },
  'a new kit': async (play) => {
    const made = await play.ask('new kit', play.a, 'POST', `${ACCOUNT}/keys/new-kit`);
    await play.ask('draft', play.a, 'GET', `${ACCOUNT}/keys/draft`);
    await play.ask('setup beside it', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('wrong check', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: 'ZZZZ' } });
    await play.ask('confirmed', play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: checkOf(made.body.kit ?? '') } });
    await settle();
    await play.ask('keys', play.a, 'GET', '/keys');
    store(play, 'after', play.a);
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
    play.note('heads', play.service.keysOf('acc_first').heads.map((head) => { const { at, keyCommit, keyringDigest, prev, ...rest } = JSON.parse(Buffer.from(head.bytes, 'base64url').toString()); return rest; }));
  },
  'a device is taken away': async (play) => {
    const phone = await play.core.phone(play.service);
    const code = (await phone.runtime.startEnrolment('acc_first')).code;
    const shown = (await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(shown)?.pendingEnrolments[0]?.id}/approve`, { body: { code } });
    const before = play.service.keysOf('acc_first').generation;
    play.passed('before');
    await play.drained(play.a);
    play.service.remove(phone.id);
    await play.wait(() => play.service.keysOf('acc_first').generation > before, 20);
    await settle();
    await play.ask('keys', play.a, 'GET', '/keys');
    await play.told('after', play.a, /account-keys/);
    play.passed('after', (item) => item.path.startsWith('/v1/keys'));
    store(play, 'after', play.a);
  },
  'restored with the kit': async (play) => {
    const kit = (await play.send(play.a, 'POST', `${ACCOUNT}/keys/new-kit`)).body.kit as string ?? '';
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/draft/confirm`, { body: { check: checkOf(kit) } });
    await play.signIn(play.b);
    await play.keysAre(play.b, 'needs-enrolment');
    await play.ask('needs to join', play.b, 'GET', '/keys');
    await play.ask('setup there', play.b, 'POST', `${ACCOUNT}/keys/setup`);
    for (const [name, body] of [['nothing', {}], ['nonsense', { kit: 'nonsense' }], ['long', { kit: 'x'.repeat(129) }], ['another kit', { kit: `${kit.slice(0, -1)}${kit.endsWith('0') ? '1' : '0'}` }]] as const) await play.ask(name, play.b, 'POST', `${ACCOUNT}/keys/restore`, { body });
    play.service.fail(/POST \/v1\/keys\/recovery\/open/, { status: 503 });
    await play.ask('the service is down', play.b, 'POST', `${ACCOUNT}/keys/restore`, { body: { kit } });
    await play.ask('restored', play.b, 'POST', `${ACCOUNT}/keys/restore`, { body: { kit: kit.toLowerCase() } });
    await play.ask('restored twice', play.b, 'POST', `${ACCOUNT}/keys/restore`, { body: { kit } });
    await settle();
    await play.ask('keys', play.b, 'GET', '/keys');
    await play.until('the first computer sees it', play.a, '/keys', (body) => mine(body)?.devices.length >= 2, 15);
    store(play, 'after', play.b);
    await play.told('after', play.b, /account-keys/);
    play.passed('after', (item) => item.path.startsWith('/v1/keys'));
  },
  'joined again': async (play) => {
    // What stays after the sign-out depends on how far sync had come before the keys went.
    await synced(play, play.b);
    await play.ask('rejoin', play.b, 'POST', `${ACCOUNT}/keys/rejoin`);
    await play.ask('keys', play.b, 'GET', '/keys');
    store(play, 'after', play.b);
    await play.ask('sign out', play.b, 'POST', `${ACCOUNT}/sign-out`);
    const kept = path.join(play.b.server.dir, 'data/account-sync');
    await play.wait(() => !readdirSync(kept, { recursive: true }).some((name) => String(name).endsWith('state.json')));
    await settle();
    store(play, 'signed out', play.b);
    play.files('signed out', play.b, 'account-sync');
    await play.told('after', play.b, /account-keys/);
  },
  'another computer asks to join': async (play) => {
    await play.signIn(play.b);
    await play.keysAre(play.b, 'needs-enrolment');
    const waits = async () => {
      const shown = await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 20);
      return mine(shown.body)?.pendingEnrolments[0]?.id as string;
    };
    await play.ask('numbers seen before it asks', play.b, 'POST', `${ACCOUNT}/keys/enrol/match-seen`);
    await play.ask('a bad kind', play.b, 'POST', `${ACCOUNT}/keys/enrol`, { body: { code: 5 } });
    const first = await play.ask('asks', play.b, 'POST', `${ACCOUNT}/keys/enrol`, { body: {} });
    play.note('a code', typeof first.body?.code);
    await play.ask('keys while it waits', play.b, 'GET', '/keys');
    await waits();
    await play.ask('takes it back', play.b, 'DELETE', `${ACCOUNT}/keys/enrol`);
    await play.ask('takes it back twice', play.b, 'DELETE', `${ACCOUNT}/keys/enrol`);
    await play.until('', play.a, '/keys', (body) => mine(body)?.pendingEnrolments.length === 0, 20);
    await play.ask('asks again', play.b, 'POST', `${ACCOUNT}/keys/enrol`, { body: {} });
    const id = await waits();
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match`);
    const number = mine((await play.until('the number there', play.b, '/keys', (body) => Boolean(mine(body)?.enrolment?.match), 20)).body)?.enrolment?.match;
    await play.ask('numbers seen', play.b, 'POST', `${ACCOUNT}/keys/enrol/match-seen`);
    await play.until('', play.a, '/keys', (body) => mine(body)?.pendingEnrolments[0]?.match?.state === 'choose', 20);
    await play.ask('the number', play.a, 'POST', `${ACCOUNT}/keys/enrolments/${id}/match/confirm`, { body: { code: number ?? '000000' } });
    await play.keysAre(play.b, 'ready');
    await play.ask('numbers seen afterwards', play.b, 'POST', `${ACCOUNT}/keys/enrol/match-seen`);
    store(play, 'after', play.b);
    await play.send(play.b, 'POST', `${ACCOUNT}/sign-out`);
    await settle();
  },
  'the account storage was reset': async (play) => {
    const before = play.service.keysOf('acc_first');
    Object.assign(before, { incarnation: '', generation: 0, heads: [], keyring: '', wraps: new Map(), recovery: { box: '', wrap: '', hash: '' }, revocations: new Set(), enrolments: [], spaces: new Map(), blobs: new Map() });
    await play.ask('refresh', play.a, 'POST', '/keys/refresh');
    await play.ask('setup', play.a, 'POST', `${ACCOUNT}/keys/setup`);
    await play.ask('thrown away', play.a, 'DELETE', `${ACCOUNT}/keys/draft`);
    await play.ask('rejoin', play.a, 'POST', `${ACCOUNT}/keys/rejoin`);
    await play.setUp(play.a);
    await settle();
    await play.ask('a new storage', play.a, 'GET', '/keys');
    await synced(play, play.a);
    await play.ask('sync', play.a, 'GET', '/sync/status');
    store(play, 'after', play.a);
    await play.told('after', play.a, /account-keys/);
  },
};

const snippets = (at: Machine) => path.join(at.server.dir, 'home/.config/opencode/snippet');
const seed = (at: Machine, files: { [name: string]: string }) => { for (const [name, text] of Object.entries(files)) { const file = path.join(at.server.dir, 'home/.config/opencode', name); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); } };
const synced = (play: Play, at: Machine, seconds = 30) => play.until('', at, '/sync/status', (body) => body.configured && body.status.state === 'idle' && Object.values(body.status.namespaces).every((item: any) => item.lastSyncedAt !== null || ['disabled', 'retired', 'needs-choice', 'blocked-by-policy'].includes(item.state)), seconds);
// A pass that happens to run at this moment is chance, so the look waits for its end.
const board = async (play: Play, step: string, at: Machine) => {
  await play.until('', at, '/sync/status', (body) => !body.configured || body.status.state !== 'syncing' && Object.values(body.status.namespaces).every((item: any) => item.state !== 'syncing'), 20);
  return play.ask(step, at, 'GET', '/sync/status');
};
const held = async (play: Play, step: string, phone: Phone, named = true) => {
  const out: { [name: string]: any } = {};
  for (const name of [...play.service.keysOf('acc_first').spaces.keys()].sort()) out[name] = (await play.core.items(play.service, phone, name)).map((item: any) =>
    // The list that guards a change of keys names every object by a random looking id.
    (item?.body?.objects ? { ...item, body: { ...item.body, objects: Object.values(item.body.objects).map(([q]: any) => q).sort() } } : item));
  // After a change of keys both computers write everything anew, and the faster one signs.
  if (!named) for (const item of Object.values(out).flat()) if (item && typeof item === 'object') delete item.device;
  play.note(`${step}: what the account holds`, out);
};
let member: Phone | null = null;

const sync: Chain = {
  'before there are keys': async (play) => {
    await play.signIn(play.a);
    await play.keysAre(play.a, 'needs-setup');
    await board(play, 'status', play.a);
    for (const [method, target, body] of all.filter(([, target]) => target.startsWith('/sync'))) await play.ask(`${method} ${target}`, play.a, method, target, { body: method === 'GET' ? undefined : body });
    await play.ask('sign-ins', play.a, 'GET', '/sign-ins');
    play.file('kinds', play.a, 'account-sync/kinds.json');
    play.file('devices', play.a, 'account-sync/devices.json');
  },
  'the first computer': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/long.md': 'A long line of text that repeats.\n'.repeat(900), 'commands/review.md': '---\ndescription: Review\n---\nReview this\n', 'agents/helper.md': '---\ndescription: Helps\nmode: subagent\n---\nHelp\n',
      'skills/one/SKILL.md': '---\nname: one\ndescription: First skill\n---\nDo it\n' });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    play.a.code.add('invented-login', { type: 'oauth', methodID: 'x', access: 'invented-access', refresh: 'invented-refresh', expires: 1 }, 'Login');
    await play.send(play.a, 'PUT', '/api/config/settings', { body: { themeVariant: 'dark', showReasoningTraces: true } });
    await play.setUp(play.a);
    await synced(play, play.a);
    await board(play, 'status', play.a);
    member = await play.core.phone(play.service);
    const code = (await member.runtime.startEnrolment('acc_first')).code;
    const shown = (await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(shown)?.pendingEnrolments[0]?.id}/approve`, { body: { code } });
    await member.runtime.refresh();
    await held(play, 'after', member);
    play.passed('after', (item) => item.path.startsWith('/v1/sync') && item.method === 'GET');
    play.files('after', play.a, 'account-sync');
    play.file('devices', play.a, 'account-sync/devices.json');
    await play.told('after', play.a, /account-sync-changed/);
  },
  'the second computer reads it': async (play) => {
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    await board(play, 'status', play.b);
    const read = (name: string) => { try { return readFileSync(path.join(play.b.server.dir, 'home/.config/opencode', name), 'utf8'); } catch { return '<missing>'; } };
    play.note('files', Object.fromEntries(['snippet/hello.md', 'snippet/long.md', 'commands/review.md', 'agents/helper.md', 'skills/one/SKILL.md'].map((name) => [name, read(name).slice(0, 80)])));
    play.note('provider keys', play.b.code.list.map(({ integrationID, label, active, value }) => ({ integrationID, label, active, value })));
    play.file('devices', play.b, 'account-sync/devices.json');
    await play.ask('sign-ins', play.b, 'GET', '/sign-ins');
    await held(play, 'after', member as Phone);
  },
  'a change goes across': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello again\n' });
    await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.wait(() => { try { return readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8') === 'Hello again\n'; } catch { return false; } }, 20);
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    rmSync(path.join(snippets(play.a), 'long.md'));
    await play.ask('now after a delete', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('deleted there', await Bun.file(path.join(snippets(play.b), 'long.md')).exists());
    await play.ask('everything', play.a, 'POST', '/sync/now');
    await play.ask('unknown kind', play.a, 'POST', '/sync/now', { body: { namespace: 'nothing' } });
    await play.ask('bad body', play.a, 'POST', '/sync/now', { body: { namespace: 5 } });
    await held(play, 'after', member as Phone);
  },
  'changes travel by themselves': async (play) => {
    const arrives = (at: Machine, name: string, text: string, seconds = 30) => play.wait(() => { try { return readFileSync(path.join(snippets(at), name), 'utf8') === text; } catch { return false; } }, seconds);
    await play.drained(play.a);
    await play.drained(play.b);
    seed(play.a, { 'snippet/alone.md': 'Nobody pressed anything\n' });
    play.note('a new file arrives', await arrives(play.b, 'alone.md', 'Nobody pressed anything\n'));
    seed(play.b, { 'snippet/alone.md': 'And back\n' });
    play.note('its change comes back', await arrives(play.a, 'alone.md', 'And back\n'));
    rmSync(path.join(snippets(play.a), 'alone.md'));
    play.note('its end arrives', await play.wait(() => !existsSync(path.join(snippets(play.b), 'alone.md')), 30));
    play.service.fail(/PUT \/v1\/sync\/snippets/, { status: 503, times: 2 });
    seed(play.a, { 'snippet/later.md': 'After two errors\n' });
    play.note('it is sent again after errors', await arrives(play.b, 'later.md', 'After two errors\n', 45));
    play.service.heal();
    play.a.code.add('invented-alone', { type: 'key', key: 'invented-key-alone' });
    play.a.server.stub.send([{ type: 'credential.updated', data: {} }, { type: 'integration.updated', data: {} }]);
    play.note('a provider key arrives', await play.wait(() => play.b.code.list.some((item) => item.integrationID === 'invented-alone'), 30));
    await settle(3000);
    await play.told('after', play.a, /account-sync-changed/);
    await play.told('after', play.b, /account-sync-changed/);
  },
  'both changed the same': async (play) => {
    await play.ask('pause there', play.b, 'PUT', '/sync/kinds', { body: { snippets: false } });
    seed(play.a, { 'snippet/hello.md': 'From the first\n' });
    seed(play.b, { 'snippet/hello.md': 'From the second\n' });
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('go on there', play.b, 'PUT', '/sync/kinds', { body: { snippets: true } });
    play.file('kinds', play.b, 'account-sync/kinds.json');
    const found = await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    const key = found.body?.status?.namespaces?.snippets?.conflicts?.[0]?.key ?? 'global/hello.md';
    const shown = await play.ask('conflict', play.b, 'GET', `/sync/conflict?namespace=snippets&key=${encodeURIComponent(key)}`);
    await play.ask('conflict of nothing', play.b, 'GET', '/sync/conflict?namespace=snippets&key=nothing');
    await play.ask('conflict without a name', play.b, 'GET', '/sync/conflict');
    await play.ask('conflict of secrets', play.b, 'GET', '/sync/conflict?namespace=secrets&key=x');
    await play.ask('resolve with another token', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: 'other' } });
    await play.ask('resolve without a body', play.b, 'POST', '/sync/resolve', { body: {} });
    await play.ask('resolved', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: shown.body?.token ?? '' } });
    await play.ask('resolved twice', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: shown.body?.token ?? '' } });
    await synced(play, play.b);
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('both now', [readFileSync(path.join(snippets(play.a), 'hello.md'), 'utf8'), readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8')]);
    await board(play, 'status', play.b);
  },
  'a provider key changes': async (play) => {
    const at = play.b.code.list.find((item) => item.integrationID === 'invented-provider');
    if (at) at.value = { type: 'key', key: 'invented-provider-key-two' };
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await play.ask('now here', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    play.note('here', play.a.code.list.map(({ integrationID, active, value }) => ({ integrationID, active, value })));
    await play.ask('secrets off', play.a, 'PUT', '/sync/kinds', { body: { secrets: false } });
    play.a.code.add('invented-other', { type: 'key', key: 'invented-other-key' });
    await play.ask('now while off', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await held(play, 'while off', member as Phone);
    await play.ask('secrets on', play.a, 'PUT', '/sync/kinds', { body: { secrets: true } });
    await play.ask('now while on', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await held(play, 'while on', member as Phone);
  },
  'many deletes wait for a yes': async (play) => {
    seed(play.a, Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`snippet/many-${n}.md`, `Number ${n}\n`])));
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    for (let n = 0; n < 20; n += 1) rmSync(path.join(snippets(play.a), `many-${n}.md`));
    const asked = await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    const token = asked.body?.status?.namespaces?.snippets?.pendingDeletes?.token ?? '';
    await play.ask('a wrong yes', play.a, 'POST', '/sync/confirm-deletes', { body: { namespace: 'snippets', token: 'other' } });
    await play.ask('no body', play.a, 'POST', '/sync/confirm-deletes', { body: {} });
    await play.ask('yes', play.a, 'POST', '/sync/confirm-deletes', { body: { namespace: 'snippets', token } });
    await play.ask('now again', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await board(play, 'status', play.a);
  },
  'a kind leaves the account': async (play) => {
    for (const [name, body] of [['no body', {}], ['unknown', { namespace: 'nothing', retired: true }], ['commands', { namespace: 'commands', retired: true }], ['commands again', { namespace: 'commands', retired: true }]] as const) await play.ask(name, play.a, 'POST', '/sync/retire', { body });
    await play.ask('now', play.a, 'POST', '/sync/now');
    await play.ask('now there', play.b, 'POST', '/sync/now');
    await play.ask('off as well', play.a, 'PUT', '/sync/kinds', { body: { commands: false } });
    await play.ask('back', play.a, 'POST', '/sync/retire', { body: { namespace: 'commands', retired: false } });
    await play.ask('now after it', play.a, 'POST', '/sync/now');
    play.file('kinds', play.a, 'account-sync/kinds.json');
    play.service.fail(/PUT \/v1\/sync/, { status: 503, times: 9 });
    await play.ask('the service is down', play.a, 'POST', '/sync/retire', { body: { namespace: 'agents', retired: true } });
    play.service.heal();
    await held(play, 'after', member as Phone);
  },
  'bodies': async (play) => {
    for (const [name, options] of [['a list', { raw: '[]' }], ['broken', { raw: '{' }], ['text', { raw: 'x', headers: { 'content-type': 'text/plain' } }], ['not yes or no', { body: { snippets: 'yes' } }], ['empty', { body: {} }], ['a new name', { body: { invented: false } }], ['nothing', { raw: '' }]] as const) await play.ask(`kinds: ${name}`, play.a, 'PUT', '/sync/kinds', options);
    for (const body of [{}, { choice: 'both' }, { choice: 'account' }, { choice: 'local' }]) await play.ask(`first sync ${JSON.stringify(body)}`, play.a, 'POST', '/sync/first-sync', { body });
    for (const body of [{}, { key: 'x', token: 'y', local: 'z' }, { key: 'x', token: 'y', local: 'z', text: 'w' }]) await play.ask(`plan ${JSON.stringify(body)}`, play.a, 'POST', '/sync/plan-resolve', { body });
    await play.ask('a megabyte', play.a, 'PUT', '/sync/kinds', { body: { snippets: true, [`x${'y'.repeat(1_100_000)}`]: true } });
    await synced(play, play.a);
    await board(play, 'status', play.a);
  },
  'export': async (play) => {
    for (const [name, body] of [['without secrets', { includeSecrets: false }], ['with secrets', { includeSecrets: true }], ['as it is', undefined], ['bad', { includeSecrets: 'yes' }]] as const) {
      const reply = await play.ask(name, play.a, 'POST', '/sync/export', { body });
      if (reply.status !== 200) continue;
      const tar = Buffer.from(Bun.gunzipSync(Buffer.from(reply.text, 'latin1')));
      const files: { [name: string]: string } = {};
      for (let at = 0; at + 512 <= tar.length && tar[at];) { const field = (from: number, size: number) => tar.toString('utf8', at + from, at + from + size).replace(/\0.*$/s, ''); const size = Number.parseInt(field(124, 12), 8); files[`${field(345, 155) ? `${field(345, 155)}/` : ''}${field(0, 100)}`] = `${field(100, 8)} ${tar.toString('utf8', at + 512, at + 512 + Math.min(size, 3000))}`; at += 512 + Math.ceil(size / 512) * 512; }
      play.note(`${name}: files`, files);
    }
    play.service.fail(/GET \/v1\/sync/, { status: 503, times: 99 });
    await play.ask('the service is down', play.a, 'POST', '/sync/export', { body: {} });
    play.service.heal();
  },
  'the service fails in the middle': async (play) => {
    for (const [name, match, fault] of [['offline', /GET \/v1\/sync\/snippets/, { status: 503, times: 99 }], ['too often', /\/v1\/sync\/snippets/, { status: 429, times: 99, body: { error: 'rate_limited', retryAfter: 1 } }], ['not a member', /\/v1\/sync\/snippets/, { status: 403, times: 99, body: { error: 'not_enrolled' } }],
      ['nonsense', /GET \/v1\/sync\/snippets/, { status: 200, times: 99, body: { version: 'x' } }], ['no room', /PUT \/v1\/sync\/snippets/, { status: 413, times: 99, body: { error: 'quota_exceeded', used: 10, limit: 5 } }]] as const) {
      seed(play.a, { 'snippet/trouble.md': `${name}\n` });
      play.service.fail(match, fault);
      await play.ask(name, play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
      play.service.heal();
      await play.ask(`${name}: after`, play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    }
  },
  'a device is taken away while data is there': async (play) => {
    const before = play.service.keysOf('acc_first').generation;
    const extra = await play.core.phone(play.service);
    const code = (await extra.runtime.startEnrolment('acc_first')).code;
    const shown = (await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(shown)?.pendingEnrolments[0]?.id}/approve`, { body: { code } });
    const changed = play.service.log.length;
    play.service.remove(extra.id);
    await play.wait(() => play.service.keysOf('acc_first').generation > before, 25);
    // The next pass writes everything anew with the new keys, once the computer has read them. No server
    // starts that pass by itself, and a text changed before it would travel in the same write.
    const anew = () => play.service.log.slice(changed).some((item) => item.method === 'PUT' && item.path.startsWith('/v1/sync/snippets') && item.status === 200);
    for (let i = 0; i < 20 && !anew(); i++) { await play.send(play.a, 'POST', '/sync/now'); if (!anew()) await settle(500); }
    seed(play.a, { 'snippet/hello.md': 'After the change of keys\n' });
    await play.ask('now', play.a, 'POST', '/sync/now');
    await play.ask('now there', play.b, 'POST', '/sync/now');
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    await (member as Phone).runtime.refresh();
    await held(play, 'after', member as Phone, false);
  },
  'started again': async (play) => {
    await play.again(play.a);
    await synced(play, play.a);
    await play.ask('keys', play.a, 'GET', '/keys');
    await board(play, 'status', play.a);
    play.file('kinds', play.a, 'account-sync/kinds.json');
  },
  'signed out': async (play) => {
    await play.ask('sign out', play.b, 'POST', `${ACCOUNT}/sign-out`);
    await settle();
    await board(play, 'status', play.b);
    play.files('signed out', play.b, 'account-sync');
    play.file('devices', play.b, 'account-sync/devices.json');
    play.note('files stay', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
  },
};

const machines: Chain = {
  'two computers of one person': async (play) => {
    const a = await play.signIn(play.a);
    const b = await play.signIn(play.b);
    await play.setUp(play.a);
    await play.join(play.b, play.a);
    await play.wait(() => Boolean(play.service.beat(a)?.endpoints && play.service.beat(b)), 20);
    await settle(3000);
    await play.ask('machines', play.a, 'GET', `${ACCOUNT}/machines`);
    await play.ask('machines there', play.b, 'GET', `${ACCOUNT}/machines`);
    await play.ask('machines of nobody', play.a, 'GET', '/accounts/acc_other/machines');
    await play.ask('machines of a bad name', play.a, 'GET', '/accounts/a.b/machines');
    play.note('beats', [play.service.beat(a), play.service.beat(b)]);
    play.passed('after', (item) => /instances|devices|push/.test(item.path));
    store(play, 'after', play.a);
    for (const fault of [{ status: 503 }, { status: 500 }, { status: 200, text: 'x' }, { status: 403 }]) {
      play.service.fail(/GET \/v1\/instances/, fault);
      await play.ask(`machines: ${JSON.stringify(fault)}`, play.a, 'GET', `${ACCOUNT}/machines`);
      play.service.heal();
    }
  },
  'a way to the other one': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0];
    const body = { instanceId: other?.machine?.instanceId ?? 'inst_0000', machineDeviceId: other?.deviceId ?? 'x' };
    await play.ask('grant', play.a, 'POST', `${ACCOUNT}/connect-grant`, { body });
    const phone = await client(play, play.a, { label: 'Phone' });
    await play.ask('grant for a phone', play.a, 'POST', `${ACCOUNT}/connect-grant`, { body, who: phone });
    // A page that signed in with the account, which the stand signs with the key of the server itself.
    const epoch = play.service.keysOf('acc_first').epoch;
    for (const [name, claims] of [['the page of the account', {}], ['a page of another account', { accountId: 'acc_second' }], ['an old page', { accessEpoch: epoch - 1 }], ['a removed browser', { browserDeviceId: 'device-invented-9999' }]] as const) {
      const cookie = play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: other?.deviceId ?? 'x', ...claims });
      const granted = await play.ask(`grant for ${name}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body, who: 'none', headers: { cookie } });
      if (!Object.keys(claims).length) play.note('what came with it', Object.keys(granted.body ?? {}).sort());
      if (!Object.keys(claims).length) for (const [what, target] of [['unknown computer', { ...body, instanceId: 'inst_9999' }], ['unknown device', { ...body, machineDeviceId: 'device-invented-9999' }]] as const) await play.ask(`grant to an ${what}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body: target, who: 'none', headers: { cookie } });
    }
    for (const wrong of [{}, { instanceId: 'a b', machineDeviceId: 'x' }, { ...body, machineDeviceId: 'device-invented-9999' }, { ...body, instanceId: 'inst_9999' }]) await play.ask(`grant ${JSON.stringify(Object.keys(wrong))} ${(wrong as any).instanceId === body.instanceId}`, play.a, 'POST', `${ACCOUNT}/connect-grant`, { body: wrong });
    play.passed('grant', (item) => /grant/.test(item.path));
  },
  // Nobody hears "later": the request is kept until the service has said who the browser is.
  'a page while its browser is asked about': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.deviceId ?? 'x';
    const epoch = play.service.keysOf('acc_first').epoch;
    const page = async (name: string, device: string, least: number, most: number) => {
      const headers = { cookie: play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: device }) };
      const from = Date.now();
      await Promise.all(([['session', 'GET', '/auth/session', undefined], ['settings', 'PUT', '/api/config/settings', { showReasoningTraces: true }], ['status', 'GET', '/status', undefined], ['key', 'POST', '/auth/url-token', {}]] as const).map(async ([what, method, target, body]) => {
        const reply = await play.send(play.a, method, target, { who: 'none', headers, ...(body ? { body } : {}) });
        const took = Date.now() - from;
        return [`${name}: ${what}`, { status: reply.status, headers: reply.headers, ended: reply.body?.accountLogin?.ended ?? null, waited: took >= least && took <= most ? 'for the answer' : `${took} ms` }] as const;
      })).then((list) => { for (const [step, value] of list) play.note(step, value); });
    };
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 1500, times: 1 });
    await page('an unknown browser, a slow service', 'device-invented-1111', 1000, 9000);
    play.service.heal();
    play.service.fail(/GET \/v1\/keys/, { status: 503, times: 99 });
    await page('the service refuses', 'device-invented-2222', 0, 1500);
    play.service.heal();
    await Bun.sleep(500);
    await page('the service is back', 'device-invented-2222', 0, 5000);
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 40_000, times: 99 });
    const late = page('the service hangs', 'device-invented-3333', 19_000, 55_000);
    await Bun.sleep(500);
    const from = Date.now();
    await play.ask('the owner meanwhile', play.a, 'GET', '/status');
    play.note('the owner waited', Date.now() - from > 2000);
    await late;
    play.service.heal();
    play.service.fail(/GET \/v1\/keys/, { status: 0, delay: 1500, times: 2 });
    await play.again(play.a);
    // A body that is still on its way while the answer is awaited, and far too much of it to keep.
    const large = play.ask('a large body meanwhile', play.a, 'PUT', '/api/config/settings', { who: 'none', raw: JSON.stringify({ showReasoningTraces: true, notes: 'x'.repeat(700_000) }), headers: { cookie: play.session(play.a, { accountId: 'acc_first', accessEpoch: epoch, browserDeviceId: other }) } });
    await page('a known browser after a restart', other, 0, 25_000);
    await large;
    play.service.heal();
  },
  'waking': async (play) => {
    const other = (play.read(play.b, 'openchamber-account.json')?.accounts ?? [])[0]?.machine?.instanceId ?? 'inst_0000';
    const wake = (name: string, body: any) => play.ask(name, play.a, 'POST', '/wake', { body });
    await wake('the other one', { instanceId: other });
    await wake('unknown', { instanceId: 'inst_9999' });
    await wake('bad name', { instanceId: 'a b' });
    await wake('nothing', {});
    await play.ask('broken', play.a, 'POST', '/wake', { raw: '{' });
    for (const status of [429, 503, 500, 404, 401]) { play.service.fail(/POST \/v1\/instances\/.*\/wake/, { status }); await wake(`the service says ${status}`, { instanceId: other }); play.service.heal(); }
    await play.ask('status', play.a, 'GET', '/status');
    play.passed('waking', (item) => /wake/.test(item.path));
    await play.told('after', play.a, /account\.changed/);
  },
};

// The same disk under the other server: nobody signs in, makes keys or sends everything again.
const moved: Chain = {
  'made by one server, opened by the other': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/stays.md': 'This stays\n' });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    await play.signIn(play.a);
    await play.signIn(play.b);
    await play.setUp(play.a);
    await synced(play, play.a);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    await play.ask('b', play.b, 'GET', '/sync/status');
    const own = play.read(play.a, 'openchamber-account.json')?.accounts?.[0];
    play.passed('before');
    const [first, second] = [play.a.kind, play.b.kind];
    await play.again(play.a, second);
    await synced(play, play.a);
    await play.ask('status', play.a, 'GET', '/status');
    await play.ask('keys', play.a, 'GET', '/keys');
    await board(play, 'sync', play.a);
    play.note('the same sign-in', [own?.token, own?.deviceId].every((value, i) => value === [play.read(play.a, 'openchamber-account.json')?.accounts?.[0]?.token, play.read(play.a, 'openchamber-account.json')?.accounts?.[0]?.deviceId][i]));
    play.passed('first look', (item) => item.method !== 'GET' && !/heartbeat|claim/.test(item.path));
    seed(play.a, { 'snippet/hello.md': 'Changed after the move\n' });
    await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    await play.again(play.a, first);
    await synced(play, play.a);
    await play.ask('keys back', play.a, 'GET', '/keys');
    await board(play, 'sync back', play.a);
    seed(play.a, { 'snippet/hello.md': 'Changed after moving back\n' });
    await play.ask('now back', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there again', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('there again', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    play.note('keys there', play.b.code.list.map(({ integrationID, value }) => ({ integrationID, value })));
  },
};

// The kinds that are not files of OpenCode. Everything is made on one computer through its own pages,
// waited for on the other one, changed there and waited for back.
const PROJECT = `path_${Buffer.from('/p/project').toString('base64url')}`;
const CONTEXT = `/api/project-context/${PROJECT}`;
const MEMORY = `/api/agent-memory?scope=global&projectId=${PROJECT}`;
const TASKS = `/api/projects/${PROJECT}/scheduled-tasks`;
const home = (at: Machine, name: string) => path.join(at.server.dir, 'home', name);
const put = (file: string, text: string) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
const text = (file: string) => { try { return readFileSync(file, 'utf8'); } catch { return '<missing>'; } };
const repository = (at: Machine) => { for (const line of [['init', '-q', '-b', 'main'], ['remote', 'add', 'origin', 'https://github.com/invented/app.git']]) execFileSync('git', line, { cwd: path.join(at.server.dir, 'project') }); };
const task = (id: string, name: string, more: any = {}) => ({ task: { id, name, enabled: true, schedule: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC' }, execution: { prompt: `Do ${name} <now> & here`, providerID: 'stub', modelID: 'alpha' }, ...more } });
const now = async (play: Play, name: string, ...order: Machine[]) => { for (const at of order) await play.send(at, 'POST', '/sync/now', { body: { namespace: name } }); };
// What a page shows once the change is there. The step keeps the last answer, also when it never came.
const comes = async (play: Play, step: string, at: Machine, target: string, part: string) => play.until(step, at, target, (_, reply) => reply.text.includes(part), 25);

const kinds: Chain = {
  'two computers with one project': async (play) => {
    repository(play.a); repository(play.b);
    // A project is recognized at the start of a server or when the list of projects changes.
    for (const at of [play.a, play.b]) { await play.again(at); await play.send(at, 'PUT', '/api/config/settings', { body: { agentMemoryToolEnabled: true } }); }
    await play.ask('recognized', play.a, 'GET', `/api/projects/${PROJECT}/identity`);
    await play.signIn(play.a);
    await play.setUp(play.a);
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.a);
    await synced(play, play.b);
    await board(play, 'status', play.b);
  },
  'notes, todos and plans': async (play) => {
    const made = await play.ask('a note', play.a, 'POST', `${CONTEXT}/notes`, { body: { body: 'First <note> & more' } });
    await play.ask('a todo', play.a, 'POST', `${CONTEXT}/todos`, { body: { id: 'one', text: 'A todo' } });
    const plan = await play.ask('a plan', play.a, 'POST', `${CONTEXT}/plans`, { body: { title: 'A plan', body: 'Step one' } });
    for (const name of ['notes', 'todos', 'plans']) await now(play, name, play.a, play.b);
    await comes(play, 'there', play.b, CONTEXT, 'A plan');
    await play.ask('the plan there', play.b, 'GET', `${CONTEXT}/plans/${plan.body.plan?.id}`);
    await play.ask('the note changes there', play.b, 'PATCH', `${CONTEXT}/notes/${made.body.note?.id}`, { body: { body: 'Changed there' } });
    await play.ask('the todo is done there', play.b, 'PATCH', `${CONTEXT}/todos/one`, { body: { completed: true } });
    await play.ask('the plan changes there', play.b, 'PUT', `${CONTEXT}/plans/${plan.body.plan?.id}`, { body: { raw: '# Renamed there\n\nStep two' } });
    for (const name of ['notes', 'todos', 'plans']) await now(play, name, play.b, play.a);
    await comes(play, 'back here', play.a, CONTEXT, 'Renamed there');
    await play.ask('the note goes', play.a, 'DELETE', `${CONTEXT}/notes/${made.body.note?.id}`);
    await play.ask('the plan goes', play.a, 'DELETE', `${CONTEXT}/plans/${plan.body.plan?.id}`);
    for (const name of ['notes', 'plans']) await now(play, name, play.a, play.b);
    await play.ask('after the end', play.b, 'GET', CONTEXT);
  },
  'a plan changed on both sides': async (play) => {
    const made = (await play.send(play.a, 'POST', `${CONTEXT}/plans`, { body: { title: 'Shared', body: 'Top\n\nMiddle\n\nEnd' } })).body.plan?.id as string;
    const write = (at: Machine, text: string) => play.send(at, 'PUT', `${CONTEXT}/plans/${made}`, { body: { raw: `# Shared\n\n${text}` } });
    const pause = (on: boolean) => play.send(play.b, 'PUT', '/sync/kinds', { body: { plans: on } });
    const apart = async (here: string, there: string) => {
      await pause(false);
      await write(play.a, here); await write(play.b, there);
      await now(play, 'plans', play.a);
      await pause(true);
      const body = (await play.send(play.b, 'POST', '/sync/now', { body: { namespace: 'plans' } })).body;
      return body?.status?.namespaces?.plans?.conflicts?.[0]?.key as string ?? 'nothing';
    };
    await now(play, 'plans', play.a, play.b);
    await comes(play, '', play.b, CONTEXT, 'Shared');
    await apart('Top here\n\nMiddle\n\nEnd', 'Top\n\nMiddle\n\nEnd there');
    await now(play, 'plans', play.a);
    for (const at of [play.a, play.b]) await comes(play, `different places: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'End there');
    const key = encodeURIComponent(await apart('Top here\n\nMiddle of one\n\nEnd there', 'Top here\n\nMiddle of two\n\nEnd there'));
    await play.until('the same place', play.b, '/sync/status', (body) => body.status.namespaces.plans.state === 'conflict' && Object.values(body.status.namespaces).every((item: any) => item.state !== 'syncing'), 20);
    const shown = await play.ask('conflict', play.b, 'GET', `/sync/conflict?namespace=plans&key=${key}`);
    const plan = await play.ask('pieces', play.b, 'GET', `/sync/plan-conflict?key=${key}`);
    const answer = { key: decodeURIComponent(key), token: plan.body?.token ?? '', local: plan.body?.local ?? '', text: '# Shared\n\nTop here\n\nMiddle of both\n\nEnd there' };
    await play.ask('with another token', play.b, 'POST', '/sync/plan-resolve', { body: { ...answer, token: 'other' } });
    await play.ask('with another text before', play.b, 'POST', '/sync/plan-resolve', { body: { ...answer, local: 'other' } });
    await play.ask('resolved', play.b, 'POST', '/sync/plan-resolve', { body: answer });
    await play.ask('resolved twice', play.b, 'POST', '/sync/plan-resolve', { body: answer });
    await now(play, 'plans', play.b, play.a);
    for (const at of [play.a, play.b]) await comes(play, `one text: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'Middle of both');
    const again = encodeURIComponent(await apart('One', 'Two'));
    const token = (await play.ask('apart again', play.b, 'GET', `/sync/conflict?namespace=plans&key=${again}`)).body?.token ?? '';
    play.note('another token', token !== shown.body?.token);
    await play.ask('this one stays', play.b, 'POST', '/sync/resolve', { body: { namespace: 'plans', key: decodeURIComponent(again), token } });
    await play.ask('stays twice', play.b, 'POST', '/sync/resolve', { body: { namespace: 'plans', key: decodeURIComponent(again), token } });
    await now(play, 'plans', play.b, play.a);
    for (const at of [play.a, play.b]) await comes(play, `this one: ${at.server.name}`, at, `${CONTEXT}/plans/${made}`, 'Two');
  },
  'memory': async (play) => {
    put(data(play.a, 'memory.json'), JSON.stringify({ version: 1, entries: [{ id: 'm1', title: 'A fact', body: 'It is so', type: 'fact', createdAt: 1, updatedAt: 1 }] }, null, 2));
    await now(play, 'memory', play.a, play.b);
    await comes(play, 'there', play.b, MEMORY, 'A fact');
    await play.ask('changed there', play.b, 'PATCH', `/api/agent-memory/m1?scope=global&projectId=${PROJECT}`, { body: { title: 'A better fact' } });
    // A person changed it, so it leaves at once.
    await comes(play, 'back by itself', play.a, MEMORY, 'A better fact');
    await play.ask('gone', play.a, 'DELETE', `/api/agent-memory/m1?scope=global&projectId=${PROJECT}`);
    await now(play, 'memory', play.a, play.b);
    await play.ask('after the end', play.b, 'GET', MEMORY);
  },
  'tasks': async (play) => {
    await play.ask('a task', play.a, 'PUT', TASKS, { body: task('task_one', 'one') });
    await play.ask('a paused task', play.a, 'PUT', TASKS, { body: task('task_two', 'two', { enabled: false }) });
    await now(play, 'tasks', play.a, play.b);
    await comes(play, 'there', play.b, TASKS, 'task_two');
    play.file('there', play.b, `projects/${PROJECT}.json`);
    await play.ask('renamed there', play.b, 'PUT', TASKS, { body: task('task_one', 'one renamed', { enabled: false }) });
    await play.ask('turned on there', play.b, 'PUT', TASKS, { body: task('task_two', 'two') });
    await now(play, 'tasks', play.b, play.a);
    await comes(play, 'back here', play.a, TASKS, 'one renamed');
    play.file('back here', play.a, `projects/${PROJECT}.json`);
    await play.ask('deleted here', play.a, 'DELETE', `${TASKS}/task_one`);
    play.file('deleted', play.a, 'projects/.account-sync/deleted-tasks.json');
    await settle(2500);
    await now(play, 'tasks', play.a, play.b);
    await play.ask('after the end', play.b, 'GET', TASKS);
    play.file('deleted after', play.a, 'projects/.account-sync/deleted-tasks.json');
  },
  'personal loops': async (play) => {
    const loop = (name: string, more = '') => `---\nname: ${name}\nenabled: true\ncron: 0 8 * * *\ntimezone: UTC\nmodel: stub/alpha\n${more}---\nLook at ${name}\n`;
    put(home(play.a, '.agents/loops/morning.md'), loop('morning'));
    await now(play, 'tasks', play.a, play.b);
    await play.wait(() => text(home(play.b, '.agents/loops/morning.md')) !== '<missing>', 20);
    play.note('the file there', { text: text(home(play.b, '.agents/loops/morning.md')), mark: text(home(play.b, '.agents/loops/.account-sync/morning.md')) });
    const list = await play.ask('it waits for a person', play.b, 'GET', TASKS);
    const id = list.body.tasks?.find((item: any) => item.loopFile)?.id ?? 'none';
    await play.ask('turned on by a person', play.b, 'PATCH', `${TASKS}/${encodeURIComponent(id)}/loop-file`, { body: { enabled: true } });
    play.note('the mark', text(home(play.b, '.agents/loops/.account-sync/morning.md')));
    put(home(play.b, '.agents/loops/morning.md'), loop('morning', 'check: echo ok\n'));
    await now(play, 'tasks', play.b, play.a);
    await play.wait(() => text(home(play.a, '.agents/loops/morning.md')).includes('check:'), 20);
    play.note('back here', text(home(play.a, '.agents/loops/morning.md')));
    await play.ask('tasks here', play.a, 'GET', TASKS);
    rmSync(home(play.a, '.agents/loops/morning.md'), { force: true });
    await now(play, 'tasks', play.a, play.b);
    await play.wait(() => text(home(play.b, '.agents/loops/morning.md')) === '<missing>', 20);
    play.note('gone there', text(home(play.b, '.agents/loops/morning.md')));
    await play.ask('tasks there', play.b, 'GET', TASKS);
  },
  'folders of chats': async (play) => {
    const folder = (id: string, name: string, at: number) => ({ id, name, sessionIds: ['ses_invented0001'], createdAt: at });
    await play.ask('a folder', play.a, 'POST', '/api/session-folders', { body: { version: 1, foldersMap: { '/p/project': [folder('folder_one', 'Invented', 1700000000000)] }, collapsedFolderIds: ['folder_one'], updatedAt: 1700000000000 } });
    await now(play, 'folders', play.a, play.b);
    await comes(play, 'there', play.b, '/api/session-folders', 'Invented');
    await play.ask('here', play.a, 'GET', '/api/session-folders');
  },
  'drafts': async (play) => {
    await play.ask('a draft', play.a, 'PUT', '/api/session-drafts/draft_one', { body: { directory: '/p/project', projectId: PROJECT, text: 'An unsent message', attachments: [{ id: 'att_one', filename: 'a.txt', mimeType: 'text/plain', size: 5, dataUrl: 'data:text/plain;base64,aGVsbG8=' }] } });
    await now(play, 'drafts', play.a, play.b);
    await comes(play, 'there', play.b, '/api/session-drafts', 'An unsent message');
    await play.ask('its file there', play.b, 'GET', '/api/session-drafts/draft_one/attachments/att_one');
    await play.ask('changed there', play.b, 'PUT', '/api/session-drafts/draft_one', { body: { directory: '/p/project', projectId: PROJECT, text: 'Changed there', attachments: [{ id: 'att_one', filename: 'a.txt', mimeType: 'text/plain', size: 5 }] } });
    await now(play, 'drafts', play.b, play.a);
    await comes(play, 'back here', play.a, '/api/session-drafts', 'Changed there');
    await play.ask('sent', play.a, 'DELETE', '/api/session-drafts/draft_one');
    await now(play, 'drafts', play.a, play.b);
    await play.until('after the end', play.b, '/api/session-drafts', (_, reply) => !reply.text.includes('Changed there'), 15);
  },
  'looks and prompts': async (play) => {
    const theme = JSON.parse(readFileSync(path.join(play.options.old, 'packages/ui/src/lib/theme/themes/aura-dark.json'), 'utf8'));
    theme.metadata = { ...theme.metadata, id: 'invented-dark', name: 'Invented' };
    await play.ask('a theme', play.a, 'POST', '/api/config/themes', { body: { theme } });
    await play.ask('a prompt', play.a, 'PUT', '/api/magic-prompts/git.commit.generate.instructions', { body: { text: 'Write it short' } });
    await play.ask('a git identity', play.a, 'POST', '/api/git/identities', { body: { id: 'work', name: 'Work', userName: 'Invented', userEmail: 'work@example.invalid' } });
    for (const name of ['themes', 'magic-prompts', 'profile', 'secrets']) await now(play, name, play.a, play.b);
    await comes(play, 'the theme there', play.b, '/api/config/themes', '"Invented"');
    await comes(play, 'the prompt there', play.b, '/api/magic-prompts', 'Write it short');
    await comes(play, 'the identity there', play.b, '/api/git/identities', 'work@example.invalid');
  },
  'settings of OpenCode': async (play) => {
    await play.ask('a server of tools', play.a, 'POST', '/api/config/mcp/invented', { body: { type: 'remote', url: 'https://tools.test/mcp', headers: { 'x-key': 'invented-header-secret' }, scope: 'user' } });
    await play.ask('a plugin file', play.a, 'POST', '/api/config/plugins/file', { body: { name: 'invented.js', fileName: 'invented.js', content: 'export default async () => ({});\n', scope: 'user' } });
    await play.ask('a catalog', play.a, 'PUT', '/api/config/skills-catalog-settings', { body: { skillCatalogs: [{ id: 'custom:invented', label: 'Invented', source: 'invented/skills' }] } });
    for (const name of ['mcp', 'plugins', 'skill-catalogs', 'opencode-config']) await now(play, name, play.a, play.b);
    await comes(play, 'the tools there', play.b, '/api/config/mcp', 'invented');
    await settle(2000);
    const all = (at: Machine) => Object.fromEntries((existsSync(home(at, '.config/opencode')) ? readdirSync(home(at, '.config/opencode'), { recursive: true }).map(String) : []).filter((name) => /\.(jsonc?|[jt]s)$/.test(name) && !name.includes('node_modules')).sort().map((name) => [name, text(home(at, `.config/opencode/${name}`)).slice(0, 1500)]));
    play.note('files here', all(play.a));
    play.note('files there', all(play.b));
    await play.ask('the catalog there', play.b, 'GET', '/api/config/settings');
  },
  'ssh keys and sign-ins': async (play) => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'invented', '-f', path.join(play.a.server.dir, 'tmp/key')]);
    mkdirSync(home(play.a, '.ssh'), { recursive: true, mode: 0o700 });
    writeFileSync(home(play.a, '.ssh/id_invented'), readFileSync(path.join(play.a.server.dir, 'tmp/key')), { mode: 0o600 });
    writeFileSync(home(play.a, '.ssh/id_invented.pub'), readFileSync(path.join(play.a.server.dir, 'tmp/key.pub')));
    const found = await play.ask('found here', play.a, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'discover' } });
    const key = (found.body.candidates ?? [])[0];
    await play.ask('taken over', play.a, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'import', candidateId: key?.id ?? key?.candidateId ?? 'none', expectedFingerprint: key?.fingerprint ?? 'none', confirmed: true } });
    for (const at of [play.a, play.b]) await play.ask('turned on', at, 'PUT', '/sync/kinds', { body: { 'ssh-keys': true } });
    await now(play, 'ssh-keys', play.a, play.b);
    await board(play, 'status', play.b);
    await play.ask('the key there', play.b, 'POST', '/api/git/managed-ssh-credentials', { body: { operation: 'inventory' } });
    await play.ask('sign-ins', play.b, 'GET', '/sign-ins');
  },
  'extensions': async (play) => {
    await play.ask('none yet', play.b, 'GET', '/api/guests');
    await now(play, 'extensions', play.a, play.b);
    await board(play, 'status', play.b);
  },
  'what both hold at the end': async (play) => {
    for (const at of [play.a, play.b]) { await now(play, 'profile', at); await play.ask('status', at, 'GET', '/sync/status'); play.files('files', at, 'account-sync'); }
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
  },
};

// Only with ACCOUNT_API=https://account.test and a Blood built for it: no name leads there, so every
// request that arrives came through the saved proxy.
const outside: Chain = {
  'the service is behind the proxy': async (play) => {
    await play.ask('without the proxy', play.a, 'POST', '/sign-in', { body: {} });
    for (const at of [play.a, play.b]) await play.send(at, 'PUT', '/api/config/settings', { body: { outboundProxyUrl: play.outside.url } });
    await play.ask('a sign-in begins', play.a, 'POST', '/sign-in', { body: {} });
    await play.send(play.a, 'DELETE', '/sign-in');
    Object.assign(play.service.accounts.acc_first, { avatarUrl: 'https://pictures.test/one.png' });
    await play.signIn(play.a);
    await play.setUp(play.a);
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/long.md': 'A long line of text that repeats.\n'.repeat(9000) });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    await synced(play, play.a);
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    play.note('the file there', text(path.join(snippets(play.b), 'hello.md')));
    play.note('the key there', play.b.code.list.map(({ integrationID, value }) => ({ integrationID, value })));
    await play.ask('machines', play.b, 'GET', `${ACCOUNT}/machines`);
    seed(play.a, { 'snippet/hello.md': 'Told over the channel\n' });
    play.note('a change is told over the channel', await play.wait(() => text(path.join(snippets(play.b), 'hello.md')) === 'Told over the channel\n', 30));
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
    play.note('hosts', [...new Set(play.outside.connected)].sort());
    await play.ask('status', play.a, 'GET', '/status');
    for (const at of [play.a, play.b]) await play.send(at, 'PUT', '/api/config/settings', { body: { outboundProxyUrl: '' } });
    await play.ask('the proxy is gone', play.a, 'POST', '/refresh');
  },
};

export const chains: { [name: string]: Chain } = { signin, keys, sync, machines, moved, kinds, outside, brought };
