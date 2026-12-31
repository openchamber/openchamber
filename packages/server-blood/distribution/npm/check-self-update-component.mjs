import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { openRetainedRelease } = await import(path.resolve(process.argv[2], 'lib/self-update/retained-release.js'));
const component = `@openchamber/web-${process.platform}-${process.arch}`;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-component-'));
const write = (folder, manifest) => {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify(manifest));
};
for (const [manager, modules] of [['npm', web => path.join(web, 'node_modules')], ['bun', web => path.resolve(web, '../..')]]) {
  for (const [installed, ready] of [[undefined, false], ['1.0.0', false], ['2.0.0', true]]) {
    const web = path.join(root, `${manager}-${installed}`, 'node_modules/@openchamber/web');
    write(web, { version: '2.0.0', optionalDependencies: { [component]: '2.0.0' } });
    if (installed) write(path.join(modules(web), component), { version: installed });
    const release = openRetainedRelease(web, manager);
    assert(release.retain() && release.stash('2.0.0'));
    assert.equal(release.isReady('2.0.0'), ready, `${manager} with component ${installed}`);
  }
}
fs.rmSync(root, { recursive: true, force: true });
console.log('a release without its platform component is never started');
