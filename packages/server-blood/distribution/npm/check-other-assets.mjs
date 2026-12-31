import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(path.resolve(process.argv[2], `lib/appearance/theme-${name}.js`)));
const api = await load('assets');
const { createThemeFolderWatch } = await load('watch');
const { materializeThemeAuthoringSkill } = await load('authoring');
const dir = await fs.mkdtemp(path.join(tmpdir(), 'theme-'));
const deps = { fsPromises: fs, path, themesDir: dir, instanceDir: dir };
let notifications = 0;
const watch = createThemeFolderWatch({ ...deps, onChange: () => notifications++, pollMs: 60000 });
try {
  await watch.ready;
  const assets = api.createThemeAssets(deps);
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  await fs.writeFile(path.join(dir, 'test.txt'), png);
  await watch.check();
  await watch.check();
  assert.equal(notifications, 0);
  await fs.writeFile(path.join(dir, 'real.png'), png);
  await fs.symlink('real.png', path.join(dir, 'link.png'));
  await fs.writeFile(path.join(dir, 'sample.woff2'), 'wOF2');
  await watch.check();
  await watch.check();
  assert.equal(notifications, 1);
  assert.equal((await assets.readAsset('real.png', api.BACKGROUND_IMAGE)).type, 'image/png');
  assert.equal(await assets.readAsset('link.png', api.BACKGROUND_IMAGE), null);
  assert.equal((await assets.readAsset('sample.woff2', api.FONT_FILE)).type, 'font/woff2');
  const fonts = await assets.fontFileRevisions({ ui: 'sample.woff2', code: 'missing.ttf' });
  assert.deepEqual(fonts.missing, ['code']);
  const theme = { background: { image: 'real.png', opacity: 0.4 } };
  assert.deepEqual(api.withThemeBackgroundImage(theme, undefined), { opacity: 0.4 });
  assert.equal(api.themeBackgroundImage(theme), 'real.png');
  const command = await materializeThemeAuthoringSkill(deps);
  const target = path.join(dir, 'skills/openchamber-themes/SKILL.md');
  assert.ok(command.template.includes(target));
  assert.ok((await fs.readFile(target, 'utf8')).includes(dir));
  console.log('Theme image and font signatures, symlinks, folder notifications and authoring skill passed');
} finally {
  watch.stop();
  await fs.rm(dir, { recursive: true, force: true });
}
