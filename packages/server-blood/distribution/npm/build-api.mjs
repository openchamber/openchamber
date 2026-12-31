import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { externalModules, runtimeDependencies } from './runtime-dependencies.mjs';

const outdir = resolve(process.argv[2], 'build/server');
const shared = resolve(import.meta.dirname, '../../../host-shared');
const requireShared = createRequire(join(shared, 'package.json'));
const tsc = join(dirname(requireShared.resolve('typescript/package.json')), 'bin/tsc');
const leadPolicy = 'lib/session-lead/lead-policy.ts';
const published = new Set(new Bun.Glob('lib/**/*.ts').scanSync({ cwd: join(import.meta.dirname, 'subpaths') }));
const paths = Array.from(new Bun.Glob('lib/**/*.ts').scanSync({ cwd: shared }))
  .filter(path => !/\.(test|spec|fixture)\./.test(path) && !path.includes('/test-support/') && !published.has(path)).sort();
await mkdir(outdir, { recursive: true });
const declarations = await mkdtemp(join(tmpdir(), 'oc-declarations-'));
try {
  execFileSync('node', [
    tsc, '-p', 'tsconfig.build.json',
    '--emitDeclarationOnly', '--composite', 'false', '--outDir', declarations,
  ], { cwd: shared, stdio: 'inherit' });
  for (const path of new Bun.Glob('**/*').scanSync({ cwd: declarations })) {
    if (published.has(path.replace(/\.d\.ts$/, '.ts'))) continue;
    await mkdir(dirname(join(outdir, path)), { recursive: true });
    await copyFile(join(declarations, path), join(outdir, path));
  }
} finally {
  await rm(declarations, { recursive: true, force: true });
}
for (const path of paths.filter(path => path.endsWith('.d.ts'))) {
  await copyFile(join(shared, path), join(outdir, path));
}
for (const path of new Bun.Glob('**/*.d.ts').scanSync({ cwd: outdir })) {
  if (path.startsWith('built-in-extensions/')) continue;
  const file = join(outdir, path);
  const declaration = await readFile(file, 'utf8');
  if (!declaration.startsWith('/// <reference types="node"')) {
    await writeFile(file, `/// <reference types="node" />\n${declaration}`);
  }
}

const bundled = new Map();
const modulesRoot = join(outdir, '../node_modules');
async function bundleDependency(name, parent, runtime, owner) {
  const modules = createRequire(join(parent, 'package.json')).resolve.paths(`${name}/package.json`)
    .find(dir => existsSync(join(dir, name, 'package.json')));
  if (!modules) throw new Error(`Missing dependency ${name} from ${parent}`);
  const root = realpathSync(join(modules, name));
  let target = join(modulesRoot, name);
  if (bundled.get(target) === root) return;
  if (bundled.has(target)) {
    if (!owner) throw new Error(`Conflicting dependency ${name}`);
    target = join(owner, 'node_modules', name);
  }
  bundled.set(target, root);
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const files = new Bun.Glob(runtime ? '**/*' : '**/{package.json,*.d.ts,*.d.mts,*.d.cts,LICENSE*,LICENCE*,NOTICE*}');
  for (const path of files.scanSync({ cwd: root })) {
    if (path.startsWith('node_modules/')) continue;
    const destination = join(target, path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, path), destination);
  }
  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    await bundleDependency(dependency, root, runtime, target);
  }
}
for (const name of runtimeDependencies) {
  await bundleDependency(name, shared, true);
}
for (const name of ['@types/node', '@types/express', '@opencode/client', '@simplewebauthn/server', 'jose']) {
  await bundleDependency(name, shared, false);
}
const sdk = resolve(shared, '../sdk');
await copyFile(join(import.meta.dirname, 'inline-widget.d.ts'), join(outdir, '../inline-widget.d.ts'));
const sdkModule = join(modulesRoot, '@openchamber/sdk');
await mkdir(sdkModule, { recursive: true });
await copyFile(join(sdk, 'package.json'), join(sdkModule, 'package.json'));
await copyFile(join(sdk, 'LICENSE'), join(sdkModule, 'LICENSE'));
execFileSync('node', [
  tsc, '-p', 'tsconfig.build.json',
  '--outDir', join(sdkModule, 'dist'),
], { cwd: sdk, stdio: 'inherit' });
await cp(join(shared, 'lib/terminal/conpty'), join(outdir, 'lib/terminal/conpty'), { recursive: true });
execFileSync('node', [tsc, '--ignoreConfig', '--target', 'es2022', '--module', 'nodenext',
  '--noCheck', '--rootDir', '.', '--outDir', outdir, leadPolicy], { cwd: shared, stdio: 'inherit' });
for (const [root, entrypoints, naming] of [
  [import.meta.dirname, ['api.mjs'], 'index.js'],
  [shared, paths.filter(path => !path.endsWith('.d.ts') && path !== leadPolicy), '[dir]/[name].js'],
]) {
  const result = await Bun.build({
    root, entrypoints: entrypoints.map(entry => join(root, entry)), outdir,
    target: 'node', format: 'esm', naming, splitting: root === shared,
    external: externalModules,
    plugins: [{
      name: 'host-utilities',
      setup(build) {
        build.onResolve({ filter: /^jsonc-parser$/ }, () => ({
          path: requireShared.resolve('jsonc-parser/lib/esm/main.js'),
        }));
      },
    }],
  });
  if (!result.success) throw new AggregateError(result.logs, 'Failed to build the embedded API');
}
await copyFile(join(import.meta.dirname, 'index.d.ts'), join(outdir, 'index.d.ts'));
