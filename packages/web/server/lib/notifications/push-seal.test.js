import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openPushContent, parsePushKey, sealPushContent, sealPushContentV2 } from './push-seal.js';

describe('push seal', () => {
  it('round-trips and never repeats a nonce', () => {
    const key = crypto.randomBytes(32).toString('base64');
    const first = sealPushContent(key, { title: 'Done', body: 'Session name' });
    const second = sealPushContent(key, { title: 'Done', body: 'Session name' });
    expect(first).not.toBe(second);
    expect(first.startsWith('v1.')).toBe(true);
    expect(openPushContent(key, first)).toEqual({ title: 'Done', body: 'Session name' });
  });

  it('matches the combined layout the phones read: nonce, ciphertext, 16-byte tag', () => {
    const key = crypto.randomBytes(32);
    const sealed = sealPushContent(key.toString('base64'), { title: 't', body: 'b' });
    const combined = Buffer.from(sealed.slice(3), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, combined.subarray(0, 12));
    decipher.setAuthTag(combined.subarray(combined.length - 16));
    const plain = Buffer.concat([decipher.update(combined.subarray(12, combined.length - 16)), decipher.final()]);
    expect(JSON.parse(plain.toString('utf8'))).toEqual({ title: 't', body: 'b' });
  });

  describe('v2', () => {
    const recipient = () => {
      const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const { kty, crv, x, y } = pair.publicKey.export({ format: 'jwk' });
      return { privateKey: pair.privateKey, jwk: { kty, crv, x, y } };
    };

    const openV2 = (privateKey, sealed, aad) => {
      const combined = Buffer.from(sealed.slice(3), 'base64');
      const point = combined.subarray(0, 65);
      const ephemeral = crypto.createPublicKey({
        key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33, 65).toString('base64url') },
        format: 'jwk',
      });
      const shared = crypto.diffieHellman({ privateKey, publicKey: ephemeral });
      const hmacKey = Buffer.alloc(32);
      const prk = crypto.createHmac('sha256', hmacKey).update(shared).digest();
      const key = crypto.createHmac('sha256', prk).update(Buffer.concat([Buffer.from('openchamber-push-v2', 'utf8'), Buffer.from([1])])).digest();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, combined.subarray(65, 77));
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(combined.subarray(combined.length - 16));
      const plain = Buffer.concat([decipher.update(combined.subarray(77, combined.length - 16)), decipher.final()]);
      return JSON.parse(plain.toString('utf8'));
    };

    it('opens with the recipient key, HKDF-SHA256 and the instance.device AAD', () => {
      const { privateKey, jwk } = recipient();
      const sealed = sealPushContentV2({
        content: { title: 'Done', body: 'Reply', url: 'openchamber://session/s1', sessionId: 's1' },
        recipientPublicJwk: jwk,
        instanceId: 'inst-1',
        deviceId: 'dev-1',
      });
      expect(sealed.startsWith('v2.')).toBe(true);
      expect(openV2(privateKey, sealed, 'inst-1.dev-1')).toEqual({
        title: 'Done',
        body: 'Reply',
        url: 'openchamber://session/s1',
        sessionId: 's1',
      });
    });

    it('lays out an uncompressed ephemeral point, a fresh nonce, ciphertext and a 16-byte tag', () => {
      const { jwk } = recipient();
      const seal = () => sealPushContentV2({ content: { title: 't', body: 'b' }, recipientPublicJwk: jwk, instanceId: 'i', deviceId: 'd' });
      const first = Buffer.from(seal().slice(3), 'base64');
      const second = Buffer.from(seal().slice(3), 'base64');
      const plaintextBytes = Buffer.byteLength(JSON.stringify({ title: 't', body: 'b' }));
      expect(first.length).toBe(65 + 12 + plaintextBytes + 16);
      expect(first[0]).toBe(0x04);
      expect(first.subarray(0, 65).equals(second.subarray(0, 65))).toBe(false);
      expect(first.subarray(65, 77).equals(second.subarray(65, 77))).toBe(false);
    });

    it('fails to open under another device id or with another key', () => {
      const { privateKey, jwk } = recipient();
      const sealed = sealPushContentV2({ content: { title: 't', body: 'b' }, recipientPublicJwk: jwk, instanceId: 'inst', deviceId: 'dev-1' });
      expect(() => openV2(privateKey, sealed, 'inst.dev-2')).toThrow();
      expect(() => openV2(recipient().privateKey, sealed, 'inst.dev-1')).toThrow();
    });

    it('refuses a recipient point that is not on the curve', () => {
      const { jwk } = recipient();
      const bad = { ...jwk, y: Buffer.alloc(32, 1).toString('base64url') };
      expect(() => sealPushContentV2({ content: {}, recipientPublicJwk: bad, instanceId: 'i', deviceId: 'd' })).toThrow();
    });
  });

  it('accepts only a 32-byte base64 key', () => {
    expect(parsePushKey(crypto.randomBytes(32).toString('base64'))).not.toBeNull();
    expect(parsePushKey(crypto.randomBytes(16).toString('base64'))).toBeNull();
    expect(parsePushKey('not a key')).toBeNull();
    expect(parsePushKey(undefined)).toBeNull();
  });
});
