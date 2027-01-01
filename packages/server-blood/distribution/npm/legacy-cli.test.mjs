import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// A unit saved by 2.12.1 runs `<runtime> …/@openchamber/web/build/bin/cli.js serve --foreground …`, an older one …/bin/cli.js.
test('a startup service saved by an older version reaches the native command', { skip: process.platform === 'win32' }, async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'oc-legacy-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = `@openchamber/web-${process.platform}-${process.arch}`;
  const web = join(root, 'node_modules/@openchamber/web');
  const native = join(root, 'node_modules', name);
  mkdirSync(join(web, 'build/bin'), { recursive: true });
  mkdirSync(join(native, 'bin'), { recursive: true });
  writeFileSync(join(web, 'package.json'), JSON.stringify({ name: '@openchamber/web', version: '1.2.3', type: 'module',
    exports: { './package.json': './package.json' }, optionalDependencies: { [name]: '1.2.3' } }));
  writeFileSync(join(native, 'package.json'), JSON.stringify({ name, version: '1.2.3' }));
  copyFileSync(new URL('select.mjs', import.meta.url), join(web, 'select.mjs'));
  copyFileSync(new URL('legacy-cli.js', import.meta.url), join(web, 'build/bin/cli.js'));
  mkdirSync(join(web, 'bin'));
  writeFileSync(join(web, 'bin/package.json'), '{ "type": "commonjs" }\n');
  copyFileSync(new URL('legacy-bin.cjs', import.meta.url), join(web, 'bin/cli.js'));
  const command = join(native, 'bin/openchamber');
  writeFileSync(command, `#!/bin/sh
[ "$1" = wait ] || { printf '%s|' "$@"; exit 7; }
trap 'echo stopped; exit 0' TERM
echo ready
while :; do sleep 0.1; done
`);
  chmodSync(command, 0o755);

  const runtimes = [process.execPath, ...(spawnSync('bun', ['--version']).status === 0 ? ['bun'] : [])];
  for (const [runtime, cli] of runtimes.flatMap(name => [[name, join(web, 'build/bin/cli.js')], [name, join(web, 'bin/cli.js')]])) {
    const once7 = spawnSync(runtime, [cli, 'serve', '--host', '0.0.0.0', 'a b'], { encoding: 'utf8' });
    assert.equal(once7.stdout, 'serve|--host|0.0.0.0|a b|', runtime);
    assert.equal(once7.status, 7, runtime);

    const service = spawn(runtime, [cli, 'wait'], { stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    service.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output === 'ready\n') service.kill('SIGTERM');
    });
    const [code] = await once(service, 'close');
    assert.equal(output, 'ready\nstopped\n', runtime);
    assert.equal(code, 0, runtime);
  }
});
