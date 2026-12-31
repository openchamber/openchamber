// layout.mjs WORK NAME TESTS PACKAGE: puts the test files of WORK/TESTS beside a built server in WORK/run/NAME.
// PACKAGE is a packages/web directory with build/server, either a reference or an installed package.
import fs from 'node:fs';
import path from 'node:path';

const [workArg, name, tests, pkgArg] = process.argv.slice(2);
const work = path.resolve(workArg), pkg = path.resolve(pkgArg), source = path.join(work, tests);
const root = path.join(work, 'run', name), web = path.join(root, 'packages/web'), build = path.join(web, 'build');
const installed = fs.existsSync(path.join(pkg, 'select.mjs'));
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });

fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(build, { recursive: true });
fs.symlinkSync(path.join(source, 'node_modules'), path.join(root, 'node_modules'));
for (const p of ['account-core', 'sdk', 'ui']) copy(path.join(source, 'packages', p), path.join(root, 'packages', p));
for (const p of ['test', 'bin', 'src', 'scripts', 'node_modules']) copy(path.join(source, 'packages/web', p), path.join(web, p));
// Tests reach these by paths relative to server/, which sits one level deeper in a build.
for (const link of ['test', 'bin', 'src', 'scripts']) fs.symlinkSync(`../${link}`, path.join(build, link));
fs.symlinkSync(path.join(source, 'scripts'), path.join(root, 'packages/scripts'));
for (const p of ['account-core', 'sdk', 'ui']) fs.symlinkSync(`../${p}`, path.join(web, p));
copy(path.join(pkg, 'build/server'), path.join(build, 'server'));
copy(path.join(pkg, 'package.json'), path.join(web, 'package.json'));

if (installed) {
  copy(path.join(pkg, 'select.mjs'), path.join(web, 'select.mjs'));
  for (const file of ['select.mjs', 'inline-widget.d.ts', 'node_modules']) {
    if (fs.existsSync(path.join(pkg, 'build', file))) copy(path.join(pkg, 'build', file), path.join(build, file));
  }
  const component = path.join(web, 'node_modules/@openchamber/web-linux-x64');
  fs.rmSync(component, { recursive: true, force: true });
  copy(path.join(pkg, '../web-linux-x64'), component);
  // The package ships some dependencies as types only. They would hide the real ones from the tests.
  const modules = path.join(build, 'node_modules');
  const names = fs.readdirSync(modules).flatMap(n => n.startsWith('@') ? fs.readdirSync(path.join(modules, n)).map(m => `${n}/${m}`) : [n]);
  for (const n of names) {
    const dir = path.join(modules, n), real = path.join(web, 'node_modules', n);
    if (n.startsWith('@types/') || fs.readdirSync(dir, { recursive: true }).some(f => /\.([cm]?js|node)$/.test(f))) continue;
    fs.rmSync(dir, { recursive: true });
    if (fs.existsSync(real)) fs.symlinkSync(fs.realpathSync(real), dir);
  }
}

// Test files, and helpers that no build contains.
const server = path.join(source, 'packages/web/server');
let files = 0;
for (const file of fs.readdirSync(server, { recursive: true })) {
  const from = path.join(server, file), to = path.join(build, 'server', file);
  if (!fs.statSync(from).isFile()) continue;
  const test = /\.test\./.test(file);
  if (!test && (file.endsWith('.d.ts') || fs.existsSync(to) || fs.existsSync(to.replace(/\.([cm]?)ts$/, '.$1js')))) continue;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  copy(from, to);
  files += test;
}

const alias = [['bun:test', 'test/bun-test-shim.ts'], ['@openchamber/account-core', '../account-core/src/index.ts'],
  ['@openchamber/sdk/schemas', '../sdk/src/schemas.ts'], ['@openchamber/sdk/ui', '../sdk/src/ui/index.ts'],
  ['@openchamber/sdk', '../sdk/src/index.ts'], ['@openchamber/ui', '../ui/src'], ['@web', 'src'], ['@', '../ui/src']]
  .map(([find, to]) => ({ find, replacement: path.join(web, to) }));
const config = {
  root: build, resolve: { alias },
  test: {
    include: ['server/**/*.test.{js,ts,mjs}'], exclude: ['**/node_modules/**'], maxWorkers: 4, testTimeout: 30000, hookTimeout: 30000,
    globalSetup: [path.join(web, 'test/temporary-directory.ts')],
    setupFiles: ['test/isolated-data-dir.ts', 'test/isolated-git-config.ts'].map(f => path.join(web, f)),
    env: { OPENCHAMBER_ACCOUNT_API_URL: 'http://127.0.0.1:9', OPENCHAMBER_ENTERPRISE_MODE: '', DO_NOT_TRACK: '',
      OPENCHAMBER_RELAY_URL: '', OPENCHAMBER_AGENT_TOOL_URL: '', OPENCHAMBER_AGENT_TOOL_TOKEN: '' },
  },
};
fs.writeFileSync(path.join(build, 'vitest.config.mjs'), `export default ${JSON.stringify(config, null, 2)};\n`);
console.log(`${name}: ${files} test files`);
