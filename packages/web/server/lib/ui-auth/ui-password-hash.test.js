import { describe, expect, it } from 'bun:test';
import crypto from 'node:crypto';
import {
  hashUiPassword,
  isUiPasswordHash,
  normalizeUiPassword,
  parseUiPasswordHash,
  verifyUiPasswordHash,
} from './ui-password-hash.js';

const b64 = (value) => value.toString('base64').replace(/=+$/, '');
const scryptHash = (password, salt, options = {}) => crypto.scryptSync(password, salt, options.keyLength ?? 32, {
  N: options.N ?? 1024,
  r: options.r ?? 8,
  p: options.p ?? 1,
  maxmem: 64 * 1024 * 1024,
});

describe('UI password hashes', () => {
  it('creates a self-describing scrypt hash with a fresh salt', () => {
    const first = hashUiPassword('correct horse battery staple', { N: 1024 });
    const second = hashUiPassword('correct horse battery staple', { N: 1024 });

    expect(first).toMatch(/^\$scrypt\$ln=10,r=8,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(second).not.toBe(first);
    expect(isUiPasswordHash(first)).toBe(true);
    expect(parseUiPasswordHash(first)).toMatchObject({ algorithm: 'scrypt', N: 1024, r: 8, p: 1 });
    expect(verifyUiPasswordHash('correct horse battery staple', first)).toBe(true);
    expect(verifyUiPasswordHash('wrong password', first)).toBe(false);
    expect(verifyUiPasswordHash(first, first)).toBe(false);
  });

  it('normalizes passwords the same way plaintext UI passwords are compared', () => {
    const hash = hashUiPassword('  café  ', { N: 1024 });

    expect(verifyUiPasswordHash('cafe\u0301', hash)).toBe(true);
    expect(verifyUiPasswordHash('  café  ', hash)).toBe(true);
    expect(normalizeUiPassword('  café  ')).toBe('café');
  });

  it('parses scrypt hashes in PHC, positional, and colon forms', () => {
    const password = 'secret';
    const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
    const hash = scryptHash(password, salt);
    const saltHex = salt.toString('hex');
    const hashHex = hash.toString('hex');
    const saltB64 = b64(salt);
    const hashB64 = b64(hash);
    const variants = [
      `$scrypt$ln=10,r=8,p=1$${saltB64}$${hashB64}`,
      `$scrypt$ln=10,r=8,p=1$${salt.toString('base64')}$${hash.toString('base64')}`,
      `$scrypt$v=1$ln=10,r=8$${saltB64}$${hashB64}`,
      `$scrypt$N=1024,r=8,p=1$${saltB64}$${hashB64}`,
      `$scrypt$1024,8,1$${saltB64}$${hashB64}`,
      `$scrypt$10$8$1$${saltB64}$${hashB64}`,
      `scrypt$1024$8$1$${saltB64}$${hashB64}`,
      `scrypt:1024:8:1:${saltHex}:${hashHex}`,
    ];

    for (const variant of variants) {
      expect(verifyUiPasswordHash(password, variant)).toBe(true);
      expect(verifyUiPasswordHash('wrong', variant)).toBe(false);
    }

    const adaptedSalt = Buffer.alloc(16, 0xfb);
    const adaptedHash = scryptHash(password, adaptedSalt);
    const adapted = `$scrypt$ln=10,r=8,p=1$${b64(adaptedSalt).replace(/\+/g, '.')}$${b64(adaptedHash).replace(/\+/g, '.')}`;
    expect(verifyUiPasswordHash(password, adapted)).toBe(true);

    const defaultHash = scryptHash(password, salt, { N: 16384 });
    for (const variant of [
      `$scrypt$${salt.toString('base64url')}$${defaultHash.toString('base64url')}`,
      `$scrypt$${saltB64}$${b64(defaultHash)}`,
      `$scrypt$${salt.toString('base64')}$${defaultHash.toString('base64')}`,
      `scrypt:${saltB64}:${b64(defaultHash)}`,
    ]) {
      expect(verifyUiPasswordHash(password, variant)).toBe(true);
    }
  });

  it('verifies PBKDF2 PHC hashes', () => {
    const password = 'secret';
    const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
    const hash = crypto.pbkdf2Sync(password, salt, 1000, 32, 'sha256');
    const serialized = `$pbkdf2-sha256$i=1000$${b64(salt)}$${b64(hash)}`;

    expect(isUiPasswordHash(serialized)).toBe(true);
    expect(parseUiPasswordHash(serialized)).toMatchObject({ algorithm: 'pbkdf2-sha256', iterations: 1000 });
    expect(verifyUiPasswordHash(password, serialized)).toBe(true);
    expect(verifyUiPasswordHash('wrong', serialized)).toBe(false);
  });

  it('rejects malformed or unsafe hash strings', () => {
    for (const malformed of [
      '$scrypt$',
      '$scrypt$ln=10,r=8,p=1$only-salt',
      '$scrypt$ln=10,r=8,p=1$salt$hash$extra$field',
      '$scrypt$ln=0,r=8,p=1$c2FsdA$c2FsdA',
      '$scrypt$ln=10,r=8,p=1$c2FsdA$%%%',
      '$scrypt$ln=10,r=0,p=1$c2FsdA$c2FsdA',
      '$scrypt$ln=10,r=8,p=1$c2FsdA$c2FsdA$',
      '$pbkdf2-sha256$i=10$c2FsdA$c2FsdA',
    ]) {
      expect(isUiPasswordHash(malformed)).toBe(true);
      expect(() => parseUiPasswordHash(malformed)).toThrow();
    }
    expect(parseUiPasswordHash('plaintext')).toBeNull();
    expect(verifyUiPasswordHash('plaintext', 'not-a-hash')).toBe(false);
  });
});
