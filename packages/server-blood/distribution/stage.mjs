import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loader as hostLoader, multiarch } from './linux-host.mjs';

const checkingInputs = process.argv[2] === '--inputs';
const [binary, ui, root] = process.argv.slice(2);
const stage = checkingInputs ? process.argv[3] : dirname(binary);
const profile = checkingInputs ? process.argv[4] : process.argv[7];
const engine = 'oc-workflow-engine';
const vm = 'oc-workflow-vm';
const workflows = profile === 'native' ? [vm] : [vm, engine];
if (profile !== undefined) {
  assert.ok(profile === 'native' || profile === 'paired', 'Unknown workflow profile');
  if (profile === 'native') {
    for (const dir of checkingInputs ? [stage] : [stage, join(root, 'libexec')]) {
      assert.equal(lstatSync(join(dir, engine), { throwIfNoEntry: false }), undefined, 'Unexpected workflow engine');
    }
  }
}
async function imageHash(path, executable = true) {
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && stat.size, `Expected a nonempty native image: ${path}`);
  if (executable) assert.ok(stat.mode & 0o100, `Expected executable ${path}`);
  const hash = createHash('sha256');
  for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
  return hash.digest();
}

async function workflowImages(dir) {
  const header = readFileSync(join(stage, 'include/automation_digest.h'), 'utf8');
  const mode = profile === 'native' ? 'OCWF_NATIVE_ONLY' : 'OCWF_HAS_ENGINE';
  assert.ok(header.startsWith(`#define ${mode} 1\n`), 'Workflow profile does not match server pin');
  const images = [];
  for (const name of workflows) {
    const hash = await imageHash(join(dir, name));
    const symbol = name === vm ? 'automation_digest' : 'engine_digest';
    assert.ok(header.includes(` ${symbol}[32] = {${hash.join(',')}};`), `Workflow resource pin mismatch: ${name}`);
    images.push(`${hash.toString('hex')}  libexec/${name}`);
  }
  return images;
}

if (checkingInputs) {
  const mode = process.argv[5];
  assert.ok(mode === 'account' || mode === 'standalone');
  const images = await workflowImages(stage);
  const cli = (await imageHash(join(stage, 'openchamber-native'))).toString('hex');
  images.push(`${cli}  bin/openchamber-native`, `${cli}  bin/openchamber`);
  for (const name of ['npm-owner', 'oc-session-cli']) {
    images.push(`${(await imageHash(join(stage, name))).toString('hex')}  libexec/${name}`);
  }
  if (mode === 'account') {
    const pin = readFileSync(join(stage, 'include/owner_image.h'), 'utf8');
    for (const name of ['managed', 'owner-bun', 'core.node']) {
      const path = join(stage, name);
      const digest = (await imageHash(path, name !== 'core.node')).toString('hex');
      if (name === 'managed') {
        assert.ok(pin.includes(`#define OC_OWNER_SHA256 "${digest}"\n`), 'Supervisor does not match server pin');
      } else if (name === 'core.node') {
        const symbols = execFileSync('nm', ['-D', '--defined-only', path], { encoding: 'utf8' });
        assert.match(symbols, / T napi_register_module_v1$/m, 'Missing native Core entry point');
      }
      images.push(`${digest}  packages/server-blood/${name}`);
    }
    images.push(`${(await imageHash(process.execPath)).toString('hex')}  libexec/owner-bun`);
  }
  writeFileSync(join(stage, 'native-inputs.sha256'), `${images.join('\n')}\n`, { flag: 'wx' });
  process.exit(0);
}
const { buildBuiltInExtensions } = await import(pathToFileURL(resolve('../../scripts/build-builtin-extensions.mjs')).href);
const lib = join(root, 'lib');
const server = join(root, 'libexec/server');
for (const dir of ['bin', 'lib', 'libexec']) mkdirSync(join(root, dir), { recursive: true });
copyFileSync(binary, server);
cpSync(ui, join(root, 'dist'), {
  recursive: true,
  filter(path) {
    const stat = lstatSync(path);
    assert.ok(stat.isFile() || stat.isDirectory(), `Unexpected UI entry: ${path}`);
    return true;
  },
});
await buildBuiltInExtensions({ outDir: join(root, 'server/built-in-extensions') });

const glibc = /^(?:libc\.so\.6|libm\.so\.6|libpthread\.so\.0|libdl\.so\.2|librt\.so\.1|libresolv\.so\.2)$/;
const storePath = /^\/nix\/store\/[a-z0-9]{32}-[^/:]+(?:\/[^/:]+)*$/;
const [loader = hostLoader, nativeLib, shell = '/bin/sh'] = process.argv.slice(8);
const nix = process.argv.length > 8;
if (nix) {
  for (const tool of [loader, nativeLib, shell]) {
    assert.ok(storePath.test(tool) && /^[a-zA-Z0-9_+./-]+$/.test(tool) && resolve(tool) === tool, tool);
  }
}
function dependencies(search = lib) {
  const listing = execFileSync(loader, ['--library-path', search, '--list', server], { encoding: 'utf8' });
  const result = new Map();
  for (const line of listing.trim().split('\n')) {
    if (line.trim().startsWith('linux-vdso.so.1 (') || line.trim().startsWith(`${loader} (`)) continue;
    const match = line.trim().match(/^([a-zA-Z0-9._+-]+) => (\/.*) \(0x[\da-f]+\)$/);
    assert.ok(match, line);
    const [, name, path] = match;
    if (nix) assert.ok(storePath.test(resolve(path)) || [lib, voiceLib].includes(dirname(resolve(path))), path);
    if (!glibc.test(name)) result.set(name, resolve(path));
  }
  assert.ok(result.size, 'Expected a dynamically linked release');
  return result;
}
const voiceLib = process.argv[6];
const search = process.argv[5] ? `${process.argv[5]}/lib/${multiarch}` : nativeLib || process.env.OC_NATIVE_LIB || lib;
const libraries = dependencies(voiceLib ? `${voiceLib}:${search}` : search);
for (const [name, path] of libraries) {
  const copy = join(lib, name);
  copyFileSync(path, copy);
  if (nix && storePath.test(path) && /\((?:RPATH|RUNPATH)\).*\[\]$/m.test(execFileSync('readelf', ['-d', copy], { encoding: 'utf8' }))) {
    chmodSync(copy, 0o644);
    execFileSync('patchelf', ['--remove-rpath', copy]);
  }
}
const installed = dependencies();
for (const [name, path] of libraries) {
  const resolved = installed.get(name);
  if (nix && storePath.test(path) && resolved === path) continue;
  assert.equal(resolved, join(lib, name));
}
assert.equal(installed.size, libraries.size);
for (const file of [server, ...[...libraries.keys()].map(name => join(lib, name))]) {
  const dynamic = execFileSync('readelf', ['-d', file], { encoding: 'utf8' });
  for (const tag of dynamic.split('\n').filter(line => /\((?:RPATH|RUNPATH)\)/.test(line))) {
    assert.ok(voiceLib);
    if (nix) {
      const entries = tag.match(/\[([^\]]+)\]$/)?.[1].split(':');
      assert.ok(entries?.every(entry => (storePath.test(entry) && resolve(entry) === entry) ||
        entry === (file === server ? '$ORIGIN/../lib' : '$ORIGIN')), tag);
      continue;
    }
    if (file === server) assert.match(tag, /\[\$ORIGIN\/\.\.\/lib\]$/);
    else assert.match(file, /\/lib(?:oc_kokoro|oc_piper|onnxruntime|sherpa-onnx-c-api)\.so$/);
    assert.match(tag, /\[\$ORIGIN(?:\/\.\.\/lib)?\]$/);
  }
  assert.doesNotMatch(dynamic, /\/tmp\/opencode\//);
}
const transcription = ['liboc_asr.so', 'libtranscribe.so', 'glibc-hwcaps/x86-64-v3/libtranscribe.so'];
if (voiceLib && transcription.some(name => existsSync(join(voiceLib, name)))) {
  for (const name of transcription) {
    const source = join(voiceLib, name);
    mkdirSync(dirname(join(lib, name)), { recursive: true });
    copyFileSync(source, join(lib, name));
    libraries.set(name, source);
  }
}
const files = ['libexec/server', ...[...libraries.keys()].sort().map(name => `lib/${name}`)];
const tools = profile === undefined ? [] : [...workflows, 'bun', 'guest-packages', 'built-in-extensions'];
for (const name of tools) {
  const source = join(stage, name);
  if (profile !== undefined && workflows.includes(name)) {
    const stat = lstatSync(source);
    assert.ok(stat.isFile() && (stat.mode & 0o100), `Expected executable ${name}`);
  } else if (!existsSync(source)) continue;
  const target = join(root, 'libexec', name);
  cpSync(source, target, { recursive: true, filter(path) {
    const stat = lstatSync(path);
    assert.ok(stat.isFile() || stat.isDirectory());
    return true;
  } });
  if (!lstatSync(target).isDirectory()) files.push(`libexec/${name}`);
  else for (const path of readdirSync(target, { recursive: true }).sort()) {
    if (lstatSync(join(target, path)).isFile()) files.push(`libexec/${name}/${path}`);
  }
}
if (profile !== undefined) await workflowImages(join(root, 'libexec'));
assert.ok(libraries.has('libcrypto.so.3'));
if (profile !== undefined) {
  for (const file of ['libexec/npm-owner', 'bin/openchamber-native', 'libexec/oc-session-cli']) {
    copyFileSync(join(stage, basename(file)), join(root, file));
    files.push(file);
  }
  copyFileSync(join(stage, 'openchamber-native'), join(root, 'bin/openchamber'));
  files.push('bin/openchamber');
}
writeFileSync(join(root, 'SHA256SUMS'), execFileSync('sha256sum', files, { cwd: root }));
const { version } = await Bun.file('../../package.json').json();
assert.equal(typeof version, 'string');
assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/);
writeFileSync(join(root, 'bin/openchamber-server'), `#!${shell}
set -eu
export OPENCHAMBER_VERSION="\${OPENCHAMBER_VERSION:-${version}}"
case "$0" in */*) bindir=\${0%/*} ;; *) bindir=. ;; esac
base=$(CDPATH= cd -P -- "$bindir/.." && pwd -P)
case "$base" in *:*|*\\;*|*\\$*) echo 'Unsupported loader path' >&2; exit 1 ;; esac
if [ -z "\${OPENCHAMBER_UPDATE_OWNER:-}" ] && [ -z "\${OPENCHAMBER_HANDOFF:-}" ]; then
  # The server needs its own libraries. Programs of the person get theirs back.
  # An owner starts this script again with the libraries of a release, so the first answer stays.
  export OPENCHAMBER_LOCAL_LIBRARY_PATH="\${OPENCHAMBER_LOCAL_LIBRARY_PATH-\${LD_LIBRARY_PATH:-}}"
  case "$base" in
    */lib/node_modules/@openchamber/web/node_modules/@openchamber/web-linux-*)
      if [ "\${OPENCHAMBER_GLOBAL_NPM:-}" = 1 ]; then
        unset OPENCHAMBER_GLOBAL_NPM
        LD_LIBRARY_PATH="$base/lib" exec "$base/libexec/npm-owner" "$base" "$@"
      fi
      ;;
    */release-*/lib/node_modules/@openchamber/native)
      if [ -f "$base/../../../../../owner.json" ]; then
        LD_LIBRARY_PATH="$base/lib" exec "$base/libexec/npm-owner" "$base" "$@"
      fi
      ;;
  esac
fi
machine_policy=/etc/openchamber/policy.json
${readFileSync('integration/startup-discovery/discover.sh', 'utf8')}
# The server resolves its pinned VM and guest catalog beside /proc/self/exe.
LD_LIBRARY_PATH="$base/lib" exec "$base/libexec/server" "$@"
`, { mode: 0o755 });
console.log(`Linux ${process.arch}: ${libraries.size} bundled libraries`);
