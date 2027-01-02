import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { positionals: [file], values: { test, std, target = `${process.platform}-${process.arch}` } } = parseArgs({
  allowPositionals: true, options: { test: { type: 'boolean' }, target: { type: 'string' }, std: { type: 'string' } },
});
const triple = {
  'linux-x64': 'linux-x64', 'linux-arm64': 'linux-arm64',
  'darwin-x64': 'x86_64-apple-darwin', 'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc', 'win32-arm64': 'aarch64-pc-windows-msvc',
}[target];
if (!triple) throw new Error(`Unknown target ${target}`);
const output = resolve(file);
const source = join(import.meta.dirname, 'native');
const work = mkdtempSync(join(tmpdir(), 'openchamber-native-'));
const workspace = join(work, 'workspace');
const cwd = join(workspace, 'core');
const registry = new Map();
function register(root) {
  for (const file of readdirSync(root).sort()) {
    if (file.endsWith('.blood')) cpSync(join(root, file), join(cwd, file), { force: false, errorOnExist: true });
    if (!file.endsWith('.txt')) continue;
    for (const line of readFileSync(join(root, file), 'utf8').split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const match = /^([\w.-]+)\s+([a-zA-Z_]\w*)\s+(text|call|async)(?:\s+(\d+))?$/.exec(line.trim());
      if (!match || registry.has(match[1])) throw new Error(`Invalid or duplicate binding in ${file}: ${line}`);
      const [, name, fn, mode, length = '0'] = match;
      registry.set(name, { name, fn, mode, length, id: registry.size + 1 });
    }
  }
}

try {
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(workspace, 'workspace.blood'), `Workspace { members: [${std ? '"std", ' : ''}"core", "ocquota"] }\n`);
  // A kit compiler has no standard library of its own.
  if (std) cpSync(std, join(workspace, 'std'), { recursive: true });
  cpSync(resolve(import.meta.dirname, '../../domains/ocquota'), join(workspace, 'ocquota'), {
    recursive: true,
    filter: path => !path.endsWith('_tests.blood') && basename(path) !== '.blood',
  });
  cpSync(resolve(import.meta.dirname, '../../integration/core-native/native/napi'), join(cwd, 'napi'), { recursive: true });
  register(source);
  if (test) register(join(import.meta.dirname, 'native-test'));
  const methods = Array.from(registry.values());
  if (!methods.length) throw new Error('Empty native binding registry');
  writeFileSync(join(cwd, 'registry.blood'), `namespace core

priv fn binding_names() -> Vec<str> { ${JSON.stringify([...registry.keys()])} }

priv fn binding_id(name: str) -> u64 {
${methods.map(({ name, id }) => `    if name == "${name}" { return ${id} }`).join('\n')}
    0
}

priv fn binding_async(id: u64) -> bool {
    ${methods.filter(m => m.mode === 'async').map(m => `id == ${m.id}`).join(' || ') || 'false'}
}

priv fn binding_length(id: u64) -> f64 {
${methods.filter(m => m.length !== '0').map(m => `    if id == ${m.id} { return ${m.length}.0 }`).join('\n')}
    0.0
}

priv fn dispatch(c: Call, id: u64) -> u64 needs { core.napi.Napi } fails { core.napi.Thrown } {
    match id {
${methods.map(({ id, fn, mode }) => `        ${id} => ${mode === 'text' ? `c.string(${fn}(c.text(c.arg(0))?))?` : `${fn}(c)?`},`).join('\n')}
        _ => {
            core.napi.js_raise(c.env, "ReferenceError", "Invalid binding")?
            c.undefined()
        }
    }
}
`);
  // The caller's compiler brings the headers, libraries and system floor of the package.
  const compiler = process.env.BLOOD_CC || 'clang';
  // The program that loads the addon defines the functions of Node-API.
  let link = ['-Wl,-z,undefs'];
  if (target.startsWith('darwin')) link = ['-Wl,-undefined,dynamic_lookup'];
  if (target.startsWith('win32')) {
    const names = readFileSync(join(cwd, 'napi/napi.blood'), 'utf8').match(/"(?:napi|node_api)_\w+"/g);
    writeFileSync(join(work, 'node.def'), `LIBRARY node.exe\nEXPORTS\n${[...new Set(names)].map(name => JSON.parse(name)).join('\n')}\n`);
    const lib = join(work, 'node.lib');
    execFileSync('rust-lld', ['-flavor', 'link', '/lib', `/machine:${target.slice(6)}`, `/def:${join(work, 'node.def')}`, `/out:${lib}`]);
    // An import names a file, but that program may be bun.exe or an Electron app.
    writeFileSync(join(work, 'host.c'), `struct info { unsigned size; const void *descriptor; void **entry; const char *dll; };
typedef void *(*hook)(unsigned, struct info *);
__declspec(dllimport) void *GetModuleHandleW(const void *);
static void *host(unsigned event, struct info *info) {
  const char *name = "node.exe", *dll = info->dll;
  if (event != 1) return 0; /* dliNotePreLoadLibrary */
  while (*name && *name == *dll) name++, dll++;
  return *name == *dll ? GetModuleHandleW(0) : 0;
}
const hook __pfnDliNotifyHook2 = host;
`);
    const object = join(work, 'host.o');
    execFileSync(compiler, [`--target=${triple}`, '-O1', '-c', '-o', object, join(work, 'host.c')], { stdio: 'inherit' });
    link = [object, lib, '-ldelayimp', '-Wl,-delayload:node.exe'];
  }
  const cc = join(work, 'cc');
  writeFileSync(cc, `#!/bin/sh
for arg in "$@"; do
  case $arg in -c|-E|-S|--version) exec '${compiler}' "$@" ;; esac
done
exec '${compiler}' "$@" ${link.map(arg => `'${arg}'`).join(' ')}
`, { mode: 0o700 });
  const env = { ...process.env, BLOOD_CC: cc, BLOOD_DB: join(work, 'store'), BLOOD_THREADS: '1', BLOOD_JOBS: '1' };
  // The compiler's own choice needs AVX2, or ARMv8.2 on Linux. Every Apple silicon runs the default.
  if (target !== 'darwin-arm64') env.BLOOD_CPU = 'generic';
  const run = (...args) => execFileSync(process.env.BLOOD || 'blood', args, { env, cwd, stdio: 'inherit' });
  if (!std) {
    run('check');
    run('lint');
  }
  run('build', 'core', '--release', '--emit', 'cdylib', '--target', triple, '-o', output);
  console.log(`Built ${registry.size} native bindings: ${output}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
