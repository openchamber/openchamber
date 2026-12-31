import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { component } from './select.mjs';

test('npm components follow the host OS and architecture', () => {
  for (const os of ['linux', 'darwin', 'win32']) {
    for (const cpu of ['x64', 'arm64']) {
      assert.equal(component(os, cpu, os === 'linux'), `@openchamber/web-${os}-${cpu}`);
    }
  }
  assert.throws(() => component('linux', 'x64', false));
  assert.throws(() => component('linux', 'arm', true));
  assert.throws(() => component('darwin', 'ia32'));
  assert.throws(() => component('freebsd', 'x64'));
});

test('an installation without its component names the package and the repair', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'oc-select-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = `@openchamber/web-${process.platform}-${process.arch}`;
  const web = join(root, 'lib/node_modules/@openchamber/web');
  const write = (dir, pkg) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
  };
  write(web, { name: '@openchamber/web', version: '1.2.3', type: 'module', exports: { './package.json': './package.json' },
    optionalDependencies: { [name]: '1.2.3' } });
  write(join(web, 'bin'), { type: 'commonjs' });
  copyFileSync(new URL('select.mjs', import.meta.url), join(web, 'select.mjs'));
  copyFileSync(new URL('launch.cjs', import.meta.url), join(web, 'bin/openchamber.exe'));
  const open = () => spawnSync(process.execPath, [join(web, 'bin/openchamber.exe'), '--version'], { encoding: 'utf8' });
  const installed = env => spawnSync(process.execPath, [join(web, 'select.mjs'), '--installed'], { encoding: 'utf8', env });

  const missing = open();
  assert.equal(missing.status, 1);
  assert(missing.stderr.includes(`${name}@1.2.3, but it is missing`));
  assert(missing.stderr.includes(`npm install -g --allow-scripts=@openchamber/web --include=optional --prefix ${root} @openchamber/web@1.2.3`));
  assert.equal(installed({}).status, 1);

  const native = join(web, 'node_modules', name);
  write(native, { name, version: '1.2.2' });
  assert(open().stderr.includes('but found 1.2.2'));

  // npm still shows a rejected component to scripts, but has not linked its command.
  write(native, { name, version: '1.2.3' });
  const npm = { npm_config_user_agent: 'npm/11.19.1 node/v24.22.3 linux x64' };
  assert.match(installed(npm).stderr, /npm rejected the archive/);
  mkdirSync(join(web, 'node_modules/.bin'));
  const command = `openchamber-${process.platform}-${process.arch}${process.platform === 'win32' ? '.cmd' : ''}`;
  writeFileSync(join(web, 'node_modules/.bin', command), '');
  assert.equal(installed(npm).status, 0);
});
