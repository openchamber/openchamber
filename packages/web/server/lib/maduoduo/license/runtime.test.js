import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import { createLicenseClientRuntime, createLicensorRunner } from './runtime.js';

const roots = [];

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-license-'));
  roots.push(root);
  return root;
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const stubRuntime = (responses, now = () => Date.now()) => {
  let calls = 0;
  const run = (args) => {
    calls += 1;
    const response = responses(args);
    return { ok: true, status: 0, stdout: typeof response === 'string' ? response : JSON.stringify(response), stderr: '' };
  };
  const runtime = createLicenseClientRuntime({ run, now });
  return { runtime, calls: () => calls };
};

describe('license client runtime', () => {
  test('treats NO_LICENSE as missing and parseable valid JSON as valid', () => {
    const missing = stubRuntime(() => ({ valid: false, code: 'NO_LICENSE' })).runtime;
    expect(missing.getStatus()).toEqual({ state: 'missing' });

    const valid = stubRuntime(() => ({ valid: true, expires_at: '2999-01-01T00:00:00Z' })).runtime;
    expect(valid.getStatus()).toMatchObject({ state: 'valid', expiresAt: '2999-01-01T00:00:00Z' });
  });

  test('maps expired, invalid and unavailable results', () => {
    const expired = stubRuntime(() => ({ valid: false, code: 'EXPIRED' })).runtime;
    expect(expired.getStatus()).toMatchObject({ state: 'expired', code: 'EXPIRED' });

    const expiredByDate = stubRuntime(() => ({ valid: true, expiresAt: '2000-01-01T00:00:00Z' })).runtime;
    expect(expiredByDate.getStatus()).toMatchObject({ state: 'expired' });

    const invalid = stubRuntime(() => ({ valid: false, code: 'BAD_SIGNATURE' })).runtime;
    expect(invalid.getStatus()).toMatchObject({ state: 'invalid', code: 'BAD_SIGNATURE' });

    const missingExecutable = createLicenseClientRuntime({
      executablePath: path.join(makeRoot(), 'absent-licensor-client'),
      run: createLicensorRunner(() => path.join(roots[0], 'absent-licensor-client')),
    });
    expect(missingExecutable.getStatus()).toEqual({ state: 'unavailable' });
  });

  test('caches a valid status for the current day and re-probes after expiry', () => {
    let clock = Date.parse('2026-12-08T01:00:00Z');
    const valid = stubRuntime(() => ({ valid: true, expires_at: '2999-01-01T00:00:00Z' }), () => clock);
    expect(valid.runtime.getStatus().state).toBe('valid');
    expect(valid.runtime.getStatus().state).toBe('valid');
    expect(valid.calls()).toBe(1);

    const shortLived = stubRuntime(() => ({ valid: true, expires_at: '2026-12-08T01:10:00Z' }), () => clock);
    expect(shortLived.runtime.getStatus().state).toBe('valid');
    clock = Date.parse('2026-12-08T02:00:00Z');
    expect(shortLived.runtime.getStatus().state).toBe('expired');
    expect(shortLived.calls()).toBe(2);
  });

  test('does not cache missing or invalid statuses', () => {
    const missing = stubRuntime(() => 'null');
    expect(missing.runtime.getStatus()).toEqual({ state: 'missing' });
    expect(missing.runtime.getStatus()).toEqual({ state: 'missing' });
    expect(missing.calls()).toBe(2);
  });

  test('returns fingerprint from the licensor client', () => {
    const { runtime } = stubRuntime((args) => (args[0] === 'fingerprint' ? 'device-code' : { valid: true }));
    expect(runtime.getFingerprint()).toBe('device-code');
  });

  test('validates import extension, emptiness and size before verification', () => {
    const { runtime } = stubRuntime((args) => (args[0] === 'status' ? { valid: true } : { valid: true }));
    expect(() => runtime.importLicenseContent('payload', 'license.json')).toThrow(
      'Only .LICENSE, .LIC and .TXT license files are supported',
    );
    expect(() => runtime.importLicenseContent('   ', 'license.lic')).toThrow('License file is empty');
    expect(() => runtime.importLicenseContent('x'.repeat((2 * 1024 * 1024) + 1), 'license.txt')).toThrow(
      'License file is too large',
    );
    expect(runtime.importLicenseContent('signed', 'customer.LiC')).toEqual({ state: 'valid', expiresAt: null });
  });

  test('rejects an import the verification status does not accept', () => {
    const { runtime } = stubRuntime((args) => (
      args[0] === 'import' ? { valid: true } : { valid: false, code: 'NO_LICENSE' }
    ));
    expect(() => runtime.importLicenseContent('signed', 'customer.lic')).toThrow('License verification failed');
  });
});
