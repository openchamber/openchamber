import { writeFileSync } from 'node:fs';
import { tokens } from '../fixtures.ts';
import type { Machine, Play } from './play.ts';
import type { Chain } from './steps.ts';
import { ACCOUNT, all, board, client, data, settle, store } from './steps.ts';

const every = async (play: Play, at: Machine, who: string, label: string, kept = all) => { for (const [method, target, body] of kept) await play.ask(`${label}: ${method} ${target}`, at, method, target, { who, body: method === 'GET' ? undefined : body }); };

export const signin = {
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
    await board(play, 'sync', play.a);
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
} satisfies Chain;

