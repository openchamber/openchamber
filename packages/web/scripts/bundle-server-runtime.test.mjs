import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'vitest';
import { pathToFileURL } from 'node:url';

const build = new URL('./bundle-server-runtime.mjs', import.meta.url).href;

test('bundles twice without forking shared state, moving resources, or loading lazy code', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-bundle-web-'));
  try {
    await fs.mkdir(path.join(dir, 'lib'));
    const fixtureFiles = {
      'package.json': '{"type":"module"}',
      'index.js': "export const runtime = await import('./runtime.js');",
      'runtime.js': "export { shared } from './lib/shared.js'; export { read } from './lib/asset.js'; export const load = () => import('./lib/lazy.js');",
      'lib/shared.js': 'export const shared = new Map();',
      'lib/asset.js': "import { readFileSync } from 'node:fs'; export const read = () => readFileSync(new URL('./fixture.txt', import.meta.url), 'utf8');",
      'lib/fixture.txt': 'fixture text',
      'lib/lazy.js': "globalThis.ocFixtureLoaded = true; export const value = 'lazy';",
    };
    await Promise.all(Object.entries(fixtureFiles).map(([name, code]) => fs.writeFile(path.join(dir, name), code)));
    const buildScript = `
      const { bundleServerRuntime } = await import(${JSON.stringify(build)});
      await bundleServerRuntime(${JSON.stringify(dir)}, ['import "@openchamber/web/server/lib/shared.js";']);
    `;
    const bundledPaths = { entry: pathToFileURL(path.join(dir, 'index.js')).href, shared: pathToFileURL(path.join(dir, 'lib/shared.js')).href };
    const check = `
      import assert from 'node:assert/strict';
      const { runtime } = await import(${JSON.stringify(bundledPaths.entry)});
      const { shared } = await import(${JSON.stringify(bundledPaths.shared)});
      assert.equal(runtime.shared, shared);
      assert.equal(runtime.read(), 'fixture text');
      assert.equal(globalThis.ocFixtureLoaded, undefined);
      assert.equal((await runtime.load()).value, 'lazy');
      assert.equal(globalThis.ocFixtureLoaded, true);
    `;
    execFileSync('bun', ['-e', buildScript]);
    execFileSync(process.execPath, ['--input-type=module', '-e', check]);
    const superseded = path.join(dir, 'bundle-stale.js');
    await fs.writeFile(superseded, 'export const value = "old";');
    execFileSync('bun', ['-e', buildScript]);
    await assert.rejects(fs.access(superseded), { code: 'ENOENT' });
    execFileSync(process.execPath, ['--input-type=module', '-e', check]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('maps bundled code to the original source line and file', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-bundle-maps-')));
  try {
    const server = path.join(dir, 'build', 'server');
    await fs.mkdir(path.join(server, 'lib'), { recursive: true });
    const emitted = [
      ['index.js', "export const runtime = await import('./runtime.js');"],
      ['runtime.js', "export { explode } from './lib/explode.js';"],
      ['lib/explode.js', "export const explode = () => { throw new Error('boom'); };\n//# sourceMappingURL=explode.js.map"],
      // Line 1 of the emitted module is line 5 of its source.
      ['lib/explode.js.map', JSON.stringify({ version: 3, file: 'explode.js', sources: ['../../../server/lib/explode.ts'], names: [], mappings: 'AAIA,8BAA8B' })],
    ];
    await Promise.all(emitted.map(([name, text]) => fs.writeFile(path.join(server, name), text)));
    await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
    execFileSync('bun', ['-e', `const { bundleServerRuntime } = await import(${JSON.stringify(build)}); await bundleServerRuntime(${JSON.stringify(server)});`]);
    const stack = execFileSync(process.execPath, ['--enable-source-maps', '--input-type=module', '-e', `
      const { runtime } = await import(${JSON.stringify(pathToFileURL(path.join(server, 'index.js')).href)});
      try { runtime.explode(); } catch (error) { console.log(error.stack); }
    `], { encoding: 'utf8' });
    assert.ok(stack.includes(`${path.join(dir, 'server', 'lib', 'explode.ts')}:5:`), stack);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
