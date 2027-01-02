import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants, copyFileSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBloodReleasePair } from '../../../../scripts/blood-release-pair.mjs';
import { readPinnedOpenCodeServerVersion, verifyOpenCodeServer } from '../../../electron/scripts/opencode-server-staging.mjs';
import { checkWindowsFiles } from '../../../electron/scripts/windows-executable.mjs';
import { validateRegistry } from '../../../extensions/validate.mjs';

const [arch, kit, ui, binaries, core, digest, output, cli] = process.argv.slice(2);
assert.ok(['x64', 'arm64'].includes(arch) && output && process.argv.length <= 10,
  'direct.mjs ARCH WINDOWS-CHECKS.zip UI-ROOT LINK-DIR CORE CORE-MANIFEST-SHA256 OUTPUT.tar.gz [CLI.exe]');
const here = dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(readFileSync(join(here, '../../../../package.json'))).version;
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const reserved = /^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)|[\\:*?"<>|\x00-\x1f]|[ .]$/i;

function files(dir) {
  assert.ok(lstatSync(dir).isDirectory(), dir);
  const seen = new Set();
  return readdirSync(dir).sort().flatMap(name => {
    assert.ok(!reserved.test(name) && !seen.has(name.toUpperCase()), name);
    seen.add(name.toUpperCase());
    const file = join(dir, name);
    const st = lstatSync(file);
    if (st.isDirectory()) return files(file);
    assert.ok(st.isFile(), file);
    return file;
  });
}
function sums(base, entries) {
  return entries.map(file => `${hash(file)}  ${relative(base, file)}\n`).join('');
}
function copy(src, dest) {
  assert.ok(lstatSync(src).isFile(), src);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest, constants.COPYFILE_EXCL);
}
const tmp = mkdtempSync(join(dirname(resolve(output)), '.windows-'));
try {
  const root = join(tmp, 'direct');
  execFileSync('go', ['run', join(here, 'pack.go'), arch, kit, ui, binaries, root], { stdio: 'inherit' });
  const bundle = join(root, 'libexec/opencode-server');
  const receipt = join(core, 'SHA256SUMS');
  assert.ok(lstatSync(receipt).isFile());
  const original = readFileSync(receipt, 'utf8');
  assert.equal(createHash('sha256').update(original).digest('hex'), digest, 'Windows Core digest differs');
  const supplied = files(core).filter(file => file !== receipt);
  for (const file of supplied) copy(file, join(bundle, relative(core, file)));
  const copied = supplied.map(file => join(bundle, relative(core, file)));
  assert.deepEqual(sums(bundle, copied).trimEnd().split('\n').sort(), original.trimEnd().split('\n').sort());
  assert.ok(lstatSync(join(bundle, 'node.exe')).size > 0);
  assert.notEqual(JSON.parse(readFileSync(join(bundle, 'assets/manifest.json'))).mode, 'node_modules');
  verifyOpenCodeServer(bundle, { platform: 'win32', arch, version: readPinnedOpenCodeServerVersion() });
  const registry = join(root, 'server/built-in-extensions');
  copy(join(here, '../../../extensions/registry.json'), join(registry, 'registry.json'));
  const { extensions } = await validateRegistry(registry, version);
  assert.equal(extensions.length, 0, 'Nonempty Windows registry requires pinned built-in guests');
  writeFileSync(join(root, 'libexec/version'), `${version}\n`, { flag: 'wx' });
  if (cli) {
    copy(cli, join(root, 'bin/openchamber.exe'));
    copy(join(binaries, 'oc-cli-commands.exe'), join(root, 'libexec/oc-cli-commands.exe'));
    copy(join(binaries, 'openchamber.node'), join(root, 'bin/openchamber.node'));
  }
  const data = join(root, 'data');
  const voice = sums(data, files(join(data, 'espeak-ng-data')));
  assert.ok(lstatSync(join(data, 'espeak-ng-data/phontab')).size);
  writeFileSync(join(data, 'SHA256SUMS'), voice, { flag: 'wx' });
  const native = sums(root, [...files(join(root, 'bin')), ...files(join(root, 'libexec')), join(root, 'ui-server.sha256')]);
  writeFileSync(join(root, 'SHA256SUMS'), native, { flag: 'wx' });
  await checkWindowsFiles(root, arch, native, ['bin', 'lib', 'libexec']);
  await checkWindowsFiles(data, arch, voice, ['espeak-ng-data']);
  checkBloodReleasePair(root, undefined, 'win32');
  if (arch === 'x64') execFileSync('bash', [join(here, 'floor.sh'), root, binaries], { stdio: 'inherit' });
  const tar = join(tmp, 'direct.tar.gz');
  execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--mode=u+rwX,go+rX,go-w',
    '-czf', tar, '-C', root, '.']);
  linkSync(tar, output);
  console.log(`${hash(output)}  ${output}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
