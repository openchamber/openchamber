import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  toBase64Url,
  KeysUnreadableError,
} from '@openchamber/account-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createKeyFile } from './key-file.js';

let dataDir: string;

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-key-file-'));
});

afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true });
});

describe('account key file', () => {
  it('makes the device keys once and reads the same keys back after a restart', async () => {
    const made = await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001').deviceKeys(true);
    const again = await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001').deviceKeys(true);
    expect(made && again && toBase64Url(again.encPublicKey)).toBe(made && toBase64Url(made.encPublicKey));
    if (process.platform !== 'win32') expect((await fs.stat(path.join(dataDir, 'account-keys.json'))).mode & 0o777).toBe(0o600);
  });

  it('keeps a pinned challenge and the confirmation of an enrolment across a restart', async () => {
    const store = createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001');
    await store.deviceKeys(true);
    const pending = {
      type: 'enrol' as const, keyspace: 'acct:acc_1', enrolmentId: 'enrol_1', codeKey: 'a', code: 'ABCD', expiresAt: 1, secret: 's',
      challenge: { nonce: 'n', deviceId: 'dev_2', approverSignPub: 'k' }, matchConfirmed: true,
    };
    await store.write({ deviceId: 'dev_00000000000000000001', keyspaces: {}, pending });
    const read = await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001').read();
    expect(read?.pending).toEqual(pending);
  });

  it('never makes new keys over a damaged file', async () => {
    const file = path.join(dataDir, 'account-keys.json');
    await fs.writeFile(file, '{"version":1,"accounts":');
    const store = createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001');
    await expect(store.deviceKeys(true)).rejects.toBeInstanceOf(KeysUnreadableError);
    await expect(store.read()).rejects.toBeInstanceOf(KeysUnreadableError);
    expect(await fs.readFile(file, 'utf8')).toBe('{"version":1,"accounts":');
  });

  it('sets a damaged file aside when the account signs out, so signing in again starts clean', async () => {
    const file = path.join(dataDir, 'account-keys.json');
    await fs.writeFile(file, '{"version":1,"accounts":');
    const keys = createKeyFile(dataDir);
    await keys.removeAccount('acc_1', 'dev_00000000000000000001');
    expect((await fs.readdir(dataDir)).some((name) => name.startsWith('account-keys.json.unreadable-'))).toBe(true);
    expect(await keys.forAccount('acc_1', 'dev_00000000000000000002').deviceKeys(true)).not.toBeNull();
  });

  it('does not hand a new device id the keys of the device the account had before', async () => {
    await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001').deviceKeys(true);
    expect(await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000002').deviceKeys(false)).toBeNull();
  });
  it('keeps a healthy account working when another account\'s entry is damaged', async () => {
    const keys = createKeyFile(dataDir);
    const healthy = await keys.forAccount('acc_1', 'dev_00000000000000000001').deviceKeys(true);
    const file = path.join(dataDir, 'account-keys.json');
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.accounts.acc_2 = { deviceId: 'dev_00000000000000000002', broken: true };
    await fs.writeFile(file, JSON.stringify(stored));
    const again = await createKeyFile(dataDir).forAccount('acc_1', 'dev_00000000000000000001').deviceKeys(false);
    expect(again && toBase64Url(again.encPublicKey)).toBe(healthy && toBase64Url(healthy.encPublicKey));
    await expect(createKeyFile(dataDir).forAccount('acc_2', 'dev_00000000000000000002').read()).rejects.toBeInstanceOf(KeysUnreadableError);
  });
});
