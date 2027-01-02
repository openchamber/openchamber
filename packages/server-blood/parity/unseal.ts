// Opens what a server sends to phones and browsers, so two servers can be compared although every
// send has its own key, nonce, time and signature. A signature that does not fit is shown as such.
import { clockShift } from './clock.ts';
import { createDecipheriv, createECDH, createHash, createHmac, createPrivateKey, createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import type { Json } from './model.ts';

const digest = (text: string) => createHash('sha256').update(text).digest();
const ecdh = createECDH('prime256v1');
// Invented keys: nobody subscribes with them.
ecdh.setPrivateKey(digest('parity subscriber'));
const auth = digest('parity auth').subarray(0, 16);
export const subscriber = { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') };
export const pushKey = digest('parity phone').toString('base64');
const jwkOf = (name: string) => {
  const pair = createECDH('prime256v1');
  pair.setPrivateKey(digest(name));
  const point = pair.getPublicKey();
  const x = point.subarray(1, 33).toString('base64url'), y = point.subarray(33).toString('base64url');
  return { d: pair.getPrivateKey('base64url'), x, y, point: point.toString('base64url') };
};
const own = jwkOf('parity vapid'), relay = jwkOf('parity relay'), seal = jwkOf('parity encryption');
// The key a person would take from Apple, as its file says it.
export const appleKey = (() => { const { d, x, y } = jwkOf('parity apple'); return createPrivateKey({ key: { crv: 'P-256', d, kty: 'EC', x, y }, format: 'jwk' }).export({ type: 'pkcs8', format: 'pem' }).toString(); })();
const pair = ({ d, x, y }: typeof relay) => ({ privateJwk: { crv: 'P-256', d, kty: 'EC', x, y }, publicJwk: { crv: 'P-256', kty: 'EC', x, y } });
export const vapidKeys = { publicKey: own.point, privateKey: own.d };
export const identity = { signingKey: pair(relay), encryptionKey: pair(seal) };

const hkdf = (salt: Buffer, secret: Buffer, info: Buffer, size: number) => createHmac('sha256', createHmac('sha256', salt).update(secret).digest()).update(info).update(Buffer.from([1])).digest().subarray(0, size);
const open = (key: Buffer, nonce: Buffer, sealed: Buffer) => {
  const plain = createDecipheriv('aes-256-gcm'.replace('256', String(key.length * 8)) as 'aes-256-gcm', key, nonce);
  plain.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([plain.update(sealed.subarray(0, -16)), plain.final()]);
};
const json = (text: string): Json => { try { return JSON.parse(text) as Json; } catch { return text; } };
// RFC 8291.
function web(body: Buffer): Json {
  const salt = body.subarray(0, 16), size = body[20] ?? 0, sender = body.subarray(21, 21 + size);
  const ikm = hkdf(auth, ecdh.computeSecret(sender), Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]), 32);
  const plain = open(hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12), body.subarray(21 + size));
  return json(plain.subarray(0, plain.lastIndexOf(2)).toString());
}
const signed = (jwk: JsonWebKey, text: string, signature: string) => verify('sha256', Buffer.from(text), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
const near = (value: Json | undefined, want: number, room: number) => (typeof value === 'number' && Math.abs(value - want) < room ? '<in time>' : value ?? null);
function token(text: string, jwk?: JsonWebKey): Json {
  const [head = '', claims = '', signature = ''] = text.split('.');
  const body = json(Buffer.from(claims, 'base64url').toString()) as Record<string, Json>;
  // Blood signs these in Go, which asks the kernel for the time and does not see the fixed clock of the stand.
  const now = Date.now() / 1000, real = now - clockShift() / 1000;
  const due = (value: Json | undefined, after: number, room: number) => (near(value, real + after, room) === '<in time>' ? '<in time>' : near(value, now + after, room));
  if ('exp' in body) body.exp = due(body.exp, 43_200, 120);
  if ('iat' in body) body.iat = due(body.iat, 0, 4000);
  return { head: json(Buffer.from(head, 'base64url').toString()), body, ...(jwk ? { signed: signed(jwk, `${head}.${claims}`, signature) } : {}) };
}
const sealedText = (text: string): Json => { try { const raw = Buffer.from(text.slice(3), 'base64'); return json(open(Buffer.from(pushKey, 'base64'), raw.subarray(0, 12), raw.subarray(12)).toString()); } catch { return 'cannot be opened'; } };
// A phone of the account has its own key pair, and the seal names the server and the phone.
export const accountPhone = { kty: 'EC', crv: 'P-256', x: jwkOf('parity account phone').x, y: jwkOf('parity account phone').y };
const accountText = (text: string, device: string): Json => { try {
  const raw = Buffer.from(text.slice(3), 'base64'), own = createECDH('prime256v1');
  own.setPrivateKey(digest('parity account phone'));
  const sealed = raw.subarray(77), plain = createDecipheriv('aes-256-gcm', hkdf(Buffer.alloc(32), own.computeSecret(raw.subarray(0, 65)), Buffer.from('openchamber-push-v2'), 32), raw.subarray(65, 77));
  plain.setAAD(Buffer.from(`inst_parity.${device}`));
  plain.setAuthTag(sealed.subarray(-16));
  return json(Buffer.concat([plain.update(sealed.subarray(0, -16)), plain.final()]).toString());
} catch { return 'cannot be opened'; } };
// The times that number notices.
export const stamps = (value: Json): Json => JSON.parse(JSON.stringify(value).replace(/("(?:nid|nativeNid)":")\d{13}"/g, '$1<nid>"').replace(/@1[78]\d{11}(?=[",])/g, '@<nid>')) as Json;

export function unseal(item: { method: string; url: string; headers: Record<string, string>; body: string }) {
  const headers: Record<string, Json> = { ...item.headers };
  let body = json(item.body);
  const vapid = /^vapid t=([^,]+), ?k=(.+)$/.exec(item.headers.authorization ?? '');
  if (vapid) {
    const point = Buffer.from(vapid[2] ?? '', 'base64url');
    headers.authorization = { token: token(vapid[1] ?? '', { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }), key: vapid[2] ?? '' };
    try { body = web(Buffer.from(item.body.slice(7), 'base64')); } catch { body = 'cannot be opened'; }
  }
  if (/push\.apple\.com/.test(item.url)) headers.authorization = token((item.headers.authorization ?? '').replace(/^bearer /, ''), { kty: 'EC', crv: 'P-256', x: jwkOf('parity apple').x, y: jwkOf('parity apple').y });
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const fields = body as Record<string, Json>;
    const data = (fields.data && typeof fields.data === 'object' ? fields.data : fields) as Record<string, Json>;
    if (Array.isArray(fields.notifications)) for (const row of fields.notifications as Record<string, Json>[]) row.sealed = accountText(row.sealed as string, row.deviceId as string);
    if (typeof data.enc === 'string') data.enc = sealedText(data.enc);
    if (fields.sig && fields.publicKeyJwk) {
      const jwk = fields.publicKeyJwk as Record<string, string>;
      const tokens = [...(fields.tokens as string[] | undefined ?? [])].sort().join(',');
      const text = item.url.endsWith('/register-token') && !item.url.endsWith('/unregister-token') ? `${fields.ts}.${fields.token}.${fields.platform}` : item.url.endsWith('/unregister-token') ? `unregister.${fields.ts}.${fields.token}`
        : item.url.endsWith('/clear') ? `${fields.ts}.${tokens}.clear.${(fields.tags as string[]).join(',')}` : `${fields.ts}.${tokens}.${fields.title}`;
      fields.sig = signed({ ...jwk } as JsonWebKey, text, fields.sig as string);
      fields.ts = near(fields.ts, Date.now(), 60_000);
      // Every server of a stand may have its own identity already.
      const server = createHash('sha256').update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest('base64url');
      if (data.serverId === server) data.serverId = '<this server>';
      fields.publicKeyJwk = { ...jwk, x: '<x>', y: '<y>' };
    }
  }
  return { request: `${item.method} ${item.url}`, headers: headers as Json, body: stamps(body), ...((item as { proxy?: boolean }).proxy ? { proxy: true } : {}) };
}
