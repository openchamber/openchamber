// Shared pages: received links, share cards, publication links and their files.
import { createCipheriv, createHash, hkdfSync } from 'node:crypto';
import type { Json } from '../../model.ts';
import type { Ask, Role, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const S2 = 'ses_scene0002';
const RELAY = 'https://relay.example.com';
const RELAY_WS = 'wss://relay.example.com/ws';
const PUBLIC = 'https://share.openchamber.dev';
const settings = { privateRelay: { enabled: false, relayUrl: RELAY_WS } };
const R = '/api/openchamber/received-pages';
const SP = '/api/openchamber/share-pages';
const base = (session = S, call = 'call_missing') => `/api/openchamber/sessions/${session}/share-pages/${call}`;
const NO = `rp_${'0'.repeat(32)}`;
const PIN = '482915';
const KEY = Buffer.from([...Array(32).keys()]).toString('base64url');
const KEY2 = Buffer.from([...Array(32).keys()].map((i) => 255 - i)).toString('base64url');
const SHARE = 'AbCdEfGhIjKlMnOpQrStUv';
const SHARE2 = 'ZyXwVuTsRqPoNmLkJiHgFe';
const SHARE3 = 'AbCdEfGhIjKlMnOpQrStUw';
const shareN = (n: number) => `O${String(n).padStart(2, '0')}${'X'.repeat(19)}`;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const rpid = (b: string, id: string) => `rp_${sha(`${b}\u0000${id}`).slice(0, 32)}`;
const RID = rpid(RELAY, SHARE);
const RID2 = rpid(RELAY, SHARE2);
const RID3 = rpid(RELAY, SHARE3);
const gid = (session: string, call: string) => `sp_${sha(`${session}\u0000${call}`).slice(0, 32)}`;

const derive = (info: string, key = KEY, pin = PIN) => Buffer.from(hkdfSync('sha256', Buffer.from(key, 'base64url'), Buffer.from(pin), Buffer.from(info), 32));
const secrets = (key = KEY, pin = PIN) => ({ auth: derive('openchamber-share-v1 auth', key, pin).toString('base64url'), enc: derive('openchamber-share-v1 enc', key, pin).toString('base64url') });
const sealDoc = (doc: Json, key = KEY, pin = PIN) => {
  const iv = Buffer.from([...Array(12).keys()]);
  const cipher = createCipheriv('aes-256-gcm', derive('openchamber-share-v1 enc', key, pin), iv);
  cipher.setAAD(Buffer.from('openchamber-share-v1 document'));
  const ct = Buffer.concat([cipher.update(JSON.stringify(doc), 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, ct, cipher.getAuthTag()]).toString('base64');
};
const DOC = { v: 1, title: ' Pick a schema ', html: '<p>Pick</p>', source: { format: 'ui', text: 'root = Card([])', summary: null } };
const BLOB = sealDoc(DOC);
const BLOB_LONG = sealDoc({ v: 1, title: 'Long', html: '<p>Long</p>', source: { format: 'html', text: 'x'.repeat(200_005), summary: 's'.repeat(505) } });
const BLOB_NOSOURCE = sealDoc({ v: 1, title: '   ', html: '<p>Plain</p>', source: { format: 'nope', text: 7 } });

const NOW = Date.now();
const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({ method, path, ...(body === undefined ? {} : { body }), ...more });
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
const raw = (method: string, path: string, text: string, type?: string, more: Partial<Ask> = {}): Ask => ({ method, path, raw: text, ...(type === undefined ? {} : { type }), ...more });
const head = (path: string, more: Partial<Ask> = {}): Ask => send('HEAD', path, undefined, more);
const frames = (method: string, path: string, pad = 'x'.repeat(17_000)): Ask[] => [raw(method, path, '[]'), raw(method, path, 'null'), raw(method, path, '{"a"'), raw(method, path, '"x"'), raw(method, path, ''), raw(method, path, '{}', undefined), raw(method, path, '{}', 'text/plain'), raw(method, path, '{}', 'application/json; charset=utf-8'), send(method, path), send(method, path, { pad })];
const roles: Role[] = ['owner', 'none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'];
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `pages-${id}`, steps, settings, watch: ['^share-pages/', '^received-pages/'], ...more });
const worldStatus = (id: string, answer: Json) => ({ [`GET ${RELAY}/p/${id}/status`]: answer });
const worldOpen = (id: string, answer: Json) => ({ [`POST ${RELAY}/p/${id}/open`]: answer });
const OK_OPEN = { status: 200, base64: BLOB, headers: { 'content-type': 'application/octet-stream' } };

const rec = (id: string, more: Record<string, Json> = {}): Json => ({
  version: 1, id, base: RELAY, shareId: SHARE, host: 'relay.example.com', linkKey: KEY, secrets: null,
  createdAt: 1700000000000, archivedAt: null, updatedAt: 1700000000000, status: 'open', kind: null, wantsAnswer: false,
  expiresAt: null, attemptsLeft: null, title: null, source: null, answer: null, via: 'link', account: null, ...more,
});
const opened = (id = RID, more: Record<string, Json> = {}): Json => rec(id, { secrets: secrets(), kind: 'questionnaire', wantsAnswer: true, expiresAt: 2000000000000, attemptsLeft: null, title: 'Pick a schema', source: DOC.source, ...more });
const rfile = (id: string, value: Json) => ({ [`data/received-pages/${id}.json`]: value });
const rhtml = (id: string, html = '<p>Pick</p>') => ({ [`data/received-pages/${id}.html`]: html });

const acctFields = { ownAccountId: null, contactAccountId: null, shareId: null, pageKey: null, context: null, manifest: null, wrappedDeviceIds: [], wraps: {}, signature: null, posted: false, attempted: false, sealedOnDisk: false };
const member = (id = 'r1', more: Record<string, Json> = {}): Json => ({
  recipientId: id, label: `Person ${id}`, pin: PIN, linkKey: KEY, shareId: null, url: null, status: 'preparing',
  opens: [], answeredAt: null, answer: null, delivery: null, relayClosed: false, error: null, via: 'link', email: null, account: null, ...more,
});
const accountMember = (id = 'r1', more: Record<string, Json> = {}): Json => member(id, { label: 'Account person', via: 'account', email: 'user@example.com', account: { ...acctFields }, ...more });
const group = (call: string, more: Record<string, Json> = {}, session = S): Json => ({
  version: 1, id: gid(session, call), sessionId: session, callId: call, title: 'Review', kind: 'questionnaire', expectAnswer: true, summary: null,
  createdAt: 1700000000000, archivedAt: null, expiresAt: 2000000000000, relayBase: RELAY, documentState: 'preparing', recipients: [member()], ...more,
});
const gfile = (call: string, more: Record<string, Json> = {}, session = S) => ({ [`data/share-pages/${gid(session, call)}.json`]: group(call, more, session) });
const ghtml = (call: string, html = '<p>Pick</p>', session = S) => ({ [`data/share-pages/${gid(session, call)}.html`]: html });
const files = (...parts: Record<string, Json>[]) => Object.assign({}, ...parts);

export const scenes: Scene[] = [];

const worldGood = {
  ...worldStatus(SHARE, { status: 200, json: { status: 'open', kind: 'questionnaire', wantsAnswer: true, expiresAt: 2000000000000, attemptsLeft: 5 } }),
  ...worldOpen(SHARE, [
    { status: 403, json: { status: 'open', error: 'wrong-pin', attemptsLeft: 4 } },
    OK_OPEN,
  ]),
};
scenes.push(
  scene('received-good', [
    get(`${R}/config`),
    post(R, { url: `${RELAY}/p/${SHARE2}#${KEY}` }),
    post(R, { url: `${RELAY}/p/${SHARE2}#${KEY2}` }),
    get(`${R}/${RID}`),
    post(`${R}/${RID}/status`),
    get(`${R}/${RID}`),
    get(`${R}/${RID}/document`),
    post(`${R}/${RID}/open`, { pin: '000000' }),
    get(`${R}/${RID}`),
    post(`${R}/${RID}/open`, { pin: PIN }),
    get(`${R}/${RID}`),
    get(`${R}/${RID}/document`),
    post(`${R}/${RID}/open`, { pin: PIN }),
    post(`${R}/${RID}/archive`, { archived: true }),
    get(`${R}/${RID}`),
    get(R),
    post(`${R}/${RID}/archive`, { archived: false }),
    get(`${R}/${RID}`),
    { restart: 'stop' },
    get(`${R}/${RID}`),
    get(`${R}/${RID}/document`),
    get(R),
  ], { files: { ...rfile(RID, rec(RID)), ...rfile(RID2, rec(RID2, { shareId: SHARE2, linkKey: KEY2 })) }, world: worldGood }),
);

const openCases: { id: string; share: string; world: Json; more?: Record<string, Json> }[] = [
  { id: rpid(RELAY, shareN(1)), share: shareN(1), world: { status: 403, json: { status: 'open', error: 'wrong-pin', attemptsLeft: 4 } } },
  { id: rpid(RELAY, shareN(2)), share: shareN(2), world: { status: 403, json: { status: 'open', attemptsLeft: 3 } } },
  { id: rpid(RELAY, shareN(3)), share: shareN(3), world: { status: 423, json: { status: 'locked', error: 'wrong-pin', attemptsLeft: 0 } } },
  { id: rpid(RELAY, shareN(4)), share: shareN(4), world: { status: 404, json: { status: 'missing' } } },
  { id: rpid(RELAY, shareN(5)), share: shareN(5), world: { status: 409, json: { status: 'answered', answeredAt: 1700000000000 } } },
  { id: rpid(RELAY, shareN(6)), share: shareN(6), world: { status: 410, json: { status: 'expired' } } },
  { id: rpid(RELAY, shareN(7)), share: shareN(7), world: { status: 500, text: 'down', headers: { 'content-type': 'text/html' } } },
  { id: rpid(RELAY, shareN(8)), share: shareN(8), world: { status: 200, base64: Buffer.from('bad').toString('base64'), headers: { 'content-type': 'application/octet-stream' } } },
  { id: rpid(RELAY, shareN(9)), share: shareN(9), world: { status: 200, base64: sealDoc({ v: 1, title: 'x' }), headers: { 'content-type': 'application/octet-stream' } } },
  { id: rpid(RELAY, shareN(10)), share: shareN(10), world: { status: 200, base64: BLOB_NOSOURCE, headers: { 'content-type': 'application/octet-stream' } } },
  { id: rpid(RELAY, shareN(11)), share: shareN(11), world: { status: 200, base64: BLOB_LONG, headers: { 'content-type': 'application/octet-stream' } } },
  { id: rpid(RELAY, shareN(12)), share: shareN(12), world: { status: 302, headers: { location: `${RELAY}/elsewhere` } } },
  { id: rpid(RELAY, shareN(13)), share: shareN(13), world: { status: 400, json: { status: 'open' } } },
  { id: rpid(RELAY, shareN(14)), share: shareN(14), world: { status: 200, text: '<html>not a blob</html>', headers: { 'content-type': 'text/html' } } },
];
const openWorld = Object.fromEntries(openCases.map((item) => [`POST ${RELAY}/p/${item.share}/open`, item.world]));
const openFiles = Object.fromEntries(openCases.map((item) => [`data/received-pages/${item.id}.json`, rec(item.id, { shareId: item.share, ...(item.more ?? {}) })]));
scenes.push(
  scene('received-open-cases', [
    ...openCases.flatMap((item) => [post(`${R}/${item.id}/open`, { pin: PIN }), get(`${R}/${item.id}`)]),
    get(R),
  ], { files: openFiles, world: openWorld }),
);

const RID_OPEN = rpid(RELAY, shareN(20));
const openInputFiles = {
  ...rfile(RID, rec(RID)),
  ...rfile(RID_OPEN, opened(RID_OPEN, { shareId: shareN(20) })),
  ...rhtml(RID_OPEN),
};
const pins: Json[] = [null, 7, true, '', '   ', '12345', '1234567', 'abcdef', '١٢٣٤٥٦', ' 123456', '123456 ', ['123456'], {}, 482915];
scenes.push(
  scene('received-open-input', [
    ...frames('POST', `${R}/${RID}/open`, 'x'.repeat(17_000)).slice(0, 8),
    ...pins.map((pin) => post(`${R}/${RID}/open`, { pin })),
    get(`${R}/${RID_OPEN}`),
    post(`${R}/${RID_OPEN}/open`, { pin: PIN }),
    post(`${R}/${RID_OPEN}/open`, { pin: '000000' }),
    post(`${R}/${NO}/open`, { pin: PIN }),
    post(`${R}/${NO}/open`, { pin: '12' }),
    post(`${R}/not-an-id/open`, { pin: PIN }),
    post(`${R}/${RID_OPEN}/open`, { pin: PIN, extra: true }),
    { method: 'GET', path: `${R}/${RID_OPEN}/open` },
  ], { files: openInputFiles }),
);

const RID_ANS = rpid(RELAY, shareN(31));
const RID_NOWS = rpid(RELAY, shareN(32));
const RID_UNOPENED = rpid(RELAY, shareN(33));
const RID_BADENC = rpid(RELAY, shareN(34));
const RAID = `ra_${'a'.repeat(32)}`;
const answerFiles = {
  ...rfile(RID_ANS, opened(RID_ANS, { shareId: shareN(31), answer: { summary: 'Old', data: { a: 1 }, submittedAt: 1700000000000 }, status: 'answered', answeredAt: 1700000000000 })),
  ...rfile(RID_NOWS, opened(RID_NOWS, { shareId: shareN(32), wantsAnswer: false })),
  ...rfile(RID_UNOPENED, rec(RID_UNOPENED, { shareId: shareN(33), wantsAnswer: true })),
  ...rfile(RID_BADENC, opened(RID_BADENC, { shareId: shareN(34), secrets: { auth: 'a', enc: 'AAAA' } })),
  ...rfile(RAID, rec(RAID, { shareId: shareN(35), via: 'account', secrets: null, kind: 'message', wantsAnswer: true, account: { ownAccountId: 'own', deviceId: 'dev', fromAccountId: 'from', senderLabel: 'Sender', contact: 'confirmed', pageKey: KEY, context: KEY, manifest: KEY } })),
  ...rhtml(RID_ANS),
  ...rhtml(RID_NOWS),
};
scenes.push(
  scene('received-answer-refusals', [
    ...frames('POST', `${R}/${RID_ANS}/answer`, 'x'.repeat(66_000)).slice(0, 8),
    raw('POST', `${R}/${RID_ANS}/answer`, `{"summary":"ok","pad":"${'x'.repeat(66_000)}"}`),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok' }),
    post(`${R}/${RID_ANS}/answer`, { summary: '   ' }),
    post(`${R}/${RID_ANS}/answer`, { summary: 7 }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'x'.repeat(500), data: null }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'x'.repeat(501), data: null }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'я'.repeat(501), data: null }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok', data: 'x'.repeat(15_998) }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok', data: 'x'.repeat(15_999) }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok', data: [1, 2] }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok', data: { x: 1 } }),
    post(`${R}/${RID_ANS}/answer`, { summary: 'ok', data: { s: '<x>' }, extra: 1 }),
    post(`${R}/${RID_UNOPENED}/answer`, { summary: 'ok', data: null }),
    post(`${R}/${RID_NOWS}/answer`, { summary: 'ok', data: null }),
    post(`${R}/${RID_BADENC}/answer`, { summary: 'ok', data: null }),
    post(`${R}/${RAID}/answer`, { summary: 'ok', data: null }),
    post(`${R}/${NO}/answer`, { summary: 'ok' }),
    post(`${R}/not-an-id/answer`, { summary: 'ok' }),
  ], { files: answerFiles }),
);

const linkOf = (share: string, key = KEY, origin = RELAY, prefix = '') => `${origin}${prefix}/p/${share}#${key}`;
const RID_PUB = rpid(PUBLIC, SHARE);
const RID_COLL = rpid(RELAY, SHARE3);
const registerFiles = {
  ...rfile(RID, opened(RID, { secrets: secrets(), title: 'Opened' })),
  ...rhtml(RID),
  ...rfile(RID_COLL, rec(RID_COLL, { shareId: SHARE3, via: 'account', secrets: null, account: { ownAccountId: 'own', deviceId: 'dev', fromAccountId: 'from', senderLabel: 'Sender', contact: 'confirmed', pageKey: KEY, context: KEY, manifest: KEY } })),
};
scenes.push(
  scene('received-register-valid', [
    post(R, { url: linkOf(SHARE2) }),
    post(R, { url: linkOf(SHARE2, KEY2) }),
    post(R, { url: `  ${linkOf(SHARE2)}  ` }),
    post(R, { url: linkOf(SHARE2, KEY, RELAY, '/') }),
    post(R, { url: linkOf(SHARE) }),
    post(R, { url: linkOf(SHARE, KEY, PUBLIC) }),
    get(`${R}/${RID2}`),
    get(`${R}/${RID_PUB}`),
    post(R, { url: linkOf(SHARE3) }),
    post(R, { url: linkOf(SHARE, KEY2) }),
    get(`${R}/${RID}`),
    get(R),
    { restart: 'stop' },
    get(`${R}/${RID2}`),
    get(R),
  ], { files: registerFiles }),
);
const badLinks: Json[] = [null, 7, true, '', '   ', [], {}, 'not a url', 'http://relay.example.com/p/' + SHARE + '#' + KEY, `https://u:p@relay.example.com/p/${SHARE}#${KEY}`, `https://u@relay.example.com/p/${SHARE}#${KEY}`, `${RELAY}/p/${SHARE}?x=1#${KEY}`, `${RELAY}/p/${SHARE}`, `${RELAY}/p/${SHARE}#${KEY.slice(1)}`, `${RELAY}/p/${SHARE}#${KEY}x`, `${RELAY}/p/${SHARE.slice(1)}#${KEY}`, `${RELAY}/p/${SHARE}x#${KEY}`, `${RELAY}/p/${SHARE.replace('A', '!')}#${KEY}`, `${RELAY}/p/${SHARE}#${KEY.replace('A', '+')}`, `${RELAY}/p/${SHARE}/extra#${KEY}`, `${RELAY}/x/p/${SHARE}#${KEY}`, `${RELAY}/x/y/p/${SHARE}#${KEY}`, `https://evil.test/p/${SHARE}#${KEY}`, `https://share.openchamber.dev.evil.test/p/${SHARE}#${KEY}`, `${RELAY}:8443/p/${SHARE}#${KEY}`, `${RELAY}/p/${SHARE}#${KEY}#x`, ` ${RELAY}/p/${SHARE}#${KEY} extra`, `//relay.example.com/p/${SHARE}#${KEY}`, `${RELAY}/p/${SHARE}#${KEY}?x`];
scenes.push(
  scene('received-register-invalid', [
    ...frames('POST', R, 'x'.repeat(17_000)).slice(0, 8),
    post(R, { url: linkOf(SHARE.replace('A', '%D0%BA')) }),
    ...badLinks.map((url) => post(R, { url })),
    post(R, { url: linkOf(SHARE3) }),
    get(R),
  ], { files: registerFiles }),
);

const RL1 = rpid(RELAY, shareN(41));
const RL2 = rpid(RELAY, shareN(42));
const RL3 = rpid(RELAY, shareN(43));
const RL_NOHTML = rpid(RELAY, shareN(44));
const RL_UNOPENED = rpid(RELAY, shareN(45));
const RL_ANSWER = rpid(RELAY, shareN(46));
const RA_HIDDEN = `ra_${'b'.repeat(32)}`;
const listFiles = {
  ...rfile(RL1, rec(RL1, { shareId: shareN(41), createdAt: 1700000001000, status: 'open', expiresAt: 1700000005000 })),
  ...rfile(RL2, opened(RL2, { shareId: shareN(42), createdAt: 1700000003000, archivedAt: 1700000004000, title: 'Second', source: { format: 'ui', text: 'Card', summary: 'Sum' } })),
  ...rhtml(RL2, '<p>Second</p>'),
  ...rfile(RL3, rec(RL3, { shareId: shareN(43), createdAt: 1700000002000, kind: 'page', wantsAnswer: false, title: 'Third', via: 'link' })),
  ...rfile(RL_NOHTML, opened(RL_NOHTML, { shareId: shareN(44), createdAt: 1700000002500, title: 'No html' })),
  ...rfile(RL_UNOPENED, rec(RL_UNOPENED, { shareId: shareN(45), createdAt: 1700000001500, secrets: null })),
  ...rhtml(RL_UNOPENED, '<p>hidden</p>'),
  ...rfile(RL_ANSWER, opened(RL_ANSWER, { shareId: shareN(46), createdAt: 1700000003500, status: 'answered', answer: { summary: 'Yes', data: { secret: 'value' }, submittedAt: 1700000003600 } })),
  ...rhtml(RL_ANSWER, '<p>Answered</p>'),
  ...rfile(RA_HIDDEN, rec(RA_HIDDEN, { shareId: shareN(47), via: 'account', secrets: null, account: { ownAccountId: 'own', deviceId: 'dev', fromAccountId: 'from', senderLabel: 'Sender', contact: 'unconfirmed', pageKey: KEY, context: KEY, manifest: KEY } })),
  'data/received-pages/notes.txt': 'not a record',
  [`data/received-pages/rp_${'1'.repeat(32)}.json`]: '{broken',
  [`data/received-pages/rp_${'2'.repeat(32)}.json`]: '[]',
  [`data/received-pages/rp_${'3'.repeat(32)}.json`]: { version: 1 },
  [`data/received-pages/rp_${'4'.repeat(32)}.json`]: { version: 2, id: `rp_${'4'.repeat(32)}`, createdAt: 1 },
};
scenes.push(
  scene('received-list', [
    get(R),
    get(`${R}/${RL1}`),
    get(`${R}/${RL2}`),
    get(`${R}/${RL3}`),
    get(`${R}/${RL_NOHTML}`),
    get(`${R}/${RL_UNOPENED}`),
    get(`${R}/${RL_ANSWER}`),
    get(`${R}/${RA_HIDDEN}`),
    get(`${R}/${RL2}/document`),
    get(`${R}/${RL_NOHTML}/document`),
    get(`${R}/${RL_UNOPENED}/document`),
    get(`${R}/${RL_ANSWER}/document`),
    post(`${R}/${RL_ANSWER}/status`),
    post(`${R}/${RA_HIDDEN}/status`),
    get(`${R}?x=1&x=2`),
    get(`${R}/`),
    head(R),
    send('DELETE', R),
    get(R),
  ], { files: listFiles }),
);

const RID_ARC = rpid(RELAY, shareN(51));
const RID_ARC2 = rpid(RELAY, shareN(52));
const archiveFiles = {
  ...rfile(RID_ARC, rec(RID_ARC, { shareId: shareN(51) })),
  ...rfile(RID_ARC2, rec(RID_ARC2, { shareId: shareN(52), archivedAt: 1700000000100 })),
};
scenes.push(
  scene('received-archive', [
    ...frames('POST', `${R}/${RID_ARC}/archive`, 'x'.repeat(17_000)).slice(0, 8),
    ...([null, 7, true, '', [], {}] as Json[]).map((archived) => post(`${R}/${RID_ARC}/archive`, { archived })),
    post(`${R}/${NO}/archive`, { archived: true }),
    post(`${R}/not-an-id/archive`, { archived: true }),
    post(`${R}/${RID_ARC}/archive`, { archived: true }),
    get(`${R}/${RID_ARC}`),
    post(`${R}/${RID_ARC}/archive`, { archived: true }),
    post(`${R}/${RID_ARC}/archive`, { archived: false }),
    get(`${R}/${RID_ARC}`),
    post(`${R}/${RID_ARC2}/archive`, { archived: true }),
    post(`${R}/${RID_ARC2}/archive`, { archived: false }),
    get(`${R}/${RID_ARC2}`),
    { restart: 'stop' },
    get(`${R}/${RID_ARC}`),
    get(`${R}/${RID_ARC2}`),
    get(R),
  ], { files: archiveFiles }),
);

const RCTX: { id: string; share: string; answer: Json; more?: Record<string, Json> }[] = [
  { id: rpid(RELAY, shareN(61)), share: shareN(61), answer: { status: 200, json: { status: 'open', kind: 'page', wantsAnswer: false, expiresAt: 2000000000000, attemptsLeft: 3 } } },
  { id: rpid(RELAY, shareN(62)), share: shareN(62), answer: { status: 200, json: { status: 'locked', attemptsLeft: 0 } } },
  { id: rpid(RELAY, shareN(63)), share: shareN(63), answer: { status: 404, json: { status: 'missing' } } },
  { id: rpid(RELAY, shareN(64)), share: shareN(64), answer: { status: 404, json: { status: 'expired' } } },
  { id: rpid(RELAY, shareN(65)), share: shareN(65), answer: { status: 200, json: { hello: 1 } } },
  { id: rpid(RELAY, shareN(66)), share: shareN(66), answer: { status: 200, text: '<html>page</html>', headers: { 'content-type': 'text/html' } } },
  { id: rpid(RELAY, shareN(67)), share: shareN(67), answer: { status: 500, json: { status: 'open' } } },
  { id: rpid(RELAY, shareN(68)), share: shareN(68), answer: { status: 302, headers: { location: `${RELAY}/other` } } },
];
const RCTX_ANSWER = rpid(RELAY, shareN(69));
const statusWorld = Object.fromEntries(RCTX.map((item) => [`GET ${RELAY}/p/${item.share}/status`, item.answer]));
const statusFiles = {
  ...Object.fromEntries(RCTX.map((item) => [`data/received-pages/${item.id}.json`, rec(item.id, { shareId: item.share })])),
  ...rfile(RCTX_ANSWER, opened(RCTX_ANSWER, { shareId: shareN(69), status: 'answered', answer: { summary: 'Done', data: null, submittedAt: 1700000000000 }, expiresAt: 2000000000000 })),
  ...rfile(RA_HIDDEN, rec(RA_HIDDEN, { shareId: shareN(70), via: 'account', secrets: null, account: { ownAccountId: 'own', deviceId: 'dev', fromAccountId: 'from', senderLabel: 'Sender', contact: 'unconfirmed', pageKey: KEY, context: KEY, manifest: KEY } })),
};
scenes.push(
  scene('received-status', [
    ...RCTX.flatMap((item) => [post(`${R}/${item.id}/status`), get(`${R}/${item.id}`)]),
    post(`${R}/${RCTX_ANSWER}/status`),
    post(`${R}/${RA_HIDDEN}/status`),
    post(`${R}/${NO}/status`),
    post(`${R}/not-an-id/status`),
    get(`${R}/${RCTX[0]!.id}/status`),
    post(`${R}/${RCTX[0]!.id}/status?x=1`),
    head(`${R}/${RCTX[0]!.id}/status`),
    get(R),
  ], { files: statusFiles, world: statusWorld }),
);

const recRoleAsks: Ask[] = [
  get(`${R}/config`),
  get(R),
  post(R, { url: 'x' }),
  get(`${R}/${NO}`),
  get(`${R}/${NO}/document`),
  post(`${R}/${NO}/archive`, { archived: true }),
  post(`${R}/${NO}/status`),
  post(`${R}/${NO}/open`, { pin: PIN }),
  post(`${R}/${NO}/answer`, { summary: 'ok' }),
];
const byRole = (asks: Ask[]): Ask[] => roles.flatMap((as) => asks.map((ask) => ({ ...ask, as })));
scenes.push(
  scene('received-roles-a', byRole(recRoleAsks.slice(0, 4))),
  scene('received-roles-b', byRole(recRoleAsks.slice(4))),
);

const oddIds = [NO, `rp_${'0'.repeat(31)}`, `rp_${'0'.repeat(33)}`, `rp_a%2Fb`, `rp_a%20b`, '..', 'x'.repeat(300), '%D0%BA'];
scenes.push(
  scene('received-edge-read', [
    get(`${R}/config?x=1`), get(`${R}/config/`), head(`${R}/config`), post(`${R}/config`), send('PUT', `${R}/config`),
    get(`${R}?x=1`), get(`${R}/`), head(R), send('PUT', R), send('DELETE', R),
    ...oddIds.flatMap((id) => [get(`${R}/${id}`), get(`${R}/${id}/document`), head(`${R}/${id}`)]),
    get(`${R}/${NO}?x=1`), get(`${R}/${NO}/document/`),
  ]),
  scene('received-edge-write', [
    get(R), head(R), send('PUT', R), get(`${R}/?x=1`), post(`${R}/`),
    ...oddIds.slice(4, 6).flatMap((id) => [post(`${R}/${id}/archive`, { archived: true }), post(`${R}/${id}/status`), post(`${R}/${id}/open`, { pin: PIN }), post(`${R}/${id}/answer`, { summary: 'ok' })]),
    get(`${R}/${NO}/archive`), send('PUT', `${R}/${NO}/archive`, { archived: true }), head(`${R}/${NO}/archive`), post(`${R}/${NO}/archive/`, { archived: true }), post(`${R}/${NO}/archive?x=1`, { archived: true }), post(`${R}/${NO}/archive`, { archived: true }),
    get(`${R}/${NO}/status`), head(`${R}/${NO}/status`), send('PUT', `${R}/${NO}/status`), post(`${R}/${NO}/status/`), post(`${R}/${NO}/status?x=1`), post(`${R}/${NO}/status`),
    get(`${R}/${NO}/open`), send('PUT', `${R}/${NO}/open`, { pin: PIN }), head(`${R}/${NO}/open`), post(`${R}/${NO}/open/`, { pin: PIN }), post(`${R}/${NO}/open?x=1`, { pin: PIN }), post(`${R}/${NO}/open`, { pin: PIN }),
    get(`${R}/${NO}/answer`), send('PUT', `${R}/${NO}/answer`, { summary: 'ok' }), head(`${R}/${NO}/answer`), post(`${R}/${NO}/answer/`, { summary: 'ok' }), post(`${R}/${NO}/answer?x=1`, { summary: 'ok' }), post(`${R}/${NO}/answer`, { summary: 'ok' }),
  ]),
);

const RID_ENT = rpid(RELAY, shareN(81));
const RID_ENT_PUB = rpid(PUBLIC, shareN(82));
const entFiles = {
  ...rfile(RID_ENT, rec(RID_ENT, { shareId: shareN(81) })),
  ...rfile(RID_ENT_PUB, rec(RID_ENT_PUB, { shareId: shareN(82), base: PUBLIC, host: 'share.openchamber.dev' })),
};
scenes.push(
  scene('received-enterprise-off', [
    get(`${R}/config`),
    get(R),
    post(R, { url: linkOf(SHARE) }),
    get(`${R}/${RID_ENT}`),
    get(`${R}/${RID_ENT}/document`),
    post(`${R}/${RID_ENT}/archive`, { archived: true }),
    post(`${R}/${RID_ENT}/status`),
    post(`${R}/${RID_ENT}/open`, { pin: PIN }),
    post(`${R}/${RID_ENT}/open`, { pin: '12' }),
    post(`${R}/${RID_ENT}/answer`, { summary: 'ok' }),
    post(R, { url: 'x' }),
    get(`${R}/${NO}`),
    get(`${R}/${NO}/document`),
    post(`${R}/${NO}/status`),
    post(`${R}/${NO}/answer`, { summary: 'ok' }),
  ], { files: entFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }),
);
scenes.push(
  scene('received-enterprise-pinned', [
    get(`${R}/config`),
    get(R),
    get(`${R}/${RID_ENT}`),
    get(`${R}/${RID_ENT_PUB}`),
    get(`${R}/${RID_ENT_PUB}/document`),
    post(`${R}/${RID_ENT_PUB}/archive`, { archived: true }),
    post(`${R}/${RID_ENT_PUB}/status`),
    post(`${R}/${RID_ENT_PUB}/open`, { pin: PIN }),
    post(`${R}/${RID_ENT_PUB}/answer`, { summary: 'ok' }),
    post(`${R}/${RID_ENT}/archive`, { archived: true }),
    get(`${R}/${RID_ENT}`),
    post(R, { url: linkOf(SHARE, KEY, PUBLIC) }),
    post(R, { url: linkOf(SHARE2) }),
    post(R, { url: 'https://evil.test/p/' + SHARE + '#' + KEY }),
    post(R, { url: 'x' }),
    get(`${R}/${RID2}`),
    get(R),
    { restart: 'stop' },
    get(`${R}/${RID_ENT}`),
    get(R),
  ], { files: entFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: RELAY_WS } }),
);

const shareGoodFiles = files(
  gfile('call_ready', {
    summary: 'Pick a schema', documentState: 'ready',
    recipients: [member('r1', { label: 'Yulia', status: 'open', url: `${RELAY}/p/${SHARE}`, sentAt: 1700000000100, opens: [1700000000500, 1700000000600] })],
  }),
  ghtml('call_ready', '<p>Pick</p>'),
  gfile('call_done', {
    kind: 'page', expectAnswer: false, title: 'FYI', documentState: 'ready',
    recipients: [member('r1', { label: 'Denis', status: 'answered', shareId: null, url: `${RELAY}/p/${SHARE2}`, linkKey: KEY2, sentAt: 1700000000200, opens: [1700000000700], answeredAt: 1700000000800,
      answer: { summary: 'Looks good', data: { ok: true }, submittedAt: 1700000000800 }, delivery: { messageId: 'msg_scene0000001', delivered: true }, relayClosed: true })],
  }),
  ghtml('call_done', '<p>FYI</p>'),
);
scenes.push(
  scene('share-good', [
    get(base(S, 'call_ready')),
    get(`${base(S, 'call_ready')}/preview`),
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
    get(base(S, 'call_done')),
    ...frames('POST', `${base(S, 'call_ready')}/archive`, 'x'.repeat(17_000)),
    ...([null, 7, true, '', [], {}] as Json[]).map((archived) => post(`${base(S, 'call_ready')}/archive`, { archived })),
    post(`${base(S, 'call_ready')}/archive`, { archived: true }),
    get(base(S, 'call_ready')),
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
    post(`${base(S, 'call_ready')}/archive`, { archived: false }),
    get(base(S, 'call_ready')),
    get(`${SP}/sent`),
    { restart: 'stop' },
    get(base(S, 'call_ready')),
    get(`${base(S, 'call_ready')}/preview`),
    get(base(S, 'call_done')),
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
  ], { files: shareGoodFiles }),
);

const docFiles = files(
  gfile('call_doc', { title: 'Schema', summary: 'Pick', recipients: [accountMember('r1'), accountMember('r2', { label: 'Two', email: 'two@example.com' })] }),
  gfile('call_doc2', { title: 'Other', recipients: [accountMember()] }),
  gfile('call_late', { expiresAt: 1700000000000, recipients: [member('r1', { expiresAt: 1700000000000 })] }),
  gfile('call_mixed', { recipients: [member('r1', { expiresAt: 1700000000000 }), accountMember('r2')] }),
  gfile('call_done', { documentState: 'ready', recipients: [member('r1', { status: 'cancelled' })] }),
  ghtml('call_done', '<p>Done</p>'),
  gfile('call_draft', { kind: 'message', expectAnswer: true, message: 'Draft text', recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_recover', { documentState: 'ready', recipients: [accountMember()] }),
  gfile('call_htmlonly', { documentState: 'ready', recipients: [accountMember('r1', { status: 'failed', error: 'old' })] }),
  ghtml('call_htmlonly', '<p>Stored first</p>'),
);
scenes.push(
  scene('share-document', [
    ...frames('POST', `${base(S, 'call_doc')}/document`, 'x'.repeat(17_000)),
    ...([7, true, [], {}, null, '   ', '\n\t'] as Json[]).map((html) => post(`${base(S, 'call_doc')}/document`, { html })),
    post(`${base(S, 'call_doc')}/document`, { html: '<p>Pick</p>', title: 'Schema', source: { format: 'ui', text: 'root = Card([])', summary: 'Sum' } }),
    get(`${base(S, 'call_doc')}/preview`),
    get(base(S, 'call_doc')),
    post(`${base(S, 'call_doc')}/document`, { html: '<p>Again</p>' }),
    post(`${base(S, 'call_doc2')}/document`, { html: '<p>Two</p>', title: 7, source: [] }),
    get(base(S, 'call_doc2')),
    post(`${base(S, 'call_late')}/document`, { html: '<p>Late</p>' }),
    get(base(S, 'call_late')),
    post(`${base(S, 'call_mixed')}/document`, { html: '<p>Mixed</p>' }),
    get(base(S, 'call_mixed')),
    post(`${base(S, 'call_done')}/document`, { html: '<p>Again</p>' }),
    post(`${base(S, 'call_draft')}/document`, { html: '<p>Draft</p>' }),
    post(`${base(S, 'call_recover')}/document`, { html: '<p>Recovered</p>' }),
    get(`${base(S, 'call_recover')}/preview`),
    post(`${base(S, 'call_htmlonly')}/document`, { html: '<p>Ignored</p>' }),
    get(`${base(S, 'call_htmlonly')}/preview`),
    { restart: 'stop' },
    get(base(S, 'call_doc')),
    get(`${base(S, 'call_doc')}/preview`),
    get(base(S, 'call_mixed')),
  ], { files: docFiles }),
);

const msgFiles = files(
  gfile('call_msg', { kind: 'message', expectAnswer: false, message: 'Draft text', expiresAt: 1700000001000, recipients: [member('r1', { status: 'draft' }), member('r2', { status: 'draft' })] }),
  gfile('call_msg2', { kind: 'message', expectAnswer: false, message: 'Default', expiresAt: 1700000001000, recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_msg3', { kind: 'message', expectAnswer: false, message: 'Long', expiresAt: 1700000001000, recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_msg4', { kind: 'message', expectAnswer: false, message: 'Array', expiresAt: 1700000001000, recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_msg5', { kind: 'message', expectAnswer: false, message: 'No type', expiresAt: 1700000001000, recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_none', { recipients: [member('r1')] }),
  gfile('call_readydone', { kind: 'message', expectAnswer: false, message: 'Sent', recipients: [member('r1')] }),
);
scenes.push(
  scene('share-message-send', [
    post(`${base(S, 'call_none')}/send`, { message: 'x' }),
    post(`${base(S, 'call_readydone')}/send`, { message: 'x' }),
    ...([null, 7, true, '', '   ', [], {}, 'x'.repeat(20_001), 'я'.repeat(20_001)] as Json[]).map((message) => post(`${base(S, 'call_msg')}/send`, { message })),
    raw('POST', `${base(S, 'call_msg')}/send`, '{"message"'),
    raw('POST', `${base(S, 'call_msg')}/send`, '"x"'),
    raw('POST', `${base(S, 'call_msg')}/send`, `{"message":"ok","pad":"${'x'.repeat(135_000)}"}`),
    post(`${base(S, 'call_msg')}/send`, { message: '  Updated text  ' }),
    post(`${base(S, 'call_msg')}/send`, { message: 'Again' }),
    post(`${base(S, 'call_msg2')}/send`),
    get(base(S, 'call_msg')),
    get(base(S, 'call_msg2')),
    post(`${base(S, 'call_msg3')}/send`, { message: 'я'.repeat(20_000) }),
    get(base(S, 'call_msg3')),
    raw('POST', `${base(S, 'call_msg4')}/send`, '[]'),
    raw('POST', `${base(S, 'call_msg4')}/send`, 'null'),
    raw('POST', `${base(S, 'call_msg5')}/send`, '{"message":"No type"}', undefined),
    get(base(S, 'call_msg4')),
    get(base(S, 'call_msg5')),
    { restart: 'stop' },
    get(base(S, 'call_msg')),
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
  ], { files: msgFiles }),
);

const contactFiles = files(
  gfile('call_contact', {
    recipients: [
      member('r1'), accountMember('r2'), accountMember('r3', { status: 'no-account' }),
      accountMember('r4', { status: 'confirm' }), accountMember('r5', { status: 'failed', error: 'old' }),
      accountMember('r6', { status: 'open' }),
    ],
  }),
  gfile('call_contact_ready', { documentState: 'ready', recipients: [accountMember('r1', { status: 'draft' }), accountMember('r2', { status: 'open' })] }),
  ghtml('call_contact_ready', '<p>Ready</p>'),
);
scenes.push(
  scene('share-contact', [
    ...frames('POST', `${base(S, 'call_contact')}/recipients/r2/contact`, 'x'.repeat(17_000)),
    ...([null, 7, true, '', '   ', 'Use-link', 'use-link ', [], {}] as Json[]).map((action) => post(`${base(S, 'call_contact')}/recipients/r2/contact`, { action })),
    post(`${base(S, 'call_contact')}/recipients/r1/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r2/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r3/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r4/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r5/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r6/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact')}/recipients/r99/contact`, { action: 'use-link' }),
    post(`${base(S, 'call_contact_ready')}/recipients/r1/contact`, { action: 'use-link', extra: true }),
    post(`${base(S, 'call_contact_ready')}/recipients/r2/contact`, { action: 'use-link' }),
    get(base(S, 'call_contact')),
    get(base(S, 'call_contact_ready')),
    { restart: 'stop' },
    get(base(S, 'call_contact')),
    get(base(S, 'call_contact_ready')),
  ], { files: contactFiles }),
);

const cdFiles = files(
  gfile('call_cd', {
    recipients: [
      member('r1', { status: 'preparing' }), member('r2', { status: 'cancelled', relayClosed: true }),
      member('r3', { status: 'answered', answeredAt: 1700000000000, answer: { summary: 'Done', data: null, submittedAt: 1700000000000 }, delivery: { messageId: 'msg_scene0000002', delivered: true }, relayClosed: true }),
      member('r4', { status: 'expired' }), member('r5', { status: 'failed', error: 'old' }),
      member('r6', { status: 'open' }), accountMember('r7', { status: 'open' }), member('r8', { status: 'locked' }),
      member('r9', { status: 'answered', relayClosed: true, answer: { summary: 'Done', data: null, submittedAt: 1700000000000 }, delivery: { messageId: 'msg_scene0000003', delivered: true } }),
      member('r10', { status: 'draft' }),
    ],
  }),
  gfile('call_dis', {
    recipients: [
      member('r1', { status: 'open' }), member('r2', { status: 'expired' }),
      member('r3', { status: 'expired', dismissed: true }), member('r4', { status: 'draft' }),
      member('r5', { status: 'answered' }), member('r6', { status: 'cancelled' }),
      member('r7', { status: 'failed' }), member('r8', { status: 'preparing' }),
      member('r9', { status: 'locked' }),
    ],
  }),
);
scenes.push(
  scene('share-cancel-dismiss', [
    post(`${base(S, 'call_cd')}/recipients/r99/cancel`),
    post(`${base(S, 'missing')}/recipients/r1/cancel`),
    ...Array.from({ length: 10 }, (_v, i) => post(`${base(S, 'call_cd')}/recipients/r${i + 1}/cancel`, { ignored: true })),
    get(base(S, 'call_cd')),
    ...Array.from({ length: 9 }, (_v, i) => post(`${base(S, 'call_dis')}/recipients/r${i + 1}/dismiss`)),
    post(`${base(S, 'call_dis')}/recipients/r99/dismiss`),
    post(`${base(S, 'missing')}/recipients/r1/dismiss`),
    get(base(S, 'call_dis')),
    { restart: 'stop' },
    get(base(S, 'call_cd')),
    get(base(S, 'call_dis')),
  ], { files: cdFiles }),
);

const resendFiles = files(
  gfile('call_rs_prep', { recipients: [member('r1', { status: 'open' })] }),
  gfile('call_rs_ready', {
    documentState: 'ready',
    recipients: [
      member('r1', { status: 'answered', relayClosed: true, delivery: { messageId: 'msg_scene0000004', delivered: true }, answer: { summary: 'Done', data: null, submittedAt: 1700000000000 } }),
      member('r2', { status: 'cancelled', relayClosed: true }), member('r3', { status: 'draft' }),
    ],
  }),
  ghtml('call_rs_ready', '<p>Ready</p>'),
);
scenes.push(
  scene('share-resend-refusals', [
    post(`${base(S, 'missing')}/recipients/r1/resend`),
    post(`${base(S, 'call_rs_prep')}/recipients/r99/resend`),
    post(`${base(S, 'call_rs_prep')}/recipients/r1/resend`),
    post(`${base(S, 'call_rs_ready')}/recipients/r1/resend`),
    post(`${base(S, 'call_rs_ready')}/recipients/r2/resend`),
    post(`${base(S, 'call_rs_ready')}/recipients/r3/resend`),
    ...['%20', 'a%2Fb', '..', 'x'.repeat(300), '%D0%BA'].map((id) => post(`${base(S, 'call_rs_ready')}/recipients/${id}/resend`)),
    get(`${base(S, 'call_rs_ready')}/recipients/r1/resend`),
    post(`${base(S, 'call_rs_ready')}/recipients/r1/resend/`),
    post(`${base(S, 'call_rs_ready')}/recipients/r1/resend?x=1`),
    get(base(S, 'call_rs_prep')),
    get(base(S, 'call_rs_ready')),
  ], { files: resendFiles }),
);

const sentFiles = files(
  gfile('call_w1', { title: 'Wait Open', createdAt: 1700000010000, documentState: 'ready', expiresAt: 2000000000000, summary: 'Summary one',
    recipients: [
      member('r1', { label: 'Open', status: 'open', url: `${RELAY}/p/${SHARE}`, sentAt: 1700000010100, opens: [1700000010500, 1700000010600], expiresAt: 2000000000000 }),
      accountMember('r2', { label: 'Acc', email: 'a@example.com', status: 'locked', sentAt: 1700000010200 }),
      member('r3', { label: 'Draft', status: 'draft' }),
    ] }, S),
  ghtml('call_w1', '<p>W1</p>', S),
  gfile('call_w2', { sessionId: S2, title: 'No Answer', kind: 'page', expectAnswer: false, createdAt: 1700000020000, expiresAt: 2000000000000,
    recipients: [
      accountMember('r1', { label: 'Confirm', status: 'confirm', sentAt: 1700000020100 }),
      accountMember('r2', { label: 'No account', status: 'no-account', sentAt: 1700000020200 }),
      member('r3', { label: 'Open no answer', status: 'open', url: `${RELAY}/p/${SHARE2}`, sentAt: 1700000020300 }),
      member('r4', { label: 'Draft no answer', status: 'draft' }),
    ] }, S2),
  gfile('call_w3', { title: 'Expired Recent', createdAt: 1700000030000, expiresAt: NOW - 2 * 86400000,
    recipients: [
      member('r1', { label: 'Recent', status: 'expired', sentAt: 1700000030100, expiresAt: NOW - 2 * 86400000 }),
      member('r2', { label: 'Old', status: 'expired', sentAt: 1700000030200, expiresAt: NOW - 10 * 86400000 }),
      member('r3', { label: 'Dismissed', status: 'expired', dismissed: true, sentAt: 1700000030300, expiresAt: NOW - 2 * 86400000 }),
    ] }, S),
  gfile('call_w4', { title: 'Answered', createdAt: 1700000040000, archivedAt: 1700000041000, kind: 'message', message: 'Hi', summary: 'Four', expiresAt: 2000000000000,
    recipients: [
      member('r1', { label: 'Done', status: 'answered', url: `${RELAY}/p/${SHARE3}`, sentAt: 1700000040100, opens: [1700000040200], answeredAt: 1700000040300,
        answer: { summary: 'Done!', data: { secret: 'value' }, submittedAt: 1700000040300 }, delivery: { messageId: 'msg_scene0000005', delivered: true }, relayClosed: true }),
      member('r2', { label: 'Gone', status: 'cancelled', reached: true, sentAt: 1700000040150, relayClosed: true }),
      member('r3', { label: 'Failed', status: 'failed', error: 'Could not upload: x', sentAt: 1700000040170 }),
    ] }, S),
);
scenes.push(
  scene('share-list', [
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
    get(base(S, 'call_w1')),
    get(`${base(S, 'call_w1')}/preview`),
    get(base(S2, 'call_w2')),
    get(base(S, 'call_w3')),
    get(base(S, 'call_w4')),
    get(`${SP}/sent?x=1`),
    get(`${SP}/waiting?x=1`),
    { restart: 'stop' },
    get(`${SP}/sent`),
    get(`${SP}/waiting`),
    get(base(S, 'call_w1')),
    get(base(S, 'call_w4')),
    get(`${SP}/sent/`),
    get(`${SP}/waiting/`),
  ], { files: sentFiles }),
);

const W = '/api/openchamber/share-pages/walkthrough';
const wScope = 'project:working-tree:all';
const wKey = sha(wScope);
const wExpired = 'stale:scope';
const wExpiredKey = sha(wExpired);
const wId = 'w'.repeat(22);
const wFiles = {
  'data/share-pages/walkthroughs.json': {
    [wKey]: { id: wId, access: 'pin', expiresAt: 2000000000000, url: `${RELAY}/w/${wId}`, base: RELAY, key: KEY, pin: PIN, title: 'Published' },
    [wExpiredKey]: { id: 'e'.repeat(22), access: 'public', expiresAt: 1000000000000, url: `${RELAY}/w/${'e'.repeat(22)}`, base: RELAY, key: KEY2, pin: null, title: 'Expired' },
  },
};
const validCreate = { action: 'create', scope: 'new:scope', access: 'pin', hours: 24, title: 'T', html: '<p>x</p>' };
const wBad: Json[] = [
  null, [], 7, true, '', {}, { action: 'read' }, { scope: wScope }, { scope: '', action: 'read' }, { scope: 7, action: 'read' }, { scope: null, action: 'read' },
  { scope: 'x'.repeat(300), action: 'nope' }, { scope: 'new:scope', action: null },
  { ...validCreate, access: 'link' }, { ...validCreate, hours: 0 }, { ...validCreate, hours: 2 }, { ...validCreate, hours: 23 }, { ...validCreate, hours: 25 }, { ...validCreate, hours: 169 }, { ...validCreate, hours: '24' },
  { ...validCreate, title: 7 }, { ...validCreate, title: 't'.repeat(2049) }, { ...validCreate, html: '' }, { ...validCreate, html: 7 },
  { ...validCreate, action: 'update' }, { ...validCreate, action: 'update', id: 'short' }, { ...validCreate, action: 'revoke' }, { ...validCreate, action: 'revoke', id: 'short' },
  { scope: 'x'.repeat(16385), action: 'read' },
];
scenes.push(
  scene('share-walkthrough', [
    raw('POST', W, '{"action"'),
    raw('POST', W, '"x"'),
    post(W),
    ...wBad.map((body) => post(W, body)),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { scope: 'x'.repeat(16384), action: 'read' }),
    post(W, { scope: '   ', action: 'read', extra: 1 }),
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { scope: wExpired, action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: 'x'.repeat(22), title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: 'x'.repeat(22) }),
    post(W, { scope: 'new:scope', action: 'read', unknown: true }),
    post(`${W}?x=1`, { scope: 'new:scope2', action: 'read' }),
    post(`${W}/`, { scope: 'new:scope3', action: 'read' }),
    raw('POST', W, '{"action":"read","scope":"x"}', 'text/plain'),
    raw('POST', W, '{"action":"read","scope":"x"}'),
    raw('POST', W, `{"action":"read","pad":"${'x'.repeat(42_000_000)}"}`),
    get(W),
    head(W),
    { restart: 'stop' },
    post(W, { scope: wExpired, action: 'read' }),
    post(W, { scope: 'new:scope4', action: 'read' }),
  ], { files: wFiles }),
);

const woScope = 'other:scope';
const woKey = sha(woScope);
const woId = 'o'.repeat(22);
const wOtherFiles = {
  ...wFiles,
  'data/share-pages/walkthroughs.json': {
    ...(wFiles['data/share-pages/walkthroughs.json'] as Record<string, Json>),
    [woKey]: { id: woId, access: 'pin', expiresAt: 2000000000000, url: `https://other.example.com/w/${woId}`, base: 'https://other.example.com', key: KEY, pin: PIN, title: 'Other' },
  },
};
scenes.push(
  scene('walkthrough-enterprise-off', [
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { ...validCreate, scope: 'new:scope' }),
    post(W, { scope: wScope, action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: wId, title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: wId }),
    post(W, { scope: woScope, action: 'read' }),
    post(W, { action: 'read' }),
    post(W, {}),
    post(W, { scope: 'x', action: 'nope' }),
    post(W, { scope: 'x'.repeat(16385), action: 'read' }),
    post(W, { action: 'revoke' }),
    post(W, { scope: 'x', action: 'read' }),
    post(W, { scope: 'another', action: 'read' }),
    post(W, { scope: woScope, action: 'update', id: woId, title: 'T', html: '<p>x</p>' }),
    get(W),
  ], { files: wOtherFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }),
);
scenes.push(
  scene('walkthrough-enterprise-pinned', [
    post(W, { scope: 'new:scope', action: 'read' }),
    post(W, { scope: wScope, action: 'update', id: 'x'.repeat(22), title: 'T', html: '<p>x</p>' }),
    post(W, { scope: wScope, action: 'revoke', id: 'x'.repeat(22) }),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { scope: woScope, action: 'read' }),
    post(W, { scope: woScope, action: 'update', id: woId, title: 'T', html: '<p>x</p>' }),
    post(W, { scope: woScope, action: 'revoke', id: woId }),
    post(W, { scope: 'new:scope5', action: 'read' }),
    post(W, { scope: '', action: 'read' }),
    post(W, { scope: 'x', action: 'read' }),
    post(W, {}),
    post(W, { action: 'create', ...validCreate, scope: wScope }),
    post(W, { action: 'create', ...validCreate, scope: 'new:scope6' }),
    post(W, { scope: 'new:scope7', action: 'read' }),
    get(W),
  ], { files: wOtherFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: RELAY_WS } }),
);

const entShareFiles = files(
  gfile('call_e_unsent', { documentState: 'preparing', recipients: [member('r1')] }),
  gfile('call_e_sent', { documentState: 'ready', recipients: [member('r1', { status: 'open', url: `${RELAY}/p/${SHARE}`, sentAt: 1700000000100, reached: true })] }),
  ghtml('call_e_sent', '<p>Sent</p>'),
);
const entGroupRoutes = (call: string): Ask[] => [
  get(base(S, call)), get(`${base(S, call)}/preview`), post(`${base(S, call)}/archive`, { archived: true }),
  post(`${base(S, call)}/document`, { html: '<p>x</p>' }), post(`${base(S, call)}/recipients/r1/cancel`), post(`${base(S, call)}/recipients/r1/dismiss`),
  post(`${base(S, call)}/recipients/r1/resend`), post(`${base(S, call)}/recipients/r1/contact`, { action: 'use-link' }), post(`${base(S, call)}/send`, { message: 'x' }),
];
scenes.push(
  scene('share-enterprise-off', [
    get(`${SP}/sent`), get(`${SP}/waiting`),
    ...entGroupRoutes('call_e_unsent'),
    ...entGroupRoutes('call_e_sent'),
    ...entGroupRoutes('missing'),
  ], { files: entShareFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1' } }),
);
const pinnedFiles = files(
  gfile('call_p_allowed', { documentState: 'ready', recipients: [member('r1', { status: 'open', url: `${RELAY}/p/${SHARE}`, sentAt: 1700000000100, reached: true })] }),
  ghtml('call_p_allowed', '<p>Allowed</p>'),
  gfile('call_p_prep', { recipients: [accountMember()] }),
  gfile('call_p_msg', { kind: 'message', expectAnswer: false, message: 'Draft', createdAt: NOW, expiresAt: NOW + 1000, recipients: [member('r1', { status: 'draft' })] }),
  gfile('call_p_denied', { relayBase: PUBLIC, documentState: 'ready', recipients: [member('r1', { status: 'open', url: `${PUBLIC}/p/${SHARE}`, sentAt: 1700000000100, reached: true })] }),
  ghtml('call_p_denied', '<p>Denied</p>'),
  gfile('call_p_unsent', { relayBase: PUBLIC, documentState: 'preparing', recipients: [member('r1')] }),
);
scenes.push(
  scene('share-enterprise-pinned', [
    get(`${R}/config`),
    get(`${SP}/sent`), get(`${SP}/waiting`),
    get(base(S, 'call_p_allowed')), get(`${base(S, 'call_p_allowed')}/preview`),
    post(`${base(S, 'call_p_allowed')}/archive`, { archived: true }),
    get(base(S, 'call_p_allowed')),
    post(`${base(S, 'call_p_allowed')}/recipients/r1/cancel`),
    post(`${base(S, 'call_p_prep')}/document`, { html: '<p>Prep</p>' }),
    get(`${base(S, 'call_p_prep')}/preview`),
    post(`${base(S, 'call_p_msg')}/send`, { message: 'Sent' }),
    get(base(S, 'call_p_msg')),
    ...entGroupRoutes('call_p_denied'),
    ...entGroupRoutes('call_p_unsent'),
    get(`${SP}/sent`), get(`${SP}/waiting`),
    { restart: 'stop' },
    get(base(S, 'call_p_allowed')),
    get(`${SP}/sent`),
  ], { files: pinnedFiles, env: { OPENCHAMBER_ENTERPRISE_MODE: '1', OPENCHAMBER_RELAY_URL: RELAY_WS } }),
);

const shareRoleAsks: Ask[] = [
  get(`${SP}/waiting`), get(`${SP}/sent`), get(base(S, 'missing')), get(`${base(S, 'missing')}/preview`),
  post(`${base(S, 'missing')}/archive`, { archived: true }), post(`${base(S, 'missing')}/document`, { html: '<p>x</p>' }),
  post(`${base(S, 'missing')}/recipients/r1/cancel`), post(`${base(S, 'missing')}/recipients/r1/dismiss`),
  post(`${base(S, 'missing')}/recipients/r1/resend`), post(`${base(S, 'missing')}/recipients/r1/contact`, { action: 'use-link' }),
  post(`${base(S, 'missing')}/send`, { message: 'x' }), post(W, { action: 'read', scope: 'missing:scope' }),
];
scenes.push(
  scene('share-roles-a', byRole(shareRoleAsks.slice(0, 4))),
  scene('share-roles-b', byRole(shareRoleAsks.slice(4, 8))),
  scene('share-roles-c', byRole(shareRoleAsks.slice(8, 12))),
);

scenes.push(
  scene('share-edge-collections', [
    get(`${SP}/waiting?x=1&x=2`), get(`${SP}/waiting/`), head(`${SP}/waiting`), post(`${SP}/waiting`), send('PUT', `${SP}/waiting`),
    get(`${SP}/sent?x=1&x=2`), get(`${SP}/sent/`), head(`${SP}/sent`), post(`${SP}/sent`), send('DELETE', `${SP}/sent`),
    get(W), get(`${W}/`), get(`${W}?x=1`), head(W), send('PUT', W, { action: 'read', scope: 'x' }),
    post(`${W}/`, { action: 'read', scope: 'edge:1' }), post(`${W}?x=1`, { action: 'read', scope: 'edge:2' }),
    head(`${W}/`),
  ]),
  scene('share-edge-group', [
    get(`${base(S, 'missing')}?x=1`), get(`${base(S, 'missing')}/`), head(base(S, 'missing')), send('PUT', base(S, 'missing')),
    get(base('a%2Fb', 'c%20d')), get(base('%D0%BA', 'x'.repeat(300))), get(base('ses_missing', 'call_missing')),
    get(`${base(S, 'missing')}/preview?x=1`), get(`${base(S, 'missing')}/preview/`), head(`${base(S, 'missing')}/preview`), post(`${base(S, 'missing')}/preview`),
    post(`${base(S, 'missing')}/archive?x=1`, { archived: true }), post(`${base(S, 'missing')}/archive/`, { archived: true }), get(`${base(S, 'missing')}/archive`), head(`${base(S, 'missing')}/archive`), send('PUT', `${base(S, 'missing')}/archive`, { archived: true }),
    post(`${base(S, 'missing')}/archive`, { archived: true }),
    post(`${base(S, 'missing')}/document?x=1`, { html: '<p>x</p>' }), post(`${base(S, 'missing')}/document/`, { html: '<p>x</p>' }), get(`${base(S, 'missing')}/document`), head(`${base(S, 'missing')}/document`), send('PUT', `${base(S, 'missing')}/document`, { html: '<p>x</p>' }),
    post(`${base('a%2Fb', 'c%20d')}/document`, { html: '<p>x</p>' }),
  ]),
  scene('share-edge-recipients', [
    ...['cancel', 'dismiss', 'resend'].flatMap((action) => [
      get(`${base(S, 'missing')}/recipients/r1/${action}`), head(`${base(S, 'missing')}/recipients/r1/${action}`), send('PUT', `${base(S, 'missing')}/recipients/r1/${action}`),
      post(`${base(S, 'missing')}/recipients/r1/${action}/`), post(`${base(S, 'missing')}/recipients/r1/${action}?x=1`),
      ...['%20', 'a%2Fb', '..', 'x'.repeat(300), '%D0%BA'].map((id) => post(`${base(S, 'missing')}/recipients/${id}/${action}`)),
    ]),
    get(`${base(S, 'missing')}/recipients/r1/contact`), head(`${base(S, 'missing')}/recipients/r1/contact`), post(`${base(S, 'missing')}/recipients/r1/contact/`, { action: 'use-link' }), post(`${base(S, 'missing')}/recipients/r1/contact?x=1`, { action: 'use-link' }),
    get(`${base(S, 'missing')}/send`), head(`${base(S, 'missing')}/send`), send('PUT', `${base(S, 'missing')}/send`, { message: 'x' }), post(`${base(S, 'missing')}/send/`, { message: 'x' }), post(`${base(S, 'missing')}/send?x=1`, { message: 'x' }),
  ]),
);

const bigFiles = files(
  gfile('call_big', { recipients: [accountMember()] }),
  gfile('call_big2', { recipients: [accountMember()] }),
);
scenes.push(
  scene('share-document-limits', [
    post(`${base(S, 'call_big')}/document`, { html: 'x'.repeat(33_554_400) }),
    post(`${base(S, 'call_big2')}/document`, { html: 'x'.repeat(33_554_300), title: 'T', source: { format: 'html', text: 'y'.repeat(200_000) } }),
    raw('POST', `${base(S, 'call_big2')}/document`, `{"html":"${'x'.repeat(42_000_000)}"}`),
    post(`${base(S, 'call_big2')}/document`, { message: 'x', pad: 'x'.repeat(1_000_000) }),
    raw('POST', `${base(S, 'call_big')}/document`, '{"html"'),
    raw('POST', `${base(S, 'call_big')}/document`, '"x"'),
    raw('POST', `${base(S, 'call_big')}/document`, '{"html":"<p>x</p>"}', undefined),
    post(`${base(S, 'call_big')}/document`, { html: 7 }),
    post(`${base(S, 'call_big')}/document`, { html: [] }),
    post(`${base(S, 'call_big')}/document`, { html: {} }),
    get(base(S, 'call_big')),
    get(`${base(S, 'call_big')}/preview`),
    get(base(S, 'call_big2')),
    get(`${base(S, 'call_big2')}/preview`),
    get(`${base(S, 'missing')}/preview`),
  ], { files: bigFiles }),
);

const missingSteps: Step[] = [
  get(`${R}/config`), get(R), get(`${R}/${NO}`), get(`${R}/${NO}/document`), post(`${R}/${NO}/archive`, { archived: true }), post(`${R}/${NO}/status`), post(`${R}/${NO}/open`, { pin: PIN }), post(`${R}/${NO}/answer`, { summary: 'ok' }),
  get(`${SP}/sent`), get(`${SP}/waiting`), get(base(S, 'missing')), get(`${base(S, 'missing')}/preview`), post(`${base(S, 'missing')}/archive`, { archived: true }), post(`${base(S, 'missing')}/document`, { html: '<p>x</p>' }), post(`${base(S, 'missing')}/send`, { message: 'x' }), post(`${base(S, 'missing')}/recipients/r1/contact`, { action: 'use-link' }),
  post(W, { action: 'read', scope: 'missing:scope' }), get(`${SP}/sent`), get(R),
];
scenes.push(scene('files-missing', missingSteps));

const badGroup = (n: string) => `data/share-pages/sp_${n.repeat(32)}.json`;
const badRec = (n: string) => `data/received-pages/rp_${n.repeat(32)}.json`;
const malformedFiles = {
  [badGroup('1')]: '{broken', [badGroup('2')]: '[]', [badGroup('3')]: { version: 2 },
  [badRec('1')]: '{broken', [badRec('2')]: '[]', [badRec('3')]: { version: 2 },
  'data/share-pages/walkthroughs.json': '{broken',
  'data/share-pages/contacts.json': '{not read by this store',
};
scenes.push(
  scene('files-malformed', [
    get(`${SP}/sent`), get(`${SP}/waiting`),
    get(R),
    post(W, { action: 'read', scope: 'missing:scope' }),
    get(`${base(S, 'missing')}`),
    ...['1', '2', '3'].flatMap((n) => [get(`${R}/rp_${n.repeat(32)}`), get(`${base(S, `sp_${n.repeat(32)}`)}`)]),
    get(`${SP}/sent`), get(R),
    post(W, { action: 'read', scope: 'missing:scope2' }),
    get(R),
  ], { files: malformedFiles }),
);

const HAND_CALL = 'call_hand';
const RID_HAND = rpid(RELAY, shareN(91));
const handGroupFile = gfile(HAND_CALL, {
  documentState: 'ready', extraTop: 'remove', archivedAt: null,
  recipients: [member('r1', { status: 'open', url: `${RELAY}/p/${SHARE}`, sentAt: 1700000000100, extraRec: 1 })],
});
const handGroup = handGroupFile[`data/share-pages/${gid(S, HAND_CALL)}.json`] as Record<string, Json>;
handGroup.extraTop = 'remove';
const handFiles = {
  [`data/share-pages/${gid(S, HAND_CALL)}.json`]: { ...handGroup, extraTop: 'remove' },
  'data/share-pages/contacts.json': { keep: 1 },
  [`data/received-pages/${RID_HAND}.json`]: {
    ...rec(RID_HAND, { shareId: shareN(91), extraRec: 1, secrets: secrets(), title: 'Hand', source: { format: 'ui', text: 'Card', summary: 'Sum', extraSource: 1 }, answer: { summary: 'A', data: { x: 1 }, submittedAt: 1700000000000 } }),
  },
  [`data/received-pages/${RID_HAND}.html`]: '<p>Hand</p>',
};
scenes.push(
  scene('files-hand-edited', [
    get(base(S, HAND_CALL)),
    get(`${SP}/sent`),
    get(`${R}/${RID_HAND}`),
    get(R),
    post(`${base(S, HAND_CALL)}/archive`, { archived: true }),
    post(`${R}/${RID_HAND}/archive`, { archived: true }),
    get(base(S, HAND_CALL)),
    get(`${R}/${RID_HAND}`),
    { restart: 'stop' },
    get(base(S, HAND_CALL)),
    get(`${SP}/sent`),
    get(`${R}/${RID_HAND}`),
    get(R),
    post(`${base(S, HAND_CALL)}/archive`, { archived: false }),
    post(`${R}/${RID_HAND}/archive`, { archived: false }),
    get(`${base(S, HAND_CALL)}/preview`),
    get(`${R}/${RID_HAND}/document`),
  ], { files: handFiles }),
);
