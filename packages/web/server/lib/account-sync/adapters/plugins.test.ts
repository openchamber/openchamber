import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';

import { createPluginSwitchStore } from '../../opencode/plugin-switches.js';
import { writeFixtureFile } from '../test-support/library-fixture.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createPluginsAdapter } from './plugins.js';
import { jsonItem } from './support.js';

const create = (root: string) => {
  const filePath = path.join(root, 'plugin-switches.json');
  const pluginSwitchStore = createPluginSwitchStore({ filePath });
  const adapter = createPluginsAdapter({ dataDir: root, openCodeConfigDir: root, pluginSwitchStore, refreshPluginSwitches: async () => undefined });
  return { adapter, pluginSwitchStore, filePath };
};

libraryAdapterTests('plugins', 'fixture.ts', (root) => {
  const { adapter, filePath } = create(root);
  const file = path.join(root, 'plugins', 'fixture.ts');
  return {
    adapter,
    write: (value) => writeFixtureFile(file, `export default ${JSON.stringify(value)};`),
    remove: () => fs.unlink(file),
    failRead: () => fs.writeFile(filePath, '{"disabled":false}'),
  };
});

it('merges portable switches as a set and leaves machine-local paths in the owner', async () => {
  const root = await fs.mkdtemp(path.join(process.env.TMPDIR ?? '/tmp', 'sync-switches-'));
  try {
    const { adapter, pluginSwitchStore } = create(root);
    const localPath = `plugin:${path.join(root, 'fixture.ts')}`;
    pluginSwitchStore.set(localPath, false);
    pluginSwitchStore.set('plugin:one', false);
    const current = await adapter.read('switches');
    expect(current.item.body).toEqual(jsonItem({ disabled: ['plugin:one'] }).body);
    const merged = adapter.merge?.({
      key: 'switches', base: jsonItem({ disabled: ['plugin:prior'] }),
      local: { item: current.item, t: 1, device: 'a' },
      remote: { item: jsonItem({ disabled: ['plugin:prior', 'plugin:two'] }), t: 2, device: 'b' },
    });
    if (merged?.type !== 'merged') throw new Error('Switch set was not merged');
    expect(await adapter.apply([{ type: 'put', key: 'switches', scope: 'global', item: merged.item, expectedRevision: current.revision }]))
      .toEqual([{ key: 'switches', result: 'applied', revision: (await adapter.read('switches')).revision }]);
    expect((await adapter.read('switches')).item.body).toEqual(jsonItem({ disabled: ['plugin:one', 'plugin:two'] }).body);
    expect(pluginSwitchStore.read()).toEqual({ ok: true, resources: [localPath, 'plugin:one', 'plugin:two'].sort() });
    const revision = (await adapter.read('switches')).revision;
    expect(await adapter.apply([{ type: 'delete', key: 'switches', scope: 'global', expectedRevision: revision }]))
      .toEqual([{ key: 'switches', result: 'applied', revision: null }]);
    expect((await adapter.list()).items).toEqual([]);
    expect(pluginSwitchStore.read()).toEqual({ ok: true, resources: [localPath] });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('reports an incomplete scan when a synced plugin file became a symlink', async () => {
  const root = await fs.mkdtemp(path.join(process.env.TMPDIR ?? '/tmp', 'sync-plugins-link-'));
  try {
    const { adapter } = create(root);
    const file = path.join(root, 'plugins', 'fixture.ts');
    await writeFixtureFile(file, 'export default {};');
    expect((await adapter.list()).scopes).toEqual([{ id: 'global', complete: true }]);
    await fs.rm(file);
    await fs.symlink(path.join(root, 'elsewhere.ts'), file);
    const listing = await adapter.list();
    expect(listing.items).toEqual([]);
    expect(listing.scopes).toEqual([{ id: 'global', complete: false }]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('removes a plugin ref listed in both global config files without blocking other changes', async () => {
  const root = await fs.mkdtemp(path.join(process.env.TMPDIR ?? '/tmp', 'sync-plugins-twice-'));
  try {
    const { adapter, pluginSwitchStore } = create(root);
    await fs.writeFile(path.join(root, 'opencode.json'), JSON.stringify({ plugin: ['twice-plugin', 'kept-plugin'] }));
    await fs.writeFile(path.join(root, 'opencode.jsonc'), JSON.stringify({ plugin: ['twice-plugin'] }));
    pluginSwitchStore.set('plugin:one', false);
    const twice = await adapter.read('ref/twice-plugin');
    const switches = await adapter.read('switches');
    expect(await adapter.apply([
      { type: 'delete', key: 'ref/twice-plugin', scope: 'global', expectedRevision: twice.revision },
      { type: 'delete', key: 'switches', scope: 'global', expectedRevision: switches.revision },
    ])).toEqual([
      { key: 'ref/twice-plugin', result: 'applied', revision: null },
      { key: 'switches', result: 'applied', revision: null },
    ]);
    expect((await adapter.list()).items.map((entry) => entry.key)).toEqual(['ref/kept-plugin']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
