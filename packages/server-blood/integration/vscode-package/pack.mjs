import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';

const stage = process.argv[2];
const cwd = resolve('../vscode');
assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
assert.ok(!existsSync('../web'));
const env = { ...process.env, PATH: `${stage}/tools`, TZ: 'UTC', SOURCE_DATE_EPOCH: '1767225600',
  npm_config_offline: 'true', NODE_OPTIONS: '--max-old-space-size=6144' };
const rows = readFileSync('integration/vscode-package/host-modules.tsv', 'utf8').trim().split('\n').slice(1)
  .map(line => line.split('\t'));
const sameModules = (actual, listed, where) => assert.deepEqual({
  missingFromTable: actual.filter(name => !listed.includes(name)),
  staleInTable: listed.filter(name => !actual.includes(name)),
}, { missingFromTable: [], staleInTable: [] }, `host-modules.tsv does not match ${where}`);
const hostRoot = `${resolve('../host-shared')}/`;
const typed = execFileSync('node_modules/.bin/tsc', ['-p', 'tsconfig.json', '--listFilesOnly'], { cwd, env, encoding: 'utf8', maxBuffer: 8 << 20 })
  .split('\n').filter(name => name.startsWith(`${hostRoot}lib/`)).map(name => name.slice(hostRoot.length));
sameModules(typed, rows.filter(([, , included]) => included === '1').map(([name]) => name), 'the VS Code tsconfig');
const vsix = `${stage}/openchamber.vsix`;
execFileSync('node_modules/.bin/vsce', ['package', '--no-dependencies', '--out', vsix], { cwd, env, stdio: 'inherit' });
execFileSync('node_modules/.bin/esbuild', ['src/extension.ts',
   '--bundle', '--inject:src/promiseResolvers.ts',
   '--external:vscode', '--format=cjs', '--platform=node', '--minify', '--main-fields=module,main',
  `--metafile=${stage}/after.json`, `--outfile=${stage}/after.js`], { cwd, env });
const graph = JSON.parse(readFileSync(`${stage}/after.json`));
const output = Object.values(graph.outputs)[0];
assert.ok(output.imports.every(({path}) => path === 'vscode' || isBuiltin(path)));
const files = Object.keys(graph.inputs);
assert.ok(!files.some(name => name.startsWith('../web/') || name.includes('/express/')));
const bundled = files.filter(name => name.startsWith('../host-shared/')).map(name => name.slice('../host-shared/'.length));
sameModules(bundled, rows.filter(([, bytes]) => bytes !== '-').map(([name]) => name), 'the extension bundle');
const unzip = name => execFileSync('/usr/bin/unzip', ['-p', vsix, `extension/${name}`], { maxBuffer: 8 << 20 });
assert.deepEqual(unzip('dist/extension.js'), readFileSync(`${stage}/after.js`));
assert.deepEqual(JSON.parse(unzip('package.json')), JSON.parse(readFileSync(`${cwd}/package.json`)));
assert.ok(unzip('dist/webview/index.html').length);
const css = execFileSync('/usr/bin/unzip', ['-p', vsix, 'extension/dist/webview/assets/*.css'], { encoding: 'utf8', maxBuffer: 32 << 20 });
const unprocessed = css.match(/@(?:source|theme|apply|utility|custom-variant|tailwind)\b/g) ?? [];
const missing = ['.flex{', '.flex-col{', '.items-center{', '.min-w-0{', '.truncate{', 'var(--oc-text-backdrop'].filter(rule => !css.includes(rule));
assert.deepEqual({ unprocessed: [...new Set(unprocessed)], missing }, { unprocessed: [], missing: [] },
  'The webview CSS was not compiled by Tailwind. Check that postcss.config.js reaches the build');
console.log('Verified source manifest, extension bytes, external imports, host library inventory and webview styles');
