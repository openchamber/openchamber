import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createThemeRuntime, ThemeImportStorageError } = await import(pathToFileURL(path.resolve(root, 'lib/appearance/theme-runtime.js')));
  const themesDir = await fs.mkdtemp(path.join(tmpdir(), 'theme-runtime-'));
  const colors = names => Object.fromEntries(names.split(' ').map(key => [key, '#abc']));
  const document = {
    metadata: { id: 'sky', name: ' Sky ', variant: 'dark', tags: ['tag'] },
    colors: {
      primary: colors('base'), surface: colors('background foreground muted mutedForeground elevated'),
      interactive: colors('border'), status: colors('error warning success info'),
      syntax: { base: colors('keyword string number function variable type comment operator') },
    },
    background: { image: 'sky.png' },
  };
  const warnings = [];
  let failing = false;
  const runtime = createThemeRuntime({
    fsPromises: { ...fs, async rename(src, dest) {
      if (failing && dest.endsWith('.json')) throw new Error('disk error');
      await fs.rename(src, dest);
    } },
    path, themesDir, maxThemeJsonBytes: 65536, logger: { warn: message => warnings.push(message) },
  });
  const calls = [];
  const stop = runtime.subscribeChanges(value => calls.push(value));
  try {
    const normalized = runtime.normalizeThemeJson(document);
    assert.equal(normalized.colors, document.colors);
    assert.equal(normalized.metadata.name, 'Sky');
    assert.equal(runtime.normalizeThemeJson({ ...document, colors: {} }), null);
    const result = {};
    const image = Buffer.from('89504e470d0a1a0a', 'hex');
    const background = { image, name: 'sky.png' };
    assert.equal(await runtime.importTheme('sky', themes => {
      assert.equal(themes.size, 0);
      return { result, document, background };
    }), result);
    assert.deepEqual((await runtime.readSyncThemes('sky')).get('sky').image, image);
    failing = true;
    await assert.rejects(runtime.importTheme('sky', () => ({
      result, document, background: { ...background, image: Buffer.concat([image, image]) },
    })), /disk error/);
    failing = false;
    assert.deepEqual((await runtime.readThemeBackgroundImage('sky')).bytes, image);
    await assert.rejects(runtime.importTheme('sky', () => ({
      result, document: { ...document, background: { image: 'unknown.png' } },
    })), error => error instanceof ThemeImportStorageError && error.code === 'pending-background');
    await fs.writeFile(path.join(themesDir, 'sky.json'), '{');
    assert.equal((await runtime.readCustomThemesFromDisk())[0].metadata.id, 'sky');
    await runtime.deleteImportedTheme('sky');
    const added = await runtime.saveImportedTheme(document);
    assert.deepEqual(await runtime.saveImportedTheme(document), added);
    stop();
    await runtime.deleteImportedTheme(added.metadata.id);
    assert.deepEqual(calls, [false, true, true, true]);
    return { added, calls, normalized, warnings };
  } finally {
    await fs.rm(themesDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Theme normalization, cache recovery, background rollback, imports and subscriptions match');
