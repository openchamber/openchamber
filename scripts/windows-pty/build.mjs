import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const gyp = createRequire(require.resolve('@electron/rebuild', { paths: [path.resolve(import.meta.dirname, '../../packages/electron')] }));
const pty = path.dirname(require.resolve('node-pty/package.json'));
const api = path.dirname(require.resolve('node-addon-api/package.json'));
const output = path.resolve(import.meta.dirname, '../../packages/host-shared/lib/terminal/conpty');
const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe');
const vs = execFileSync(vswhere, ['-products', '*', '-version', '[17.0,18.0)', '-latest', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
if (!vs) throw new Error('Visual Studio 2022 Build Tools required');
if (require('node-pty/package.json').version !== '1.2.0-beta.19' ||
    require('node-addon-api/package.json').version !== '8.9.2' || gyp('node-gyp/package.json').version !== '12.4.0') {
  throw new Error('Unexpected ConPTY build inputs. Check bun.lock and the native patch.');
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-pty-'));
const run = (file, args) => execFileSync(file, args, { cwd: tmp, stdio: 'inherit' });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function download(name, expected, file) {
  const response = await fetch(`https://nodejs.org/dist/v24.20.0/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== expected) throw new Error(`Unexpected digest for ${name}`);
  fs.writeFileSync(path.join(tmp, file), bytes);
}

try {
  fs.cpSync(path.join(pty, 'src/win'), path.join(tmp, 'src/win'), { recursive: true });
  run('git', ['apply', path.join(import.meta.dirname, 'conpty.patch')]);
  fs.copyFileSync(gyp.resolve('node-gyp/src/win_delay_load_hook.cc'), path.join(tmp, 'hook.cc'));
  await download('node-v24.20.0-headers.tar.gz', '7b2141e77e66ab23ead6b200c546afc5837136e3075d8a3ac5a67e540dcc59c1', 'headers.tar.gz');
  run('tar', ['-xzf', 'headers.tar.gz']);
  const hashes = {};
  for (const [arch, hash] of Object.entries({
    x64: '63ec831bbf164d1b23197d6fac1944dfb146534e332889ca0755d250e8dedff9',
    arm64: '88dea6ff6656445ee22ed8843816d8d90d707c3d05228bd0a3ad56ea30e8a395',
  })) {
    await download(`win-${arch}/node.lib`, hash, 'node.lib');
    run('cmd.exe', ['/d', '/c', 'call', path.join(import.meta.dirname, 'compile.cmd'), arch, api, vs]);
    hashes[arch] = digest(fs.readFileSync(path.join(tmp, `${arch}.node`)));
  }
  for (const arch of Object.keys(hashes)) {
    const dir = path.join(output, `win32-${arch}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(tmp, `${arch}.node`), path.join(dir, 'conpty.node'));
  }
  fs.copyFileSync(path.join(pty, 'LICENSE'), path.join(output, 'LICENSE.txt'));
  fs.writeFileSync(path.join(output, 'sha256.json'), `${JSON.stringify(hashes, null, 2)}\n`);
  console.log(hashes);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
