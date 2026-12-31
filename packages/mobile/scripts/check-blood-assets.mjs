import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBloodArtifact } from '../../../scripts/blood-release-pair.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const mobile = join(root, 'packages/mobile');
const source = join(root, 'dist');
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory())
  .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
  .sort();

checkBloodArtifact(root);
const expected = files(source);
for (const project of ['android/app/src/main/assets/public', 'ios/App/App/public']) {
  const output = join(mobile, project);
  assert.deepEqual(files(output), [...expected, 'cordova.js', 'cordova_plugins.js'].sort(), project);
  for (const name of expected) {
    const original = join(source, name === 'index.html' ? 'mobile.html' : name);
    assert.ok(readFileSync(original).equals(readFileSync(join(output, name))), `${project}/${name}`);
  }
  console.log(`${project}: ${expected.length} files match the Blood UI export with mobile.html as index.html`);
}
