import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { access, chmod, constants, copyFile, cp, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bloodPlatform } from '../blood-platform.mjs';
import { readBinaryArchitecture, readElfArchitecture } from './binary-architecture.mjs';
import { resolveTargetArchitecture } from './target-architecture.mjs';
import { verifyOpenCodeServer } from './opencode-server-staging.mjs';
import { checkWindowsFiles } from './windows-executable.mjs';

export { checkWindowsFiles };

export function bloodTarget(options = {}) {
  bloodPlatform(options.platform);
  return resolveTargetArchitecture(options).node;
}

export async function checkBloodUI(dist) {
  await access(path.join(dist, 'index.html'));
  await access(path.join(dist, 'mini-chat.html'));
}

/** `contents: false` skips the checksums of every file: development starts the same unpacked package again and again. */
export async function checkBloodResources(root, manifest, { contents = true } = {}) {
  const arch = bloodTarget();
  const platform = process.platform;
  const pin = manifest.devDependencies['@opencode/server'];
  const file = (name) => path.join(root, name);
  const { checkBloodReleasePair } = await import('../../../scripts/blood-release-pair.mjs');
  checkBloodReleasePair(root);
  if (platform !== 'linux' && (await readFile(file('libexec/version'), 'utf8')).trim() !== manifest.version) {
    throw new Error(`Expected ${platform} desktop runtime ${manifest.version}`);
  }
  await access(file(bloodPlatform().launcher), constants.X_OK);
  await checkBloodUI(file('dist'));
  const { validateRegistry } = await import('../../extensions/validate.mjs');
  const { extensions } = await validateRegistry(file('server/built-in-extensions'), manifest.version);
  if (extensions.length) {
    const active = await validateRegistry(file('libexec/built-in-extensions'), manifest.version);
    if (JSON.stringify(active.extensions) !== JSON.stringify(extensions)) throw new Error('Blood extension registries differ');
  }
  const resources = { platform, arch, version: manifest.version, opencode: pin, extensions: extensions.length };
  if (platform === 'win32') {
    if (contents) {
      await checkWindowsFiles(root, arch, await readFile(file('SHA256SUMS'), 'utf8'), ['bin', 'lib', 'libexec']);
      await checkWindowsFiles(file('data'), arch, await readFile(file('data/SHA256SUMS'), 'utf8'), ['espeak-ng-data']);
    }
    for (const name of ['libexec/git2.dll', 'libexec/sqlite3.dll', 'libexec/onnxruntime.dll', 'libexec/opencode-server/node.exe', 'data/espeak-ng-data/phontab']) {
      await access(file(name));
    }
    await checkBloodBundle(file('libexec/opencode-server'), pin);
    return resources;
  }
  const mac = platform === 'darwin';
  if (mac) {
    const node = file('libexec/opencode-server/node');
    await access(node, constants.X_OK);
    if (readBinaryArchitecture(node, platform) !== arch) throw new Error(`Expected macOS ${arch} Core runtime`);
  }
  const owner = 'packages/server-blood';
  const modules = `${owner}/node_modules/@opencode`;
  const launcher = await readFile(file('bin/openchamber-server'), 'utf8');
  if (!mac && !launcher.includes(`\${OPENCHAMBER_VERSION:-${manifest.version}}`)) {
    throw new Error(`Expected Blood launcher for OpenChamber ${manifest.version}`);
  }
  const account = existsSync(file('ACCOUNT.sha256')) || existsSync(file(owner));
  if (!account && await checkBloodBundle(file('libexec/opencode-server'), pin)) {
    throw new Error('The direct Blood package requires a standalone OpenCode bundle');
  }
  for (const name of account ? ['core', 'server'] : []) {
    const pkg = JSON.parse(await readFile(file(`${modules}/${name}/package.json`), 'utf8'));
    if (pkg.name !== `@opencode/${name}` || pkg.version !== pin) throw new Error(`Expected @opencode/${name}@${pin}`);
  }
  const libraries = (await readdir(file('lib'), { recursive: true, withFileTypes: true }))
    .filter(entry => !entry.isDirectory())
    .map(entry => path.relative(file('lib'), path.join(entry.parentPath, entry.name)));
  if (!libraries.some((name) => mac ? /^libgit2(\.[\d.]+)?\.dylib$/.test(name) : name.startsWith('libgit2.so.'))) {
    throw new Error('Missing native Git library');
  }
  const extension = mac ? 'dylib' : 'so';
  const pty = mac ? `darwin-${arch}` : `linux-${arch}-gnu`;
  const executables = [
    ...(mac ? [] : ['bin/openchamber-native', 'libexec/oc-cli-commands']), 'libexec/server', 'libexec/npm-owner',
    'libexec/oc-workflow-vm',
    ...(account ? ['libexec/owner-bun', `${owner}/managed`, `${owner}/owner-bun`,
      `${modules}/pty-${pty}/bin/opencode-pty`] : ['libexec/oc-workflow-engine']),
  ];
  for (const name of executables) await access(file(name), constants.X_OK);
  for (const name of [
    ...executables, ...libraries.map((lib) => `lib/${lib}`),
    ...(account ? [`${owner}/core.node`, `${owner}/registration.${extension}`, `${owner}/live-noexec.${extension}`] : []),
    ...(mac && account ? [`${owner}/node_modules/@parcel/watcher-darwin-${arch}/watcher.node`] : []),
  ]) {
    if (readBinaryArchitecture(file(name), platform) !== arch) throw new Error(`Expected ${platform} ${arch}: ${name}`);
  }
  for (const [cwd, sums] of !contents ? [] : [[root, account ? ['SHA256SUMS', 'ACCOUNT.sha256'] : ['SHA256SUMS']], [file('data'), ['SHA256SUMS']]]) {
    if (mac) execFileSync('/usr/bin/shasum', ['-a', '256', '-c', ...sums], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
    else execFileSync(process.env.OC_NIX_SHA256SUM || '/usr/bin/sha256sum', ['--strict', '--quiet', '-c', ...sums], { cwd });
  }
  return resources;
}

export function bloodCoreInput(root, source) {
  const cli = process.env.OPENCHAMBER_BLOOD_OPENCODE_CLI;
  const bundle = process.env.OPENCHAMBER_BLOOD_OPENCODE_BUNDLE;
  if (process.platform !== 'linux') {
    if (cli !== undefined || bundle !== undefined) throw new Error('Mac and Windows require Core from the verified distribution');
    return { bundle: path.join(source, 'libexec/opencode-server') };
  }
  if (bundle !== undefined) {
    if (cli !== undefined) throw new Error('Choose either a Blood OpenCode CLI or a bundle');
    if (!path.isAbsolute(bundle)) throw new Error('Expected an absolute path to the Blood OpenCode bundle');
    return { bundle };
  }
  if (cli !== undefined) return { cli };
  const installed = path.join(source, 'libexec', 'opencode-server');
  const staged = path.join(root, 'resources', 'opencode-server');
  return { bundle: [installed, staged].find(file => existsSync(file)) };
}

export async function checkBloodBundle(bundle, version) {
  const assets = JSON.parse(await readFile(path.join(bundle, 'assets', 'manifest.json'), 'utf8'));
  if (process.platform === 'win32' && assets.mode === 'node_modules') throw new Error('Windows requires standalone Core');
  if (assets.mode !== 'node_modules') {
    const arch = bloodTarget();
    verifyOpenCodeServer(bundle, { platform: process.platform, arch, version });
    if (process.platform === 'win32' && readBinaryArchitecture(path.join(bundle, 'launch.exe'), 'win32') !== arch) {
      throw new Error(`Expected Windows ${arch} Core launcher`);
    }
    return false;
  }
  if (assets.version !== version || assets.photonWasm !== 'photon_rs_bg.wasm') {
    throw new Error(`Expected Blood OpenCode bundle ${version}`);
  }
  await access(path.join(bundle, 'serve.mjs'), constants.R_OK);
  await access(path.join(bundle, 'assets', assets.photonWasm), constants.R_OK);
  return true;
}

const cliDigests = new Map([
  ['2.7.0', 'bf3ddd8cf109662af4653847461b6e557dc3cf5b1595af72bfea8dbc837f9f6a'],
]);

export async function checkBloodCli(file, version) {
  const expected = cliDigests.get(version);
  if (process.platform !== 'linux' || bloodTarget() !== 'x64' || !expected || !path.isAbsolute(file) || readElfArchitecture(file) !== 'x64') {
    throw new Error(`Expected an absolute path to @opencode/cli-linux-x64@${version} bin/opencode`);
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error(`OpenCode CLI does not match the pinned Linux x64 build ${version}`);
  return expected;
}

export async function installBloodCli(file, resources, manifest) {
  const dir = path.join(resources, 'opencode-cli');
  const target = path.join(dir, 'opencode');
  await mkdir(dir);
  await copyFile(file, target, constants.COPYFILE_EXCL);
  await checkBloodCli(target, manifest.devDependencies['@opencode/server']);
  await chmod(target, 0o755);
}

export async function installBloodBundle(bundle, resources, manifest) {
  const target = path.join(resources, 'opencode-server');
  await cp(bundle, target, { recursive: true, verbatimSymlinks: true, force: false, errorOnExist: true });
  if (await checkBloodBundle(target, manifest.devDependencies['@opencode/server'])) {
    const modules = '../openchamber-native/packages/server-blood/node_modules';
    await access(path.join(target, modules, '@opencode/core/package.json'));
    await symlink(modules, path.join(target, 'node_modules'));
  }
  const executable = manifest.build.linux.executableName;
  if (!/^[a-zA-Z0-9_-]+$/.test(executable)) throw new Error('Invalid desktop executable name');
  await access(path.join(resources, '..', executable), constants.X_OK);
  await writeFile(path.join(target, 'launch'), `#!/bin/sh
set -eu
dir=\${0%/*}
export ELECTRON_RUN_AS_NODE=1
exec "$dir/../../${executable}" "$dir/serve.mjs" "$@"
`, { mode: 0o755, flag: 'wx' });
}

export async function installBloodResources(source, resources, manifest) {
  const target = path.join(resources, 'openchamber-native');
  await cp(source, target, { recursive: true, verbatimSymlinks: true, force: false, errorOnExist: true });
  await checkBloodResources(target, manifest);
  if (process.platform === 'win32') {
    await cp(path.join(target, 'dist'), path.join(resources, 'web-dist'), { recursive: true, errorOnExist: true, force: false });
  } else {
    await symlink('openchamber-native/dist', path.join(resources, 'web-dist'));
  }
}
