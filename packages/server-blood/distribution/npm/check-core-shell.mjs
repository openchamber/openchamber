import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/opencode/external-plugin-bridge.js');
const { createExternalBridgePluginSource } = await import(pathToFileURL(file));
const root = await mkdtemp(resolve(tmpdir(), 'shell-input-'));
let dispose;
try {
  const module = resolve(root, 'plugin.mjs');
  await writeFile(module, createExternalBridgePluginSource(resolve(root, 'offline.json')));
  const plugin = (await import(pathToFileURL(module))).default;
  const handlers = new Map();
  const shell = { input: {
    fields: { workdir: { annotate: options => options } },
    mapFields(edit) { return { fields: edit(this.fields) }; },
  } };
  const transforms = [];
  dispose = await plugin.setup({
    tool: { transform: async fn => transforms.push(fn) },
    session: { hook: async (name, fn, filter) => {
      if (filter?.providerID === 'opencode') handlers.set(name, fn);
    } },
    model: { list: async () => ({ data: [{ providerID: 'opencode', id: 'paid', cost: [{ input: 1, output: 1 }] }] }) },
    agent: { transform: async fn => transforms.push(fn) },
    permission: { hook: async (name, fn) => transforms.push([name, fn]) },
  });
  const { SHELL_DESCRIPTION_PLUGIN_HELPERS } = await import(pathToFileURL(resolve(file, '../shell-description-plugin.js')));
  const schema = resolve(root, 'schema.mjs');
  await writeFile(schema, `${SHELL_DESCRIPTION_PLUGIN_HELPERS}\nexport { askForShellDescription };`);
  const { askForShellDescription } = await import(pathToFileURL(schema));
  askForShellDescription({ get: () => shell, update: (_, edit) => edit(shell) });
  const description = shell.input.fields.description;
  assert.ok(description.description);
  for (const name of ['context', 'compaction', 'generate']) {
    assert.ok(handlers.has(name), name);
    for (const [id, field, keep] of [['zen-free', description, false], ['paid', description, true], ['zen-free', { description: 'custom' }, true]]) {
      const properties = { description: field, command: {} };
      await handlers.get(name)({ model: { providerID: 'opencode', id }, tools: { shell: { input: { properties } } } });
      assert.equal(Object.hasOwn(properties, 'description'), keep);
      assert.ok(properties.command);
    }
  }
  console.log('context, compaction, generate: free, paid and custom shell inputs passed');
} finally {
  dispose?.();
  await rm(root, { recursive: true, force: true });
}
