import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { createRequire } from 'node:module';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { installGatekeeper } from './build-gatekeeper.mjs';
import { installWorkflow } from './build-workflow.mjs';
import { installContracts } from './build-contracts.mjs';
import { externalModules } from './runtime-dependencies.mjs';

const server = resolve(process.argv[2], 'build/server');
const core = resolve(import.meta.dirname, '../../../account-core');
const subpaths = join(import.meta.dirname, 'subpaths');
const contracts = new Set(new Bun.Glob('**/*.d.ts').scanSync({ cwd: join(import.meta.dirname, 'contracts') }));
const ui = resolve(import.meta.dirname, '../../../ui');
const uiRequire = createRequire(join(ui, 'package.json'));
const shared = createRequire(new URL('../../../host-shared/package.json', import.meta.url));
const tsc = join(dirname(shared.resolve('typescript/package.json')), 'bin/tsc');

for (const path of [
  'appearance/authoring/theme-skill.txt',
  'forgejo/fixtures/api.json',
  'gerrit/fixtures/api.json',
  'gitea/fixtures/api.json',
  'guests/authoring/skill.txt',
  'guests/ui-look-cc3aa12a9.css',
  'settings/settings-registry.json',
  'source-control/provider-publication-freeze.json',
]) {
  const destination = join(server, 'lib', path);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(subpaths, 'lib', path), destination);
}

for (const [root, outdir, flags] of [
  [join(core, 'src'), join(server, 'vendor/account-core'), ['-p', join(core, 'tsconfig.build.json')]],
  [subpaths, server, ['--ignoreConfig', '--module', 'nodenext', '--target', 'es2022', '--rootDir', subpaths]],
]) {
  const entrypoints = Array.from(new Bun.Glob('**/*.ts').scanSync({ cwd: root, absolute: true }))
    .filter(path => !path.endsWith('.test.ts') && !path.endsWith('.d.ts')).sort();
  const declarations = await mkdtemp(join(tmpdir(), 'oc-declarations-'));
  try {
    const inferred = root === subpaths ? entrypoints.filter(file =>
      !contracts.has(relative(root, file).replace(/\.ts$/, '.d.ts'))) : [];
    execFileSync('node', [tsc, ...flags, '--noCheck', '--declaration', '--emitDeclarationOnly',
      '--outDir', declarations, ...inferred], { stdio: 'inherit' });
    for (const path of new Bun.Glob('**/*.d.ts').scanSync({ cwd: declarations })) {
      if (root === subpaths && contracts.has(path)) continue;
      const destination = join(outdir, path);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(declarations, path), destination, constants.COPYFILE_EXCL);
    }
  } finally {
    await rm(declarations, { recursive: true, force: true });
  }
  const result = await Bun.build({
    root, entrypoints, outdir, target: 'node', format: 'esm', splitting: true,
    external: externalModules,
    naming: '[dir]/[name].js',
    plugins: [{
      name: 'account-core',
      setup(build) {
        if (root === subpaths) {
          build.onResolve({ filter: /^\.\.?\// }, ({ path, importer }) =>
            importer.startsWith(`${subpaths}${sep}`) ? { path, external: true } : undefined);
          build.onResolve({ filter: /^@openchamber\/ui\/(src|browser)\// }, ({ path }) => ({
            path: join(ui, path.slice('@openchamber/ui/'.length)),
          }));
          build.onResolve({ filter: /^@openchamber\/ui\/lib\// }, ({ path }) => ({
            path: uiRequire.resolve(`./src/${path.slice('@openchamber/ui/'.length)}`),
          }));
          build.onResolve({ filter: /^cron-parser$/ }, ({ path }) => ({ path: uiRequire.resolve(path) }));
        }
        build.onResolve({ filter: /^@openchamber\/account-core$/ }, () => ({
          path: '@openchamber/web/server/vendor/account-core/index.js', external: true,
        }));
      },
    }],
  });
  if (!result.success) throw new AggregateError(result.logs, 'Failed to build server subpaths');
  if (root === subpaths) {
    for (const output of result.outputs) {
      if (!output.path.endsWith('.js')) continue;
      const code = await output.text();
      const restored = code.replace(/^(import .+ from ["']\.\.?\/[^"']+\.json["']);$/gm, '$1 with { type: "json" };');
      if (restored !== code) await writeFile(output.path, restored);
    }
  }
}
for (const path of new Bun.Glob('**/*.d.ts').scanSync({ cwd: subpaths })) {
  const destination = join(server, path);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(subpaths, path), destination, constants.COPYFILE_EXCL);
}
for (const path of new Bun.Glob('**/*.d.ts').scanSync({ cwd: server })) {
  const file = join(server, path);
  const declaration = await readFile(file, 'utf8');
  const installedPath = name => {
    const target = relative(dirname(file), join(server, name)).replaceAll('\\', '/');
    return target.startsWith('.') ? target : `./${target}`;
  };
  const installed = declaration
    .replaceAll('@openchamber/account-core', () => installedPath('vendor/account-core/index.js'))
    .replace(/(['"])((?:\.\.\/)+)contracts\/([^'"]+\.js)\1/g, (match, quote, prefix, name) =>
      resolve(dirname(file), prefix) === dirname(server) && contracts.has(name.replace(/\.js$/, '.d.ts'))
        ? `${quote}${installedPath(name)}${quote}` : match);
  if (installed !== declaration) await writeFile(file, installed);
}
await installGatekeeper(server);
await installWorkflow(server);
await installContracts(server);
for (const name of ['runtime', 'bundle']) {
  for (const suffix of ['js', 'd.ts']) {
    await writeFile(join(server, `${name}.${suffix}`), "export * from './index.js';\n");
  }
}
