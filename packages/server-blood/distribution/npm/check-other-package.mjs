import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(path.resolve(root, `lib/appearance/theme-${name}.js`)));
  const { createThemePackages, ThemePackageError } = await load('package');
  const { createThemeAssets } = await load('assets');
  const { writeStoredZip } = await load('archive');
  const themesDir = await fs.mkdtemp(path.join(tmpdir(), 'packages-'));
  try {
    const metadata = { id: 'sky.blue', name: 'Sky' };
    const theme = { metadata, background: { image: 'sky.png' }, fontFiles: { ui: 'text.woff2' } };
    const bytes = writeStoredZip([
      { name: 'theme.json', data: Buffer.from(JSON.stringify(theme)) },
      { name: 'sky.png', data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') },
      { name: 'text.woff2', data: Buffer.from('wOF2') },
    ]);
    const deps = { path, themesDir, fsPromises: fs };
    const pkg = createThemePackages({
      ...deps, maxThemeJsonBytes: 32768, normalizeThemeJson: value => value,
      readAsset: createThemeAssets(deps).readAsset,
      listThemes: async () => (await fs.readdir(themesDir)).filter(file => file.endsWith('.json')).length
        ? [JSON.parse(await fs.readFile(path.join(themesDir, 'sky.blue.json'), 'utf8'))] : [],
    });
    const plan = await pkg.inspect(bytes);
    assert.equal(plan.conflict, null);
    await assert.rejects(pkg.install(bytes, { digest: 'stale', replace: null }), error =>
      error instanceof ThemePackageError && error.code === 'changed');
    const installed = await pkg.install(bytes, { digest: plan.digest, replace: null });
    assert.deepEqual(installed, plan.theme);
    const second = await pkg.inspect(bytes);
    await assert.rejects(pkg.install(bytes, { digest: plan.digest, replace: null }), { code: 'conflict' });
    assert.deepEqual(await pkg.install(bytes, { digest: plan.digest, replace: second.conflict }), installed);
    let calls = 0;
    const data = await pkg.download('https://openchamber.dev/theme', async (url, init) => {
      assert.equal(init.redirect, 'manual');
      calls++;
      return calls === 1 ? new Response(null, { status: 302, headers: { location: '/file' } }) : new Response(bytes);
    });
    assert.equal(calls, 2);
    assert.deepEqual(data, bytes);
    await assert.rejects(pkg.download('http://bad.test/', () => assert.fail()), { code: 'source' });
    return { second, result: await pkg.exportPackage(metadata.id), files: (await fs.readdir(themesDir)).sort() };
  } finally {
    await fs.rm(themesDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Theme inspection, real install, replacement conflicts, streamed download and export match');
