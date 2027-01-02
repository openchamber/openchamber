import { createCipheriv, createHash, hkdfSync } from 'node:crypto';
import type { Json } from '../../model.ts';
import type { Ask, Role, Scene, Step } from '../play.ts';

export const S = 'ses_scene0001';
export const S2 = 'ses_scene0002';
export const RELAY = 'https://relay.example.com';
export const RELAY_WS = 'wss://relay.example.com/ws';
export const PUBLIC = 'https://share.openchamber.dev';
export const settings = { privateRelay: { enabled: false, relayUrl: RELAY_WS } };
export const R = '/api/openchamber/received-pages';
export const SP = '/api/openchamber/share-pages';
export const base = (session = S, call = 'call_missing') => `/api/openchamber/sessions/${session}/share-pages/${call}`;
export const NO = `rp_${'0'.repeat(32)}`;
export const PIN = '482915';
export const KEY = Buffer.from([...Array(32).keys()]).toString('base64url');
export const KEY2 = Buffer.from([...Array(32).keys()].map((i) => 255 - i)).toString('base64url');
export const SHARE = 'AbCdEfGhIjKlMnOpQrStUv';
export const SHARE2 = 'ZyXwVuTsRqPoNmLkJiHgFe';
export const SHARE3 = 'AbCdEfGhIjKlMnOpQrStUw';
export const shareN = (n: number) => `O${String(n).padStart(2, '0')}${'X'.repeat(19)}`;
export const sha = (text: string) => createHash('sha256').update(text).digest('hex');
export const rpid = (b: string, id: string) => `rp_${sha(`${b}\u0000${id}`).slice(0, 32)}`;
export const RID = rpid(RELAY, SHARE);
export const RID2 = rpid(RELAY, SHARE2);
export const RID3 = rpid(RELAY, SHARE3);
export const gid = (session: string, call: string) => `sp_${sha(`${session}\u0000${call}`).slice(0, 32)}`;

export const derive = (info: string, key = KEY, pin = PIN) => Buffer.from(hkdfSync('sha256', Buffer.from(key, 'base64url'), Buffer.from(pin), Buffer.from(info), 32));
export const secrets = (key = KEY, pin = PIN) => ({ auth: derive('openchamber-share-v1 auth', key, pin).toString('base64url'), enc: derive('openchamber-share-v1 enc', key, pin).toString('base64url') });
export const sealDoc = (doc: Json, key = KEY, pin = PIN) => {
  const iv = Buffer.from([...Array(12).keys()]);
  const cipher = createCipheriv('aes-256-gcm', derive('openchamber-share-v1 enc', key, pin), iv);
  cipher.setAAD(Buffer.from('openchamber-share-v1 document'));
  const ct = Buffer.concat([cipher.update(JSON.stringify(doc), 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, ct, cipher.getAuthTag()]).toString('base64');
};
export const DOC = { v: 1, title: ' Pick a schema ', html: '<p>Pick</p>', source: { format: 'ui', text: 'root = Card([])', summary: null } };
export const BLOB = sealDoc(DOC);
export const BLOB_LONG = sealDoc({ v: 1, title: 'Long', html: '<p>Long</p>', source: { format: 'html', text: 'x'.repeat(200_005), summary: 's'.repeat(505) } });
export const BLOB_NOSOURCE = sealDoc({ v: 1, title: '   ', html: '<p>Plain</p>', source: { format: 'nope', text: 7 } });

export const NOW = Date.now();
export const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
export const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => {
  const ask: Ask = { method, path };
  if (body !== undefined) ask.body = body;
  return { ...ask, ...more };
};
export const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
export const raw = (method: string, path: string, text: string, type?: string, more: Partial<Ask> = {}): Ask => {
  const ask: Ask = { method, path, raw: text };
  if (type !== undefined) ask.type = type;
  return { ...ask, ...more };
};
export const head = (path: string, more: Partial<Ask> = {}): Ask => send('HEAD', path, undefined, more);
export const frames = (method: string, path: string, pad = 'x'.repeat(17_000)): Ask[] => [raw(method, path, '[]'), raw(method, path, 'null'), raw(method, path, '{"a"'), raw(method, path, '"x"'), raw(method, path, ''), raw(method, path, '{}', undefined), raw(method, path, '{}', 'text/plain'), raw(method, path, '{}', 'application/json; charset=utf-8'), send(method, path), send(method, path, { pad })];
export const roles: Role[] = ['owner', 'none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'];
export const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `pages-${id}`, steps, settings, watch: ['^share-pages/', '^received-pages/'], ...more });
export const worldStatus = (id: string, answer: Json) => ({ [`GET ${RELAY}/p/${id}/status`]: answer });
export const worldOpen = (id: string, answer: Json) => ({ [`POST ${RELAY}/p/${id}/open`]: answer });
export const OK_OPEN = { status: 200, base64: BLOB, headers: { 'content-type': 'application/octet-stream' } };

export const rec = (id: string, more: Record<string, Json> = {}): Json => ({
  version: 1, id, base: RELAY, shareId: SHARE, host: 'relay.example.com', linkKey: KEY, secrets: null,
  createdAt: 1700000000000, archivedAt: null, updatedAt: 1700000000000, status: 'open', kind: null, wantsAnswer: false,
  expiresAt: null, attemptsLeft: null, title: null, source: null, answer: null, via: 'link', account: null, ...more,
});
export const opened = (id = RID, more: Record<string, Json> = {}): Json => rec(id, { secrets: secrets(), kind: 'questionnaire', wantsAnswer: true, expiresAt: 2000000000000, attemptsLeft: null, title: 'Pick a schema', source: DOC.source, ...more });
export const rfile = (id: string, value: Json) => ({ [`data/received-pages/${id}.json`]: value });
export const rhtml = (id: string, html = '<p>Pick</p>') => ({ [`data/received-pages/${id}.html`]: html });

export const acctFields = { ownAccountId: null, contactAccountId: null, shareId: null, pageKey: null, context: null, manifest: null, wrappedDeviceIds: [], wraps: {}, signature: null, posted: false, attempted: false, sealedOnDisk: false };
export const member = (id = 'r1', more: Record<string, Json> = {}): Json => ({
  recipientId: id, label: `Person ${id}`, pin: PIN, linkKey: KEY, shareId: null, url: null, status: 'preparing',
  opens: [], answeredAt: null, answer: null, delivery: null, relayClosed: false, error: null, via: 'link', email: null, account: null, ...more,
});
export const accountMember = (id = 'r1', more: Record<string, Json> = {}): Json => member(id, { label: 'Account person', via: 'account', email: 'user@example.com', account: { ...acctFields }, ...more });
export const group = (call: string, more: Record<string, Json> = {}, session = S): Json => ({
  version: 1, id: gid(session, call), sessionId: session, callId: call, title: 'Review', kind: 'questionnaire', expectAnswer: true, summary: null,
  createdAt: 1700000000000, archivedAt: null, expiresAt: 2000000000000, relayBase: RELAY, documentState: 'preparing', recipients: [member()], ...more,
});
export const gfile = (call: string, more: Record<string, Json> = {}, session = S) => ({ [`data/share-pages/${gid(session, call)}.json`]: group(call, more, session) });
export const ghtml = (call: string, html = '<p>Pick</p>', session = S) => ({ [`data/share-pages/${gid(session, call)}.html`]: html });
export const files = (...parts: Record<string, Json>[]) => Object.assign({}, ...parts);
export const W = '/api/openchamber/share-pages/walkthrough';
