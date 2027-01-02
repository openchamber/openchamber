import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { installDictation } from './build-dictation.mjs';
import { component, targets } from './select.mjs';
import { missingSubpaths } from './check-inventory.mjs';
import { checkBloodReleasePair } from '../../../../scripts/blood-release-pair.mjs';

const [version, input, mode, revision, target, localBinding] = process.argv.slice(2);
assert.match(version, /^\d+\.\d+\.\d+(-canary\.\d+\.\d+)?$/);
const bundled = mode === '--local';
const local = bundled || mode === '--local-split';
assert(!mode || local);
if (revision !== undefined) {
  assert(local);
  assert.match(revision, /^[0-9a-f]{40}$/);
}
if (target !== undefined) assert(local && targets.includes(target));
if (localBinding !== undefined) assert(local && target);
const selected = local ? [target ?? `${process.platform}-${process.arch}`] : targets;
const from = (key) => local ? resolve(input) : resolve(input, key, 'direct.tar.gz');
const text = (name) => readFileSync(name, 'utf8').trim();
const output = resolve(`openchamber-web-${version}.tgz`);
const archive = (key) => `openchamber-web-${key}-${version}.tgz`;
assert(!existsSync(output));
process.umask(0o077);

for (const key of selected) {
  const file = from(key);
  assert(existsSync(file), `Missing npm release input: ${file}`);
  if (!bundled) assert(!existsSync(archive(key)), `Existing package: ${archive(key)}`);
  if (!local) {
    const dir = join(input, key);
    if (!key.startsWith('linux-')) {
      assert.equal(text(join(dir, 'source')), execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
      assert.equal(text(join(dir, 'version')), version);
    }
    assert.equal(execFileSync('sha256sum', [file], { encoding: 'utf8' }).slice(0, 64), text(join(dir, 'sha256')));
  }
}

function machine(path, os, arch) {
  const fd = openSync(path, 'r');
  const header = Buffer.alloc(64);
  try {
    assert.equal(readSync(fd, header), header.length);
    const arm = arch === 'arm64';
    if (os === 'linux') {
      assert.equal(header.subarray(0, 6).toString('hex'), '7f454c460201');
      assert.equal(header.readUInt16LE(18), arm ? 183 : 62);
    } else if (os === 'darwin') {
      assert.equal(header.readUInt32LE(), 0xfeedfacf);
      assert.equal(header.readUInt32LE(4), arm ? 0x100000c : 0x1000007);
    } else {
      assert.equal(header.readUInt16LE(), 0x5a4d);
      assert.equal(readSync(fd, header, 0, 6, header.readUInt32LE(60)), 6);
      assert.equal(header.readUInt32LE(), 0x4550);
      assert.equal(header.readUInt16LE(4), arm ? 0xaa64 : 0x8664);
    }
  } finally {
    closeSync(fd);
  }
}

function extract(key, root) {
  mkdirSync(root, { recursive: true });
  execFileSync('tar', ['--no-same-owner', '-xzf', from(key), '-C', root]);
  assert(!existsSync(join(root, 'package.json')));
}

function pack(root, pkg, destination) {
  writeFileSync(join(root, 'package.json'), JSON.stringify(pkg, null, 2), { flag: 'wx' });
  execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--mode=u+rwX,go+rX,go-w',
    '-czf', destination, '-C', join(root, '..'), 'package']);
}

const work = mkdtempSync(resolve('.oc-npm-'));
const web = join(work, 'public/package');
const optionalDependencies = {};
const cliHashes = {};
let uiDigest;
try {
  mkdirSync(web, { recursive: true });
  for (const key of selected) {
    const [os, cpu] = key.split('-');
    const name = component(os, cpu, true);
    const root = join(work, key, 'package');
    extract(key, root);
    const suffix = os === 'win32' ? '.exe' : '';
    const cli = join(root, `bin/openchamber${suffix}`);
    const launcher = join(root, `bin/openchamber-server${suffix}`);
    const server = join(root, `libexec/server${suffix}`);
    machine(cli, os, cpu);
    machine(server, os, cpu);
    if (os === 'win32') machine(launcher, os, cpu);
    else for (const file of [cli, launcher, server]) accessSync(file, constants.X_OK);
    checkBloodReleasePair(root, uiDigest, os);
    const receipt = readFileSync(join(root, 'ui-server.sha256'));
    uiDigest = createHash('sha256').update(receipt.subarray(receipt.indexOf(10) + 1)).digest('hex');
    assert(statSync(launcher).size && statSync(join(root, 'dist/index.html')).size);
    execFileSync('sha256sum', ['--strict', '--quiet', '-c', 'SHA256SUMS'], { cwd: root });
    const registry = 'server/built-in-extensions';
    const builtIns = join(web, 'build', registry);
    if (key === selected[0]) cpSync(join(root, registry), builtIns, { recursive: true });
    assert.deepEqual(JSON.parse(text(join(root, registry, 'registry.json'))), JSON.parse(text(join(builtIns, 'registry.json'))));
    if (os === 'linux') {
      assert(text(launcher).split('\n').includes('export OPENCHAMBER_VERSION="${OPENCHAMBER_VERSION:-' + version + '}"'));
      execFileSync('sha256sum', ['--strict', '--quiet', '-c', 'SHA256SUMS'], { cwd: join(root, 'data') });
      assert(statSync(join(root, 'libexec/opencode-server/serve.mjs')).size);
    } else assert.equal(text(join(root, 'libexec/version')), version);
    if (key === `${process.platform}-${process.arch}`) {
      assert.equal(execFileSync(cli, ['--version'], { encoding: 'utf8' }).trim(), version);
    }
    optionalDependencies[name] = version;
    cliHashes[name] = createHash('sha256').update(readFileSync(cli)).digest('hex');
    const binding = join(root, 'bin/openchamber.node');
    if (localBinding) {
      copyFileSync(localBinding, binding);
    }
    if (!local) assert(existsSync(binding), `${key} has no bin/openchamber.node`);
    if (existsSync(binding)) {
      machine(binding, os, cpu);
      if (!bundled && key === `${process.platform}-${process.arch}`) {
        const installed = join(work, 'public/node_modules', name, 'bin');
        mkdirSync(installed, { recursive: true });
        copyFileSync(binding, join(installed, 'openchamber.node'));
        writeFileSync(join(installed, '../package.json'), JSON.stringify({ name, version }));
      }
    }
    const pkg = { name, version, bin: { [`openchamber-${key}`]: `bin/openchamber${suffix}` }, os: [os], cpu: [cpu], ...(os === 'linux' && { libc: ['glibc'] }),
      ...installDictation(root, os, cpu), ...(local && { private: true }) };
    if (bundled) {
      const destination = join(web, 'node_modules', name);
      mkdirSync(join(destination, '..'), { recursive: true });
      writeFileSync(join(root, 'package.json'), JSON.stringify(pkg), { flag: 'wx' });
      renameSync(root, destination);
    } else {
      pack(root, pkg, join(work, archive(key)));
      rmSync(root, { recursive: true });
    }
  }
  execFileSync('bun', ['--no-env-file', '--no-install', join(import.meta.dirname, 'build-subpaths.mjs'), web], { stdio: 'inherit' });
  execFileSync('bun', ['--no-env-file', '--no-install', join(import.meta.dirname, 'build-api.mjs'), web], { stdio: 'inherit' });
  for (const path of ['build/server/index.d.ts', 'build/server/index.js']) assert(statSync(join(web, path)).size);
  const exports = {
    '.': { types: './build/server/index.d.ts', default: './build/server/index.js' },
    './server/*': './build/server/*',
    './package.json': './package.json',
  };
  copyFileSync(join(import.meta.dirname, 'README.md'), join(web, 'README.md'));
  copyFileSync(join(import.meta.dirname, 'select.mjs'), join(web, 'select.mjs'));
  writeFileSync(join(web, 'build/select.mjs'), "export * from '../select.mjs';\n");
  mkdirSync(join(web, 'bin'));
  copyFileSync(join(import.meta.dirname, 'launch.cjs'), join(web, 'bin/openchamber.exe'));
  writeFileSync(join(web, 'bin/package.json'), '{ "type": "commonjs" }\n');
  copyFileSync(join(import.meta.dirname, 'legacy-bin.cjs'), join(web, 'bin/cli.js'));
  mkdirSync(join(web, 'build/bin'), { recursive: true });
  copyFileSync(join(import.meta.dirname, 'legacy-cli.js'), join(web, 'build/bin/cli.js'));
  mkdirSync(join(web, 'build/opencode-server/assets'), { recursive: true });
  copyFileSync(join(import.meta.dirname, 'legacy-opencode.mjs'), join(web, 'build/opencode-server/serve.mjs'));
  writeFileSync(join(web, 'build/opencode-server/assets/manifest.json'), '{}\n');
  pack(web, {
    name: '@openchamber/web', version, type: 'module', exports,
    description: 'Self-hosted workspace for AI coding agents. Work with one agent or coordinate dozens from your browser or phone.',
    engines: { node: '>=24.14.0', opencode: '>=2.2.4' },
    bin: { openchamber: 'bin/openchamber.exe' }, scripts: { preinstall: 'node select.mjs', postinstall: 'node select.mjs --installed' },
    optionalDependencies, cliHashes,
    main: './build/server/index.js', types: './build/server/index.d.ts',
    ...(local && { private: true, ocDevRevision: revision }),
    ...(bundled && { bundledDependencies: Object.keys(optionalDependencies) }),
  }, join(work, 'web.tgz'));
  const missing = missingSubpaths(web);
  if (missing.length) {
    const message = `${missing.length} missing paths, exports or changed resources from cc3aa12a9, including ${missing.slice(0, 3).join(', ')}`;
    if (!local) throw new Error(message);
    console.warn(`Private test package: ${message}`);
  }
  execFileSync(process.execPath, [join(import.meta.dirname, 'check-types.mjs'), join(work, 'web.tgz')], { stdio: 'inherit' });
  const modules = join(work, 'public/node_modules');
  mkdirSync(modules, { recursive: true });
  symlinkSync(dirname(createRequire(new URL('../../../ui/package.json', import.meta.url)).resolve('vitest/package.json')), join(modules, 'vitest'));
  const foreign = target !== undefined && target !== `${process.platform}-${process.arch}`;
  for (const check of foreign ? [] : ['check-exports.mjs', 'check-named-exports.mjs', 'check-account-routes.mjs']) {
    execFileSync(process.execPath, ['--input-type=module', '-', resolve(import.meta.dirname, '../../../..')], {
      cwd: web, input: readFileSync(join(import.meta.dirname, check)),
      stdio: ['pipe', 'inherit', 'inherit'],
    });
  }
  if (!bundled) {
    for (const key of selected) renameSync(join(work, archive(key)), archive(key));
  }
  renameSync(join(work, 'web.tgz'), output);
} finally {
  rmSync(work, { recursive: true, force: true });
}
