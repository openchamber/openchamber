import { describe, expect, it } from 'bun:test';
import { hashUiPassword } from '../ui-auth/ui-password-hash.js';
import { configuredOpenChamberClientPassword, configuredOpenChamberServerPassword } from './remote-password.js';

const secret = (value) => ({ enabled: true, value, store: 'settings' });

describe('remote OpenChamber password resolution', () => {
  it('keeps using the UI password for both server config and sign-in without an override', () => {
    const instance = { auth: { openchamberPassword: secret('remote-secret') } };

    expect(configuredOpenChamberClientPassword(instance)).toBe('remote-secret');
    expect(configuredOpenChamberServerPassword(instance)).toBe('remote-secret');
  });

  it('uses a hashed server password for the remote server while signing in with the plaintext UI password', () => {
    const hash = hashUiPassword('remote-secret', { N: 1024 });
    const instance = {
      auth: {
        openchamberPassword: secret('remote-secret'),
        openchamberServerPassword: secret(hash),
      },
    };

    expect(configuredOpenChamberClientPassword(instance)).toBe('remote-secret');
    expect(configuredOpenChamberServerPassword(instance)).toBe(hash);
  });

  it('uses a plaintext server password override for sign-in when no UI password is set', () => {
    const instance = { auth: { openchamberServerPassword: secret('server-secret') } };

    expect(configuredOpenChamberClientPassword(instance)).toBe('server-secret');
    expect(configuredOpenChamberServerPassword(instance)).toBe('server-secret');
  });

  it('refuses a hashed password without a plaintext sign-in password', () => {
    const hash = hashUiPassword('remote-secret', { N: 1024 });
    expect(() => configuredOpenChamberClientPassword({ auth: { openchamberPassword: secret(hash) } }))
      .toThrow(/plaintext UI password/i);
    expect(() => configuredOpenChamberServerPassword({ auth: { openchamberServerPassword: secret(hash) } }))
      .toThrow(/plaintext UI password/i);
  });

  it('rejects malformed server password hashes before they reach a remote server', () => {
    const instance = {
      auth: {
        openchamberPassword: secret('remote-secret'),
        openchamberServerPassword: secret('$scrypt$ln=14,r=8,p=1$truncated'),
      },
    };

    expect(() => configuredOpenChamberClientPassword(instance)).toThrow(/Invalid UI password hash/);
    expect(() => configuredOpenChamberServerPassword(instance)).toThrow(/Invalid UI password hash/);
  });
});
