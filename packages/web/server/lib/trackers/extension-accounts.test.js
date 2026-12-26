import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TRACKER_SESSION_RECORDS_MAX,
  createTrackerAccounts,
  trackerAccountKey,
  trackerAccountsHealthPersistPath,
  trackerAccountsPersistPath,
  trackerAccountsSnapshotPath,
  trackerAccountsStoreSchema,
} from './extension-accounts.js';
import { createTrackerAccounts as createPreviousReleaseTrackerAccounts } from './test-support/extension-accounts.previous-release.js';

const dirs = [];
const store = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-tracker-accounts-'));
  dirs.push(dir);
  let clock = 1_000;
  const accounts = createTrackerAccounts({ persistPath: trackerAccountsPersistPath(dir), now: () => (clock += 1) });
  return { accounts, dir };
};
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const SITE = 'https://yt.example.com';
const key = (id, instance = SITE) => trackerAccountKey(instance, id);
const account = (id, login, name) => {
  const value = { providerId: id, login };
  if (name) value.name = name;
  return value;
};
const mona = account('u-1', 'mona', 'Mona');
const token = (value) => ({ kind: 'token', token: value, login: null });
const target = { authorizeUrl: 'https://yt.example.com/hub/auth', tokenUrl: 'https://yt.example.com/hub/token' };

const legacyAccount = (id = 'u-1', login = 'mona') => ({
  id,
  login,
  name: 'Mona',
  revision: '11111111-1111-4111-8111-111111111111',
  connectedAt: 900,
  status: 'valid',
  credential: token('a'),
});


describe('tracker accounts', () => {
  it('stores accounts on one instance with their credentials, hands credentials to the reader alone, and keeps the file private', async () => {
    const writeFile = vi.spyOn(fs, 'writeFile');
    const chmod = vi.spyOn(fs, 'chmod');
    const { accounts, dir } = await store();
    const connection = accounts.beginConnect('ext-yt');
    const view = await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('secret-1') }, connection);
    expect(view).toEqual({
      instance: 'https://yt.example.com',
      accounts: [{ id: key('u-1'), login: 'mona', name: 'Mona', instance: 'https://yt.example.com', connectedAt: 1_001, status: 'valid', method: 'token' }],
      activeAccountId: key('u-1'),
      hasClient: false,
      clients: [],
    });
    expect(JSON.stringify(view)).not.toContain('secret-1');
    const stored = await accounts.read('ext-yt');
    expect(stored.accounts[0].credential).toEqual(token('secret-1'));
    expect(stored.accounts[0].revision).toMatch(/^[0-9a-f-]{36}$/);
    const mode = (await fs.stat(trackerAccountsPersistPath(dir))).mode & 0o777;
    expect(writeFile).toHaveBeenCalledWith(expect.any(String), expect.any(String), { encoding: 'utf8', mode: 0o600 });
    expect(chmod).toHaveBeenCalledWith(trackerAccountsPersistPath(dir), 0o600);
    if (process.platform !== 'win32') expect(mode).toBe(0o600);
    expect(await accounts.list()).toEqual({ 'ext-yt': view });
  });

  it('a second account joins the instance and becomes current; the same account connecting again is replaced', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: account('u-2', 'bob'), credential: token('b') });
    let view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => entry.id)).toEqual([key('u-1'), key('u-2')]);
    expect(view.activeAccountId).toBe(key('u-2'));
    expect(await accounts.activate('ext-yt', key('u-1'))).toBe(true);
    expect(await accounts.activate('ext-yt', 'nope')).toBe(false);
    expect((await accounts.publicView('ext-yt')).activeAccountId).toBe(key('u-1'));

    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: { ...mona, name: 'Mona L.' }, credential: token('a2') });
    view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => `${entry.id}:${entry.name ?? ''}`)).toEqual([`${key('u-2')}:`, `${key('u-1')}:Mona L.`]);
    expect((await accounts.read('ext-yt')).accounts.find((entry) => entry.key === key('u-1')).credential.token).toBe('a2');
  });

  it('keeps accounts of two servers side by side while one OAuth client follows an account server', async () => {
    const { accounts } = await store();
    const siteA = 'https://a.example.com';
    const siteB = 'https://b.example.com';
    const targetA = { authorizeUrl: `${siteA}/hub/auth`, tokenUrl: `${siteA}/hub/token` };
    const targetB = { authorizeUrl: `${siteB}/hub/auth`, tokenUrl: `${siteB}/hub/token` };
    await accounts.connect('ext-yt', { instance: siteA, account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: siteB, account: account('u-9', 'bob'), credential: token('z') });
    let view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => `${entry.id}@${entry.instance}`)).toEqual([`${key('u-1', siteA)}@${siteA}`, `${key('u-9', siteB)}@${siteB}`]);
    expect((await accounts.read('ext-yt')).accounts.map((entry) => entry.credential.token)).toEqual(['a', 'z']);
    // The active account's server is the one the view reports.
    expect(view.instance).toBe(siteB);
    expect(await accounts.activate('ext-yt', key('u-1', siteA))).toBe(true);
    expect((await accounts.publicView('ext-yt')).instance).toBe(siteA);

    await accounts.setClient('ext-yt', { instance: siteA, clientId: 'client-a', clientSecret: 'sa', target: targetA });
    expect(await accounts.readClient('ext-yt', targetA)).toEqual({ id: 'client-a', secret: 'sa' });
    expect(await accounts.readClient('ext-yt', { ...targetA, tokenUrl: 'https://a.example.com/moved' })).toBeNull();
    // There is one browser sign-in client: saving it on another account server replaces the old one.
    await accounts.setClient('ext-yt', { instance: siteB, clientId: 'client-b', clientSecret: 'sb', target: targetB });
    expect(await accounts.readClient('ext-yt', targetA)).toBeNull();
    expect(await accounts.readClient('ext-yt', targetB)).toEqual({ id: 'client-b', secret: 'sb' });
    view = await accounts.publicView('ext-yt');
    expect(view.clients).toEqual([siteB]);
    expect(view.hasClient).toBe(true);
  });

  it('a version 1 store becomes version 2: each account takes the tracker\'s server and its client, and a snapshot lets the previous release reopen it', async () => {
    const { accounts, dir } = await store();
    const site = 'https://yt.example.com';
    const original = JSON.stringify({
      version: 1,
      trackers: {
        'ext-yt': {
          instance: site,
          client: { id: 'client-1', secret: 'shh', target },
          accounts: [{ id: 'u-1', login: 'mona', name: 'Mona', revision: '11111111-1111-4111-8111-111111111111', connectedAt: 900, status: 'valid', credential: token('a') }],
          activeAccountId: 'u-1',
          mapping: { defaultProjectPath: '/repo', containerProjectPaths: {} },
          preferences: { sessionComments: true },
        },
      },
    });
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(trackerAccountsPersistPath(dir), original);
    const view = await accounts.publicView('ext-yt');
    expect(view.accounts).toEqual([{ id: key('u-1', site), login: 'mona', name: 'Mona', instance: site, connectedAt: 900, status: 'valid', method: 'token' }]);
    expect(view.instance).toBe(site);
    expect(view.clients).toEqual([site]);
    expect(await accounts.readClient('ext-yt', target)).toEqual({ id: 'client-1', secret: 'shh' });
    expect(await accounts.mapping('ext-yt')).toEqual({ defaultProjectPath: '/repo', containerProjectPaths: {} });
    expect(await accounts.preferences('ext-yt')).toEqual({ sessionComments: true });

    await accounts.setPreferences('ext-yt', { sessionComments: false });
    const written = JSON.parse(await fs.readFile(trackerAccountsPersistPath(dir), 'utf8'));
    expect(written.version).toBe(2);
    expect(written.trackers['ext-yt'].instance).toBeUndefined();
    expect(written.trackers['ext-yt'].client).toEqual({ instance: site, id: 'client-1', secret: 'shh', target });
    expect(written.trackers['ext-yt'].clients).toBeUndefined();
    expect(written.trackers['ext-yt'].accounts[0].instance).toBe(site);

    const snapshot = trackerAccountsSnapshotPath(trackerAccountsPersistPath(dir));
    expect(await fs.readFile(snapshot, 'utf8')).toBe(original);
    if (process.platform !== 'win32') expect((await fs.stat(snapshot)).mode & 0o777).toBe(0o600);
    // A rollback restores the snapshot over the store: the previous release's
    // reader reopens the same account, its credential, client and mapping without a reconnect.
    await fs.copyFile(snapshot, trackerAccountsPersistPath(dir));
    const previous = createPreviousReleaseTrackerAccounts({ persistPath: trackerAccountsPersistPath(dir) });
    expect(await previous.publicView('ext-yt')).toMatchObject({
      instance: site,
      accounts: [{ id: 'u-1', login: 'mona', name: 'Mona', connectedAt: 900, status: 'valid', method: 'token' }],
      activeAccountId: 'u-1',
      hasClient: true,
    });
    expect((await previous.read('ext-yt')).accounts[0].credential).toEqual(token('a'));
    expect(await previous.readClient('ext-yt', target)).toEqual({ id: 'client-1', secret: 'shh' });
    expect(await previous.mapping('ext-yt')).toEqual({ defaultProjectPath: '/repo', containerProjectPaths: {} });
    expect(await previous.preferences('ext-yt')).toEqual({ sessionComments: true });
  });

  it('keeps the server a service-owned sign-in pinned through the upgrade, and the pin follows the accounts', async () => {
    const { accounts, dir } = await store();
    const other = 'https://other.example.com';
    await fs.writeFile(trackerAccountsPersistPath(dir), JSON.stringify({
      version: 1,
      trackers: { 'ext-yt': { instance: SITE, accounts: [], activeAccountId: null, mapping: { defaultProjectPath: '/repo', containerProjectPaths: {} } } },
    }));
    expect((await accounts.read('ext-yt')).pinnedInstance).toBe(SITE);
    expect(await accounts.pinServer('ext-yt', SITE)).toEqual({ instance: SITE, changed: false });
    expect(await accounts.mapping('ext-yt')).toMatchObject({ defaultProjectPath: '/repo' });

    // An account on the card pins its own server: a service signed in elsewhere is not used.
    await accounts.connect('ext-yt', { instance: SITE, account: mona, credential: token('a') });
    expect(await accounts.pinServer('ext-yt', other)).toEqual({ instance: SITE, changed: false });
    expect(await accounts.pinServer('ext-yt', SITE)).toEqual({ instance: SITE, changed: false });
    // Removing the last account with the service's sign-in in place keeps its server and the mapping.
    expect(await accounts.removeAccount('ext-yt', key('u-1'), { keepServer: true })).toBe(true);
    expect(await accounts.read('ext-yt')).toMatchObject({ pinnedInstance: SITE, accounts: [], mapping: { defaultProjectPath: '/repo' } });
    // Moving to another server forgets the mapping, whose containers belong to the old one.
    expect(await accounts.pinServer('ext-yt', other)).toEqual({ instance: other, changed: true });
    expect(await accounts.mapping('ext-yt')).toEqual({ defaultProjectPath: null, containerProjectPaths: {} });
  });

  it('writes the v1 snapshot completely before the v2 store, so an interrupted first write retries', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-tracker-accounts-'));
    dirs.push(dir);
    const persistPath = trackerAccountsPersistPath(dir);
    const original = JSON.stringify({
      version: 1,
      trackers: {
        'ext-yt': { instance: SITE, accounts: [legacyAccount()], activeAccountId: 'u-1' },
      },
    });
    await fs.writeFile(persistPath, original);
    let interrupt = true;
    const faulty = {
      ...fs,
      rename: async (from, to) => {
        if (interrupt && to === persistPath) {
          interrupt = false;
          throw new Error('interrupted before the v2 commit');
        }
        return fs.rename(from, to);
      },
    };
    let clock = 1_000;
    const accounts = createTrackerAccounts({ persistPath, now: () => (clock += 1), fsImpl: faulty });

    await expect(accounts.setPreferences('ext-yt', { sessionComments: false })).rejects.toThrow('interrupted before the v2 commit');
    const snapshot = trackerAccountsSnapshotPath(persistPath);
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8'))).toEqual(JSON.parse(original));
    expect(await fs.readFile(persistPath, 'utf8')).toBe(original);
    // The next attempt does not trust a filename alone: it rewrites the snapshot
    // and commits the v2 store.
    await accounts.setPreferences('ext-yt', { sessionComments: false });
    expect(JSON.parse(await fs.readFile(persistPath, 'utf8')).version).toBe(2);
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8'))).toEqual(JSON.parse(original));
  });

  it('removes an uninstalled tracker from the v1 rollback copy', async () => {
    const { accounts, dir } = await store();
    const persistPath = trackerAccountsPersistPath(dir);
    const other = { instance: 'https://other.example.com', accounts: [], activeAccountId: null, mapping: { defaultProjectPath: '/other', containerProjectPaths: {} } };
    const original = JSON.stringify({
      version: 1,
      trackers: {
        'ext-yt': { instance: SITE, accounts: [legacyAccount()], activeAccountId: 'u-1', preferences: { sessionComments: true } },
        'ext-other': other,
      },
    });
    await fs.writeFile(persistPath, original);
    await accounts.setPreferences('ext-yt', { sessionComments: false });
    const snapshot = trackerAccountsSnapshotPath(persistPath);
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8')).trackers['ext-yt']).toBeDefined();

    expect(await accounts.remove('ext-yt')).toBe(true);
    expect(await accounts.read('ext-yt')).toBeNull();
    const after = JSON.parse(await fs.readFile(snapshot, 'utf8'));
    expect(after).toEqual({ version: 1, trackers: { 'ext-other': other } });
  });

  it('a removal whose rollback-copy scrub failed scrubs it on retry, though the live store no longer has the tracker', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-tracker-accounts-'));
    dirs.push(dir);
    const persistPath = trackerAccountsPersistPath(dir);
    const snapshot = trackerAccountsSnapshotPath(persistPath);
    const other = { instance: 'https://other.example.com', accounts: [legacyAccount('u-9', 'bob')], activeAccountId: 'u-9' };
    await fs.writeFile(persistPath, JSON.stringify({
      version: 1,
      trackers: { 'ext-yt': { instance: SITE, accounts: [legacyAccount()], activeAccountId: 'u-1' }, 'ext-other': other },
    }));
    let failScrub = false;
    const faulty = {
      ...fs,
      rename: async (from, to) => {
        if (failScrub && to === snapshot) {
          failScrub = false;
          throw new Error('disk full');
        }
        return fs.rename(from, to);
      },
    };
    let clock = 1_000;
    const accounts = createTrackerAccounts({ persistPath, now: () => (clock += 1), fsImpl: faulty });
    await accounts.setPreferences('ext-yt', { sessionComments: true });
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8')).trackers['ext-yt']).toBeDefined();

    failScrub = true;
    await expect(accounts.remove('ext-yt')).rejects.toThrow('disk full');
    expect(await accounts.read('ext-yt')).toBeNull();
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8')).trackers['ext-yt']).toBeDefined();

    expect(await accounts.remove('ext-yt')).toBe(false);
    expect(JSON.parse(await fs.readFile(snapshot, 'utf8'))).toEqual({ version: 1, trackers: { 'ext-other': other } });
    expect((await accounts.read('ext-other')).accounts.map((entry) => entry.credential)).toEqual([token('a')]);
  });

  it('disconnecting one account keeps the other account, its server and its client', async () => {
    const { accounts } = await store();
    const siteA = 'https://a.example.com';
    const siteB = 'https://b.example.com';
    const targetB = { authorizeUrl: `${siteB}/hub/auth`, tokenUrl: `${siteB}/hub/token` };
    await accounts.connect('ext-yt', { instance: siteA, account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: siteB, account: account('u-9', 'bob'), credential: token('z') });
    await accounts.setClient('ext-yt', { instance: siteB, clientId: 'client-b', clientSecret: 'sb', target: targetB });
    expect(await accounts.removeAccount('ext-yt', key('u-9', siteB))).toBe(true);
    const view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => `${entry.id}@${entry.instance}`)).toEqual([`${key('u-1', siteA)}@${siteA}`]);
    expect(view.instance).toBe(siteA);
    expect(view.activeAccountId).toBe(key('u-1', siteA));
    expect(view.clients).toEqual([siteB]);
    expect(await accounts.readClient('ext-yt', targetB)).toEqual({ id: 'client-b', secret: 'sb' });
  });

  it('the same provider account id on two servers is two accounts: switching and disconnecting one isolates the other', async () => {
    const { accounts } = await store();
    const siteA = 'https://a.example.com';
    const siteB = 'https://b.example.com';
    // The same provider user id, mona, signs in on both servers.
    await accounts.connect('ext-yt', { instance: siteA, account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: siteB, account: mona, credential: token('b') });
    let view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => `${entry.id}@${entry.instance}`)).toEqual([`${key('u-1', siteA)}@${siteA}`, `${key('u-1', siteB)}@${siteB}`]);
    expect((await accounts.read('ext-yt')).accounts.map((entry) => entry.credential.token)).toEqual(['a', 'b']);
    expect(view.activeAccountId).toBe(key('u-1', siteB));

    expect(await accounts.activate('ext-yt', key('u-1', siteA))).toBe(true);
    view = await accounts.publicView('ext-yt');
    expect(view.activeAccountId).toBe(key('u-1', siteA));
    expect(view.instance).toBe(siteA);
    // Writing off mona on B leaves mona on A current and valid.
    expect(await accounts.markInvalid('ext-yt', key('u-1', siteB), 'unauthorized')).toBe(true);
    view = await accounts.publicView('ext-yt');
    expect(view.accounts.find((entry) => entry.id === key('u-1', siteA))?.status).toBe('valid');
    expect(view.accounts.find((entry) => entry.id === key('u-1', siteB))?.status).toBe('invalid');
    expect(view.instance).toBe(siteA);
    // Disconnecting mona on A leaves mona on B, even though it is invalid.
    expect(await accounts.removeAccount('ext-yt', key('u-1', siteA))).toBe(true);
    view = await accounts.publicView('ext-yt');
    expect(view.accounts.map((entry) => entry.id)).toEqual([key('u-1', siteB)]);
    expect(view.instance).toBe(siteB);
    expect((await accounts.read('ext-yt')).accounts[0].credential.token).toBe('b');
  });

  it('keeps one saved OAuth client, lets a user correct a mistyped site before any account, and refuses a third site once accounts exist', async () => {
    const { accounts } = await store();
    const mistyped = 'https://typo.example.com';
    const site = 'https://yt.example.com';
    const other = 'https://other.example.com';
    const targetOf = (origin) => ({ authorizeUrl: `${origin}/hub/auth`, tokenUrl: `${origin}/hub/token` });
    await accounts.setClient('ext-yt', { instance: mistyped, clientId: 'client-1', clientSecret: 'shh', target: targetOf(mistyped) });
    // No account lives anywhere yet: the saved site can be corrected.
    await accounts.setClient('ext-yt', { instance: site, clientId: 'client-1', clientSecret: 'shh', target: targetOf(site) });
    expect((await accounts.publicView('ext-yt')).clients).toEqual([site]);
    expect(await accounts.readClient('ext-yt', targetOf(mistyped))).toBeNull();
    expect(await accounts.readClient('ext-yt', targetOf(site))).toEqual({ id: 'client-1', secret: 'shh' });

    await accounts.connect('ext-yt', { instance: site, account: mona, credential: token('a') });
    // Accounts pin the browser sign-in to their own server.
    await expect(accounts.setClient('ext-yt', { instance: other, clientId: 'client-2', target: targetOf(other) })).rejects.toMatchObject({ code: 'INSTANCE_MISMATCH' });
    expect((await accounts.publicView('ext-yt')).clients).toEqual([site]);
    // Re-saving on the account's server keeps the secret when the client did not change.
    await accounts.setClient('ext-yt', { instance: site, clientId: 'client-1', target: targetOf(site) });
    expect(await accounts.readClient('ext-yt', targetOf(site))).toEqual({ id: 'client-1', secret: 'shh' });
    await accounts.setClient('ext-yt', { instance: site, clientId: 'client-2', target: targetOf(site) });
    expect(await accounts.readClient('ext-yt', targetOf(site))).toEqual({ id: 'client-2', secret: '' });
  });

  it('a disconnect wins over a connect whose verification is still pending', async () => {
    const { accounts } = await store();
    const connection = accounts.beginConnect('ext-yt');
    // Nothing is connected yet; the disconnect still invalidates the pending connect.
    expect(await accounts.removeAccount('ext-yt', key('u-1'))).toBe(false);
    expect(await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') }, connection)).toBeNull();
    expect(await accounts.publicView('ext-yt')).toEqual({ instance: null, accounts: [], activeAccountId: null, hasClient: false, clients: [] });
    // A later connect's identity supersedes an earlier one too.
    const first = accounts.beginConnect('ext-yt');
    const second = accounts.beginConnect('ext-yt');
    expect(await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') }, first)).toBeNull();
    expect(await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('b') }, second)).not.toBeNull();
  });

  it('writes an account off only at the revision it was read at, even when the replacement has the same content', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    const before = (await accounts.read('ext-yt')).accounts[0];
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    expect(await accounts.markInvalid('ext-yt', key('u-1'), 'unauthorized', before.revision)).toBe(false);
    expect((await accounts.publicView('ext-yt')).accounts[0].status).toBe('valid');
    const current = (await accounts.read('ext-yt')).accounts[0];
    expect(await accounts.markInvalid('ext-yt', key('u-1'), 'unauthorized', current.revision)).toBe(true);
    expect((await accounts.publicView('ext-yt')).accounts[0]).toMatchObject({ status: 'invalid', invalidReason: 'unauthorized' });
    // An invalid account cannot be made current.
    expect(await accounts.activate('ext-yt', key('u-1'))).toBe(false);
  });

  it('refreshes an OAuth credential against its revision and keeps the client only for the same id and endpoints', async () => {
    const { accounts } = await store();
    const minted = { kind: 'oauth', accessToken: 'at-1', refreshToken: 'rt-1', expiresAt: 5_000, target };
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: minted });
    const revision = (await accounts.read('ext-yt')).accounts[0].revision;
    const refreshed = { ...minted, accessToken: 'at-2', refreshToken: 'rt-2', expiresAt: 9_000 };
    expect(await accounts.updateCredential('ext-yt', key('u-1'), refreshed, 'stale-revision')).toBeNull();
    const next = await accounts.updateCredential('ext-yt', key('u-1'), refreshed, revision);
    expect(next).not.toBe(revision);
    expect((await accounts.read('ext-yt')).accounts[0]).toMatchObject({ revision: next, credential: refreshed, status: 'valid' });

    await accounts.setClient('ext-yt', { instance: 'https://yt.example.com', clientId: 'client-1', clientSecret: 'shh', target });
    expect(await accounts.readClient('ext-yt', target)).toEqual({ id: 'client-1', secret: 'shh' });
    await accounts.setClient('ext-yt', { instance: 'https://yt.example.com', clientId: 'client-1', clientSecret: '', target });
    expect(await accounts.readClient('ext-yt', target)).toEqual({ id: 'client-1', secret: 'shh' });
    await accounts.setClient('ext-yt', { instance: 'https://yt.example.com', clientId: 'client-2', clientSecret: '', target });
    expect(await accounts.readClient('ext-yt', target)).toEqual({ id: 'client-2', secret: '' });
    expect(await accounts.readClient('ext-yt', { ...target, tokenUrl: 'https://yt.example.com/moved' })).toBeNull();
    expect(await accounts.readClient('ext-yt', { ...target, authorizeUrl: 'https://other.example.com/hub/auth' })).toBeNull();
    expect((await accounts.publicView('ext-yt')).hasClient).toBe(true);
    expect((await accounts.publicView('ext-yt')).clients).toEqual(['https://yt.example.com']);
  });

  it('the last account leaving forgets the server, the client and the mapping; preferences and session records stay', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    await accounts.setClient('ext-yt', { instance: 'https://yt.example.com', clientId: 'c', clientSecret: 's', target });
    await accounts.setMapping('ext-yt', { defaultProjectPath: '/repo', containerProjectPaths: { 'p-1': '/repo' } });
    await accounts.setPreferences('ext-yt', { sessionComments: true });
    await accounts.writeSessionRecord('ext-yt', 'ses_1', { identifier: 'PROJ-1', sessionOrigin: 'https://app.example.com', started: true, completed: false, failure: false });
    expect(await accounts.mapping('ext-yt')).toEqual({ defaultProjectPath: '/repo', containerProjectPaths: { 'p-1': '/repo' } });
    expect(await accounts.removeAccount('ext-yt', key('u-1'))).toBe(true);
    expect(await accounts.publicView('ext-yt')).toEqual({ instance: null, accounts: [], activeAccountId: null, hasClient: false, clients: [] });
    expect(await accounts.mapping('ext-yt')).toEqual({ defaultProjectPath: null, containerProjectPaths: {} });
    expect(await accounts.preferences('ext-yt')).toEqual({ sessionComments: true });
    expect(await accounts.sessionRecord('ext-yt', 'ses_1')).toMatchObject({ identifier: 'PROJ-1', started: true });
    // Removal of the extension forgets everything.
    expect(await accounts.remove('ext-yt')).toBe(true);
    expect(await accounts.remove('ext-yt')).toBe(false);
    expect(await accounts.sessionRecord('ext-yt', 'ses_1')).toBeNull();
  });

  it('keeps the newest session records', async () => {
    const { accounts, dir } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    const write = (index) => accounts.writeSessionRecord('ext-yt', `ses_${index}`, { identifier: `P-${index}`, sessionOrigin: null, started: true, completed: false, failure: false });
    await write(0);
    // The records up to the limit go into the file at once; each write below rewrites it.
    const file = trackerAccountsPersistPath(dir);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    const { sessions } = saved.trackers['ext-yt'];
    for (let index = 1; index < TRACKER_SESSION_RECORDS_MAX; index += 1) sessions[`ses_${index}`] = { ...sessions.ses_0, identifier: `P-${index}` };
    await fs.writeFile(file, JSON.stringify(saved));
    expect(Object.keys((await accounts.read('ext-yt')).sessions)).toHaveLength(TRACKER_SESSION_RECORDS_MAX);
    for (let index = TRACKER_SESSION_RECORDS_MAX; index < TRACKER_SESSION_RECORDS_MAX + 5; index += 1) await write(index);
    expect(await accounts.sessionRecord('ext-yt', 'ses_0')).toBeNull();
    expect(await accounts.sessionRecord('ext-yt', `ses_${TRACKER_SESSION_RECORDS_MAX + 4}`)).not.toBeNull();
    expect(Object.keys((await accounts.read('ext-yt')).sessions)).toHaveLength(TRACKER_SESSION_RECORDS_MAX);
  });

  it('session records merge their kind flags; records, mapping and preferences are never written for a tracker that is gone', async () => {
    const { accounts } = await store();
    const record = (flags) => ({ identifier: 'PROJ-1', sessionOrigin: null, started: true, completed: false, failure: false, ...flags });
    expect(await accounts.writeSessionRecord('ext-yt', 'ses_1', record({}))).toBe(false);
    expect(await accounts.setMapping('ext-yt', { defaultProjectPath: '/repo', containerProjectPaths: {} })).toBeNull();
    expect(await accounts.setPreferences('ext-yt', { sessionComments: true })).toEqual({ sessionComments: false });
    expect(await accounts.read('ext-yt')).toBeNull();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    // Two posts that each read the record before the other wrote keep both flags.
    await accounts.writeSessionRecord('ext-yt', 'ses_1', record({ completed: true }));
    await accounts.writeSessionRecord('ext-yt', 'ses_1', record({ failure: true }));
    expect(await accounts.sessionRecord('ext-yt', 'ses_1')).toEqual(record({ completed: true, failure: true }));
    // A pending connect is cancelled only by the operation that holds it.
    const first = accounts.beginConnect('ext-yt');
    expect(accounts.cancelConnect('ext-yt', Symbol('other'))).toBe(false);
    expect(accounts.cancelConnect('ext-yt', first)).toBe(true);
    expect(accounts.cancelConnect('ext-yt', first)).toBe(false);
  });

  it('a corrupt file is an error, never a disconnected tracker; writes to one file land in order', async () => {
    const { accounts, dir } = await store();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(trackerAccountsPersistPath(dir), '{"version":1,"trackers":{"ext-yt":"nope"}}');
    await expect(accounts.publicView('ext-yt')).rejects.toMatchObject({ code: 'INVALID_TRACKER_ACCOUNTS_STORE' });
    await fs.writeFile(trackerAccountsPersistPath(dir), '');
    await accounts.connect('ext-a', { instance: 'https://a.example.com', account: mona, credential: token('a') });
    await accounts.connect('ext-b', { instance: 'https://b.example.com', account: mona, credential: token('b') });
    await Promise.all([
      accounts.setPreferences('ext-a', { sessionComments: true }),
      accounts.setPreferences('ext-b', { sessionComments: false }),
      accounts.setMapping('ext-a', { defaultProjectPath: null, containerProjectPaths: {} }),
    ]);
    expect(await accounts.preferences('ext-a')).toEqual({ sessionComments: true });
    expect(await accounts.preferences('ext-b')).toEqual({ sessionComments: false });
  });

  it('keeps a reported problem on its account until the provider reports ok, and starts a reconnected or activated account clean', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The token was revoked' })).toMatchObject({ accepted: true, changed: true });
    let view = await accounts.publicView('ext-yt');
    expect(view.accounts[0]).toMatchObject({ status: 'valid', health: { state: 'needs-attention', reason: 'The token was revoked' } });
    expect(typeof view.accounts[0].health.checkedAt).toBe('number');

    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'ok' })).toMatchObject({ accepted: true, changed: true, health: null });
    view = await accounts.publicView('ext-yt');
    expect(view.accounts[0].health).toBeUndefined();

    await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The token was revoked' });
    await accounts.activate('ext-yt', key('u-1'));
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toBeUndefined();

    await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The site now needs SSO' });
    const stored = await accounts.read('ext-yt');
    await accounts.updateCredential('ext-yt', key('u-1'), token('renewed'), stored.accounts[0].revision);
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toMatchObject({ reason: 'The site now needs SSO' });

    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('fresh') });
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toBeUndefined();
  });

  it('ignores a health report for a changed revision or an account that is gone', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    const stored = await accounts.read('ext-yt');
    const revision = stored.accounts[0].revision;
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'x' }, '00000000-0000-4000-8000-000000000000')).toMatchObject({ accepted: false, changed: false });
    expect(await accounts.setHealth('ext-yt', 'nobody', { state: 'needs-attention', reason: 'x' })).toMatchObject({ accepted: false, changed: false });
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toBeUndefined();
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'x' }, revision)).toMatchObject({ accepted: true, changed: true });
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toEqual({ state: 'needs-attention', reason: 'x', checkedAt: expect.any(Number) });
  });

  it('keeps a warning out of the credential store so the previous strict reader still loads every account', async () => {
    const { accounts, dir } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: account('u-2', 'bob'), credential: token('b') });
    await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The token was revoked' });

    const raw = await fs.readFile(trackerAccountsPersistPath(dir), 'utf8');
    const previousRelease = trackerAccountsStoreSchema.safeParse(JSON.parse(raw));
    expect(previousRelease.success).toBe(true);
    if (!previousRelease.success) return;
    expect(previousRelease.data.trackers['ext-yt'].accounts.map((entry) => entry.credential)).toEqual([token('a'), token('b')]);

    const health = JSON.parse(await fs.readFile(trackerAccountsHealthPersistPath(dir), 'utf8'));
    expect(health.trackers['ext-yt'][key('u-1')]).toMatchObject({ state: 'needs-attention', reason: 'The token was revoked' });
    expect((await accounts.read('ext-yt')).accounts.map((entry) => entry.credential)).toEqual([token('a'), token('b')]);
  });

  it('writes nothing and keeps the first report for an identical repeat', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    const writeFile = vi.spyOn(fs, 'writeFile');
    const first = await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The token was revoked' });
    const writes = writeFile.mock.calls.length;
    const second = await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'The token was revoked' });
    expect(writeFile.mock.calls.length).toBe(writes);
    expect(second).toEqual({ accepted: true, changed: false, health: first.health });
    const cleared = await accounts.setHealth('ext-yt', key('u-1'), { state: 'ok' });
    expect(cleared).toMatchObject({ accepted: true, changed: true, health: null });
    const writesAfterClear = writeFile.mock.calls.length;
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'ok' })).toMatchObject({ accepted: true, changed: false, health: null });
    expect(writeFile.mock.calls.length).toBe(writesAfterClear);
  });

  it('fails an account change when the sidecar cannot be read and keeps every saved warning', async () => {
    const { accounts, dir } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: account('u-2', 'bob'), credential: token('b') });
    await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'first' });
    await accounts.setHealth('ext-yt', key('u-2'), { state: 'needs-attention', reason: 'second' });

    const healthPath = trackerAccountsHealthPersistPath(dir);
    const originalRead = fs.readFile.bind(fs);
    const readFile = vi.spyOn(fs, 'readFile').mockImplementation((file, ...rest) => (
      file === healthPath
        ? Promise.reject(Object.assign(new Error('sidecar read failed'), { code: 'EIO' }))
        : originalRead(file, ...rest)
    ));
    await expect(accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('fresh') })).rejects.toMatchObject({ code: 'INVALID_TRACKER_ACCOUNTS_STORE' });
    readFile.mockRestore();

    expect((await accounts.publicView('ext-yt')).accounts.map((entry) => entry.health?.reason)).toEqual(['first', 'second']);
    expect((await accounts.read('ext-yt')).accounts.map((entry) => entry.credential)).toEqual([token('a'), token('b')]);
  });

  it('keeps a warning when the credential write fails after the change was prepared', async () => {
    const { accounts, dir } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: account('u-2', 'bob'), credential: token('b') });
    await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'first' });

    const credentialPath = trackerAccountsPersistPath(dir);
    const originalWrite = fs.writeFile.bind(fs);
    const writeFile = vi.spyOn(fs, 'writeFile').mockImplementation((file, ...rest) => (
      String(file).startsWith(`${credentialPath}.tmp-`)
        ? Promise.reject(Object.assign(new Error('no space left'), { code: 'ENOSPC' }))
        : originalWrite(file, ...rest)
    ));
    await expect(accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('fresh') })).rejects.toMatchObject({ code: 'ENOSPC' });
    await expect(accounts.activate('ext-yt', key('u-1'))).rejects.toMatchObject({ code: 'ENOSPC' });
    await expect(accounts.removeAccount('ext-yt', key('u-1'))).rejects.toMatchObject({ code: 'ENOSPC' });
    writeFile.mockRestore();

    const stored = await accounts.read('ext-yt');
    expect(stored.accounts.map((entry) => [entry.credential.token, entry.health?.reason])).toEqual([['a', 'first'], ['b', undefined]]);
  });

  it('drops a report that started before the same account was reactivated', async () => {
    const { accounts } = await store();
    await accounts.connect('ext-yt', { instance: 'https://yt.example.com', account: mona, credential: token('a') });
    const revision = (await accounts.read('ext-yt')).accounts[0].revision;
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'still there' }, revision)).toMatchObject({ accepted: true, changed: true });
    await accounts.activate('ext-yt', key('u-1'));
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toBeUndefined();
    expect(await accounts.setHealth('ext-yt', key('u-1'), { state: 'needs-attention', reason: 'stale' }, revision)).toMatchObject({ accepted: false, changed: false });
    expect((await accounts.publicView('ext-yt')).accounts[0].health).toBeUndefined();
  });
});
