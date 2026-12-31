import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const output = resolve(process.argv[2]);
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
  writeFileSync(join(workspace, 'workspace.blood'), 'Workspace { members: ["core", "ocquota"] }\n');
  cpSync(resolve(import.meta.dirname, '../../domains/ocquota'), join(workspace, 'ocquota'), {
    recursive: true,
    filter: path => !path.endsWith('_tests.blood') && basename(path) !== '.blood',
  });
  cpSync(resolve(import.meta.dirname, '../../integration/core-native/native/napi'), join(cwd, 'napi'), { recursive: true });
  register(source);
  if (process.argv[3] === '--test') register(join(import.meta.dirname, 'native-test'));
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
  const cc = join(work, 'cc');
  writeFileSync(cc, `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = -shared ]; then exec clang "$@" -Wl,-z,undefs; fi
done
exec clang "$@"
`, { mode: 0o700 });
  const env = { ...process.env, BLOOD_CC: cc, BLOOD_DB: join(work, 'store'), BLOOD_THREADS: '1', BLOOD_JOBS: '1' };
  const run = (...args) => execFileSync(process.env.BLOOD || 'blood', args, { env, cwd, stdio: 'inherit' });
  run('check');
  run('lint');
  if (process.platform === 'darwin') env.CCC_OVERRIDE_OPTIONS = '#^-Wl,-undefined,dynamic_lookup';
  run('build', 'core', '--release', '--emit', 'cdylib', '-o', output);
  console.log(`Built ${registry.size} native bindings: ${output}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
