import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';

import envelopeVectors from '../vectors/envelope.json' with { type: 'json' };
import headVectors from '../vectors/head.json' with { type: 'json' };
import kdfVectors from '../vectors/kdf.json' with { type: 'json' };
import objectIdVectors from '../vectors/object-id.json' with { type: 'json' };
import recoveryVectors from '../vectors/recovery.json' with { type: 'json' };
import wrapVectors from '../vectors/wrap.json' with { type: 'json' };

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64url'));
const text = (value: string) => new Uint8Array(Buffer.from(value, 'utf8'));
const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const len16 = (part: Uint8Array) => new Uint8Array([part.length >> 8, part.length & 0xff]);
const aadOf = (label: string, ...fields: Uint8Array[]) => join(...[text(label), ...fields].flatMap((field) => [len16(field), field]));
const be32 = (value: number) => new Uint8Array([value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
const sha = (data: Uint8Array) => new Uint8Array(createHash('sha256').update(data).digest());
const ctxOf = (keyspace: string, incarnation: string) => join(text(keyspace), new Uint8Array([0]), text(incarnation));

const hkdf = async (ikm: Uint8Array, salt: Uint8Array, info: string, algorithm: AesKeyGenParams | HmacKeyGenParams, usages: KeyUsage[]) => {
  const material = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: text(info) }, material, algorithm, false, usages);
};

describe('byte formats read the way the plan describes them', () => {
  test('E1 plain envelope', async () => {
    const entry = envelopeVectors.cases.find((candidate) => candidate.name === 'plain')!;
    const envelope = bytes(entry.envelope);
    expect(envelope[0]).toBe(1);
    expect(envelope[1]).toBe(0);
    expect(Buffer.from(envelope.subarray(2, 6)).readUInt32BE(0)).toBe(1);
    const key = await hkdf(bytes(envelopeVectors.adk['1']), ctxOf(envelopeVectors.keyspace, envelopeVectors.incarnation), 'openchamber-account-v1 data profile', { name: 'AES-GCM', length: 256 }, ['decrypt']);
    const additionalData = aadOf('openchamber-account-v1 object', envelope.subarray(0, 6), text(envelopeVectors.keyspace), text(envelopeVectors.incarnation), text('profile'), text(entry.oid));
    const frame = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.subarray(6, 18), additionalData }, key, envelope.subarray(18)));
    const headerLength = Buffer.from(frame).readUInt32BE(0);
    expect(JSON.parse(Buffer.from(frame.subarray(4, 4 + headerLength)).toString('utf8'))).toEqual(entry.header);
    expect(Buffer.from(frame.subarray(4 + headerLength)).toString('base64url')).toBe(entry.body);
    expect(Buffer.from(sha(envelope)).toString('base64url')).toBe(entry.digest);
  });

  test('E1 padded envelope fills a 256-byte block', async () => {
    const entry = envelopeVectors.cases.find((candidate) => candidate.name === 'padded')!;
    const envelope = bytes(entry.envelope);
    expect(envelope[1]).toBe(2);
    expect((envelope.length - 18 - 16) % 256).toBe(0);
  });

  test('W1 sealed grant', async () => {
    const entry = wrapVectors.cases[0]!;
    const wrap = bytes(entry.wrap);
    expect([wrap[0], wrap[1]]).toEqual([1, 1]);
    const ephemeral = wrap.subarray(2, 67);
    const recipientPub = bytes(wrapVectors.recipient.encPub);
    const privateKey = await crypto.subtle.importKey('jwk', wrapVectors.recipient.encJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const peer = await crypto.subtle.importKey('raw', ephemeral, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const z = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256));
    const key = await hkdf(z, sha(join(wrap.subarray(0, 2), ephemeral, recipientPub)), 'openchamber-account-v1 wrap device-key', { name: 'AES-GCM', length: 256 }, ['decrypt']);
    const additionalData = aadOf('openchamber-account-v1 wrap', text('device-key'), text(wrapVectors.keyspace), text(wrapVectors.incarnation), be32(wrapVectors.generation),
      text(Buffer.from(sha(recipientPub)).toString('base64url')), new Uint8Array(0));
    const payload = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: wrap.subarray(67, 79), additionalData }, key, wrap.subarray(79));
    expect(JSON.parse(Buffer.from(payload).toString('utf8'))).toEqual({
      v: 1, keyspace: wrapVectors.keyspace, incarnation: wrapVectors.incarnation, generation: wrapVectors.generation, key: wrapVectors.key, head: wrapVectors.head,
    });
  });

  test('head signature covers the labelled head bytes', async () => {
    const head = headVectors.chain[0]!;
    const publicKey = await crypto.subtle.importKey('raw', bytes(headVectors.devices.a.signPub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const message = aadOf('openchamber-account-v1 head', bytes(head.bytes));
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, bytes(head.signature), message)).toBe(true);
    expect(Buffer.from(sha(bytes(head.bytes))).toString('base64url')).toBe(head.digest);
  });

  test('key commitment and object id', async () => {
    const entry = kdfVectors.keyCommits[1]!;
    const commitKey = await hkdf(bytes(entry.adk), ctxOf(kdfVectors.keyspace, kdfVectors.incarnation), 'openchamber-account-v1 key commit', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']);
    expect(Buffer.from(await crypto.subtle.sign('HMAC', commitKey, be32(entry.generation))).toString('base64url')).toBe(entry.keyCommit);
    const oidCase = objectIdVectors.cases[1]!;
    const idKey = await hkdf(bytes(objectIdVectors.idKey), ctxOf(objectIdVectors.keyspace, objectIdVectors.incarnation), `openchamber-account-v1 id ${oidCase.namespace}`, { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', idKey, text(oidCase.key)));
    expect(Buffer.from(mac.subarray(0, 16)).toString('base64url')).toBe(oidCase.oid);
  });

  test('recovery kit checksum', () => {
    const chars = recoveryVectors.kit.replace('OCRK1-', '').replaceAll('-', '');
    const digest = sha(join(text('openchamber-account-v1 kit check'), text(chars.slice(0, 28))));
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const bits = (digest[0]! << 12) | (digest[1]! << 4) | (digest[2]! >> 4);
    const check = [15, 10, 5, 0].map((shift) => alphabet[(bits >> shift) & 31]).join('');
    expect(chars.slice(28)).toBe(check);
  });
});
