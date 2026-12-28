import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { listInstalledGuests, toPublicGuest } from './catalog.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { guestGrantScope } from './grant-scope.js';
import { installGuestFromPath } from './install.js';
import { setCapabilityGrants } from './persist.js';

const enterprise = (allowedExtensions = []) => ({ enterpriseMode: true, allowedExtensions });
const withOrigins = { origins: ['https://api.acme.test'] };

describe('enterpriseBlockedCapabilities', () => {
  test('refuses what acts on sessions or steers agents, unless the repository is allowed', () => {
    const guest = { service: { entry: 'service/main.js', runtime: 'host' }, sessionControl: {}, instructions: true, skills: 'skills', opencodePlugin: 'plugin' };
    const refused = ['service', 'sessionControl', 'instructions', 'skills', 'opencodePlugin'];
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise()).sort()).toEqual([...refused].sort());
    expect(enterpriseBlockedCapabilities({ skills: 'skills' }, { source: 'path' }, enterprise())).toEqual(['skills']);
    // Code inside OpenCode itself: refused from any source but an allowed repository or an allowed local folder.
    expect(enterpriseBlockedCapabilities({ opencodePlugin: 'plugin' }, { source: 'path' }, enterprise())).toEqual(['opencodePlugin']);
    expect(enterpriseBlockedCapabilities({ opencodePlugin: 'plugin' }, { source: 'path' }, { ...enterprise(), allowLocalExtensions: true })).toEqual([]);
    expect(enterpriseBlockedCapabilities({ opencodePlugin: 'plugin' }, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
    expect(enterpriseBlockedCapabilities({ opencodePlugin: 'plugin' }, { source: 'path' }, { enterpriseMode: false, allowedExtensions: [] })).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
  });

  test('refuses nothing outside enterprise mode', () => {
    expect(enterpriseBlockedCapabilities({ origins: withOrigins.origins }, { source: 'zip' }, { enterpriseMode: false, allowedExtensions: [] })).toEqual([]);
  });

  test('refuses what could send data out, from any source but an allowed repository', () => {
    const guest = { origins: ['https://api.acme.test'] };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['origins']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'path' }, enterprise(['https://github.com/acme/ext']))).toEqual(['origins']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/other/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual(['origins']);
  });

  test('refuses app links, which can carry data out, from any source but an allowed repository', () => {
    const guest = { urlSchemes: ['slack'] };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['urlSchemes']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
  });

  test('refuses tool frames from untrusted sources in enterprise mode', () => {
    const guest = { tools: [{ match: 'metrics_*', output: 'frame', frame: { entry: 'tool/index.html' } }] };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['toolFrames']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'path' }, enterprise())).toEqual(['toolFrames']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'path' }, { ...enterprise(), allowLocalExtensions: true })).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, { enterpriseMode: false, allowedExtensions: [] })).toEqual([]);
    expect(enterpriseBlockedCapabilities({ tools: [{ match: 'metrics_*', output: 'json' }] }, { source: 'zip' }, enterprise())).toEqual([]);
  });

  test('allows a listed repository however its URL is spelled', () => {
    const guest = { origins: ['https://api.acme.test'] };
    const policy = enterprise(['https://github.com/acme/ext']);
    for (const gitUrl of ['https://github.com/acme/ext.git', 'https://GitHub.com/acme/ext/', 'git@github.com:acme/ext.git']) {
      expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl }, policy)).toEqual([]);
    }
  });

  test('an entry ending in a slash allows every repository under it, and nothing beside it', () => {
    const guest = { origins: ['https://api.acme.test'] };
    const policy = enterprise(['https://github.com/acme/']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/new-ext#my-branch' }, policy)).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'git@github.com:acme/team/tool.git' }, policy)).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme-other/ext' }, policy)).toEqual(['origins']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme' }, policy)).toEqual(['origins']);
  });

  test('allowLocalExtensions opens a local folder for developers, never a ZIP', () => {
    const guest = { origins: ['https://api.acme.test'] };
    const policy = { enterpriseMode: true, allowedExtensions: [], allowLocalExtensions: true };
    expect(enterpriseBlockedCapabilities(guest, { source: 'path' }, policy)).toEqual([]);
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, policy)).toEqual(['origins']);
  });

  test('leaves packages that cannot send data out alone', () => {
    expect(enterpriseBlockedCapabilities({}, { source: 'zip' }, enterprise())).toEqual([]);
  });
});

const writeGuest = async (root, id, contributes = {}) => {
  await fs.mkdir(path.join(root, 'panel'), { recursive: true });
  await fs.writeFile(path.join(root, 'panel', 'index.html'), '<html></html>');
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: `@openchamber/${id}`,
    version: '1.0.0',
    openchamber: {
      apiVersion: 1,
      contributes: { panel: { id, name: id, icon: 'window', entry: 'panel/index.html' }, ...contributes },
    },
  }));
};

describe('extensions in enterprise mode', () => {
  afterEach(() => {
    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  });

  test('refuses to install a package that could send data out, and installs one that cannot', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-enterprise-'));
    const persistPath = path.join(dir, 'extensions.json');
    await writeGuest(path.join(dir, 'reach'), 'reach-out', withOrigins);
    await writeGuest(path.join(dir, 'quiet'), 'stay-home');
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';

    const refused = await installGuestFromPath(path.join(dir, 'reach'), persistPath);
    expect(refused).toEqual({ ok: false, code: 'enterprise-mode', capabilities: ['origins'] });
    expect((await installGuestFromPath(path.join(dir, 'quiet'), persistPath)).ok).toBe(true);
    expect((await listInstalledGuests({ persistPath })).map((guest) => guest.id)).toEqual(['stay-home']);
  });

  test('drops an installed package\'s approved grants once enterprise mode turns on', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-ext-enterprise-'));
    const persistPath = path.join(dir, 'extensions.json');
    await writeGuest(path.join(dir, 'reach'), 'reach-later', withOrigins);
    expect((await installGuestFromPath(path.join(dir, 'reach'), persistPath)).ok).toBe(true);
    const [installed] = await listInstalledGuests({ persistPath });
    await setCapabilityGrants(installed.id, persistPath, ['origins'], guestGrantScope(installed));
    const [approved] = await listInstalledGuests({ persistPath });
    expect(approved.capabilityGrants).toEqual(['origins']);
    expect(toPublicGuest(approved).storageId).toEqual(expect.any(String));

    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    const [guest] = await listInstalledGuests({ persistPath });
    expect(guest.enterpriseBlocked).toEqual(['origins']);
    expect(guest.capabilityGrants).not.toContain('origins');
    expect(toPublicGuest(guest)).not.toHaveProperty('storageId');

    delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    const [restored] = await listInstalledGuests({ persistPath });
    expect(restored.enterpriseBlocked).toBeUndefined();
    expect(restored.capabilityGrants).toEqual(['origins']);
    expect(toPublicGuest(restored).storageId).toEqual(expect.any(String));
  });
});

describe('session content in enterprise mode', () => {
  test('OpenCode reads are gated with the service that would receive them', () => {
    const guest = { service: { entry: 's.js', runtime: 'host', provides: ['opencode'] } };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['service', 'opencode']);
  });

  test('marks are not gated by themselves: the service that sets them is', () => {
    const guest = { service: { entry: 'service/main.js', runtime: 'host', keepRunning: true }, marks: true };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['service']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
  });

  test('provider account access requires an allowed extension in enterprise mode', () => {
    const guest = { service: { entry: 'service/main.js', runtime: 'host' }, providerAccounts: true };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['service', 'providerAccounts']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
  });

  test('transcript is gated with the service that would receive it', () => {
    const guest = { service: { entry: 'service/main.js', runtime: 'host' }, sessionEvents: { events: ['turn-finished'], content: true } };
    expect(enterpriseBlockedCapabilities(guest, { source: 'zip' }, enterprise())).toEqual(['service', 'transcript']);
    expect(enterpriseBlockedCapabilities(guest, { source: 'git', gitUrl: 'https://github.com/acme/ext' }, enterprise(['https://github.com/acme/ext']))).toEqual([]);
  });
});
