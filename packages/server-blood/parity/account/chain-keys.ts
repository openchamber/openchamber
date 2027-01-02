import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Chain } from './steps.ts';
import { ACCOUNT, board, mine, settle, store, synced } from './steps.ts';

const checkOf = (kit: string) => kit.replaceAll('-', '').slice(-4);

export const keys = {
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
    await board(play, 'sync', play.a);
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
    const kit = (await play.send(play.a, 'POST', `${ACCOUNT}/keys/new-kit`)).body.kit ?? '';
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
      return mine(shown.body)?.pendingEnrolments[0]?.id;
    };
    await play.ask('numbers seen before it asks', play.b, 'POST', `${ACCOUNT}/keys/enrol/match-seen`);
    await play.ask('a bad kind', play.b, 'POST', `${ACCOUNT}/keys/enrol`, { body: { code: 5 } });
    const first = await play.ask('asks', play.b, 'POST', `${ACCOUNT}/keys/enrol`, { body: {} });
    play.note('a code', first.body?.code === String(first.body?.code) ? 'string' : 'no text');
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
    await board(play, 'sync', play.a);
    store(play, 'after', play.a);
    await play.told('after', play.a, /account-keys/);
  },
} satisfies Chain;

