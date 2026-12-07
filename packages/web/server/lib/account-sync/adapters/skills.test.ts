import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, it, vi } from 'vitest';

import { installSkillsFromRepository } from '../../skills-catalog/install.js';
import { appendInstalledSources, readInstalledSources } from '../../skills-catalog/installed-sources.js';
import { nodeCompression } from '../compression.js';
import { createSyncEngine } from '../engine.js';
import { startFakeSyncServer } from '../test-support/fake-sync-server.js';
import { writeFixtureFile } from '../test-support/library-fixture.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createTestKeys, newSharedKeyring } from '../test-support/test-keys.js';
import { createHttpSyncTransport } from '../transport.js';
import { createSkillsAdapter } from './skills.js';

libraryAdapterTests('skills', 'fixture/SKILL.md', (root) => {
  const file = path.join(root, 'skills', 'fixture', 'SKILL.md');
  return {
    adapter: createSkillsAdapter({ dataDir: root, homeDir: root, openCodeConfigDir: root }),
    write: (value) => writeFixtureFile(file, `---\nname: fixture\ndescription: Fixture\n---\n${value}\n`),
    remove: () => fs.unlink(file),
    failRead: () => fs.writeFile(path.join(root, 'skills-installed-sources.json'), '{broken'),
  };
});

it('syncs the Git commit and reinstalls it after the branch has advanced', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-pinned-skill-'));
  const server = await startFakeSyncServer();
  const git = async (...args: string[]) => (await promisify(execFile)('git', args, { cwd: root })).stdout.trim();
  try {
    await git('init', '-b', 'main', 'source');
    const source = 'https://library.invalid/example/repository#main';
    const local = path.join(root, 'source');
    await git('init', '--bare', 'repository.git');
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${path.join(root, 'repository.git')}.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://library.invalid/example/repository.git');
    const publish = async (value: string) => {
      await writeFixtureFile(path.join(local, 'pinned', 'SKILL.md'), `---\nname: pinned\ndescription: Fixture\n---\n${value}`);
      await git('-C', local, 'add', '.');
      await git('-C', local, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', value);
      await git('--git-dir', path.join(root, 'repository.git'), 'fetch', local, 'main:main');
      return git('-C', local, 'rev-parse', 'HEAD');
    };
    const commit = await publish('first');
    const shared = newSharedKeyring();
    const make = async (name: string) => {
      const directory = path.join(root, name);
      await fs.mkdir(directory);
      const id = `device_${name}_00000000000`;
      const token = server.addDevice(id);
      const adapter = createSkillsAdapter({ dataDir: directory, homeDir: directory, openCodeConfigDir: directory });
      const engine = createSyncEngine({
        dataDir: directory, keys: createTestKeys(id, shared),
        transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => token }),
        compression: nodeCompression, adapters: [adapter],
        policy: () => ({ accountSync: true, accountSyncSecrets: false }), kindEnabled: () => true,
      });
      return { directory, engine, adapter, provenance: path.join(directory, 'skills-installed-sources.json') };
    };
    const a = await make('a');
    const b = await make('b');
    const result = await installSkillsFromRepository({
      source, scope: 'user', userSkillDir: path.join(a.directory, 'skills'), selections: [{ skillDir: 'pinned' }],
      recordInstall: (entry) => appendInstalledSources([{ ...entry, sourceId: 'direct', sourceRef: source }], a.provenance),
    });
    expect(result).toMatchObject({ ok: true, installed: [{ commit }] });
    await publish('second');
    await a.engine.syncAll();
    expect((await a.adapter.list()).items.map((entry) => entry.key)).toEqual(['pinned']);
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.skills?.deferred).toEqual([]);
    expect(await fs.readFile(path.join(b.directory, 'skills', 'pinned', 'SKILL.md'), 'utf8')).toContain('\nfirst');
    expect(readInstalledSources(b.provenance, true).get('pinned')?.[0]?.commit).toBe(commit);
    expect(server.rows('skills')).toHaveLength(1);
    expect((await b.adapter.read('pinned')).item.body).toEqual((await a.adapter.read('pinned')).item.body);
    const aFolder = path.join(a.directory, 'skills', 'pinned');
    const renamed = `${aFolder}-renamed`;
    await fs.rename(aFolder, renamed);
    await a.engine.syncAll();
    expect((await a.adapter.list()).items.map((entry) => entry.key)).toEqual(['pinned']);
    expect(server.rows('skills')).toMatchObject([{ deleted: false }]);
    const bSkill = path.join(b.directory, 'skills', 'pinned', 'SKILL.md');
    await fs.appendFile(bSkill, '\nLocal edit to installed copy');
    await fs.rm(renamed, { recursive: true });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.skills?.deferred).toEqual([expect.objectContaining({ key: 'pinned', reason: 'Installed skill has local file edits' })]);
    expect(await fs.readFile(bSkill, 'utf8')).toContain('Local edit to installed copy');
  } finally {
    vi.unstubAllEnvs();
    await server.close();
    await fs.rm(root, { force: true, recursive: true });
  }
}, 20_000);

it('reports an incomplete scan when a synced skill file became a symlink', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-skills-link-'));
  try {
    const adapter = createSkillsAdapter({ dataDir: root, homeDir: root, openCodeConfigDir: root });
    const file = path.join(root, 'skills', 'fixture', 'SKILL.md');
    await writeFixtureFile(file, 'body');
    expect((await adapter.list()).scopes).toEqual([{ id: 'global', complete: true }]);
    await fs.rm(file);
    await fs.symlink(path.join(root, 'elsewhere.md'), file);
    const listing = await adapter.list();
    expect(listing.items).toEqual([]);
    expect(listing.scopes).toEqual([{ id: 'global', complete: false }]);
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
