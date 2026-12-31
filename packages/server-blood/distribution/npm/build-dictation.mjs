import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';

const shared = createRequire(new URL('../../../host-shared/package.json', import.meta.url));

export function installDictation(root, os, cpu) {
  const modules = join(root, 'node_modules');
  const dependencies = {};
  const optionalDependencies = {};
  const platform = os === 'win32' ? 'win' : os;
  for (const library of ['sherpa-onnx', 'piper-phonemize']) {
    const wrapper = `${library}-node`;
    const addon = `${library}-${platform}-${cpu}`;
    const manifest = shared.resolve(`${wrapper}/package.json`);
    const local = createRequire(manifest);
    const native = local.resolve(`${addon}/package.json`);
    const { optionalDependencies: leaves, ...staged } = local(manifest);
    dependencies[wrapper] = staged.version;
    optionalDependencies[addon] = leaves[addon];
    assert.equal(local(native).version, leaves[addon]);
    for (const [file, name] of [[manifest, wrapper], [native, addon]]) {
      cpSync(dirname(file), join(modules, name), {
        recursive: true, filter: path => basename(path) !== 'node_modules',
      });
    }
    writeFileSync(join(modules, wrapper, 'package.json'), JSON.stringify(staged, null, 2));
  }

  const source = dirname(shared.resolve('7zip-bin/package.json'));
  const target = join(modules, '7zip-bin');
  dependencies['7zip-bin'] = shared('7zip-bin/package.json').version;
  const binary = join(os === 'darwin' ? 'mac' : platform, cpu, os === 'win32' ? '7za.exe' : '7za');
  mkdirSync(dirname(join(target, binary)), { recursive: true });
  for (const file of ['package.json', 'LICENSE.txt', 'index.js', 'index.d.ts', '7x.sh', binary]) {
    copyFileSync(join(source, file), join(target, file));
  }
  chmodSync(join(target, binary), 0o755);
  chmodSync(join(target, '7x.sh'), 0o755);
  return { dependencies, optionalDependencies, bundledDependencies: Object.keys({ ...dependencies, ...optionalDependencies }) };
}
