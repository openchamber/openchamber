import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertServerProgramBoundary } from './server-program-boundary.mjs';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const compiler = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');

const isTestFile = (name) => /\.(?:test|spec|test-support|fixture)\./.test(name);
const assetExtensions = new Set(['.json', '.txt', '.cjs']);

export async function buildServer(outputDirectory = path.join(webRoot, 'build')) {
  assertServerProgramBoundary();
  await fs.rm(outputDirectory, { recursive: true, force: true });
  const result = spawnSync(process.execPath, [
    compiler, '--project', path.join(webRoot, 'tsconfig.server.json'), '--outDir', outputDirectory,
  ], { cwd: webRoot, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Server compilation failed with exit code ${result.status}`);

  const copyAssets = async (relative, source = webRoot, destination = outputDirectory) => {
    for (const entry of await fs.readdir(path.join(source, relative), { withFileTypes: true })) {
      if (isTestFile(entry.name) || entry.name === 'test-support') continue;
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        if (child === path.join('server', 'built-in-extensions')) {
          await fs.cp(path.join(webRoot, child), path.join(outputDirectory, child), { recursive: true });
        } else {
          await copyAssets(child, source, destination);
        }
      } else {
        const declarationOnly = entry.name.endsWith('.d.ts') && await fs.stat(
          path.join(source, relative, entry.name.replace(/\.d\.ts$/, '.js')),
        ).then(() => false, (error) => {
          if (error.code === 'ENOENT') return true;
          throw error;
        });
        if (!declarationOnly && !assetExtensions.has(path.extname(entry.name))) continue;
        await fs.mkdir(path.dirname(path.join(destination, child)), { recursive: true });
        await fs.copyFile(path.join(source, child), path.join(destination, child));
      }
    }
  };
  await copyAssets('server');
  // Electron hashes and ships build/server on its own. Emit the shared
  // implementations over the source re-exports, with maps at their final paths.
  const shared = path.join(webRoot, '..', 'host-shared');
  const server = path.join(outputDirectory, 'server');
  const host = spawnSync(process.execPath, [
    compiler, '--project', path.join(shared, 'tsconfig.build.json'),
    '--outDir', server, '--composite', 'false',
  ], { cwd: shared, stdio: 'inherit' });
  if (host.error) throw host.error;
  if (host.status !== 0) throw new Error(`Host compilation failed with exit code ${host.status}`);
  await copyAssets('lib', shared, server);
  const conpty = 'server/lib/terminal/conpty';
  const { verifyBinding } = require(path.join(shared, 'lib/terminal/conpty/loader.cjs'));
  for (const arch of ['x64', 'arm64']) {
    const relative = path.join(conpty, `win32-${arch}`, 'conpty.node');
    const source = path.join(shared, 'lib/terminal/conpty', `win32-${arch}`, 'conpty.node');
    verifyBinding(source, arch, require('node-pty/package.json').version);
    await fs.mkdir(path.dirname(path.join(outputDirectory, relative)), { recursive: true });
    await fs.copyFile(source, path.join(outputDirectory, relative));
  }
  await copyAssets('bin');
  await vendorAccountCore(outputDirectory);
  await fs.chmod(path.join(outputDirectory, 'bin', 'cli.js'), 0o755);
  console.log(`Server build ready: ${outputDirectory}`);
}

export const ACCOUNT_CORE = '@openchamber/account-core';
const ACCOUNT_CORE_VENDOR = path.join('server', 'vendor', 'account-core');

async function vendorAccountCore(outputDirectory) {
  const coreRoot = path.join(webRoot, '..', 'account-core');
  const built = spawnSync(process.execPath, [compiler, '--project', path.join(coreRoot, 'tsconfig.build.json')], { cwd: coreRoot, stdio: 'inherit' });
  if (built.error) throw built.error;
  if (built.status !== 0) throw new Error(`account-core compilation failed with exit code ${built.status}`);
  const vendorDir = path.join(outputDirectory, ACCOUNT_CORE_VENDOR);
  await fs.rm(vendorDir, { recursive: true, force: true });
  await fs.cp(path.join(coreRoot, 'dist'), vendorDir, { recursive: true });
  const specifier = new RegExp(`(['"])${ACCOUNT_CORE.replace('/', '\\/')}\\1`, 'g');
  for (const relative of await fs.readdir(outputDirectory, { recursive: true })) {
    if (!/\.(?:js|d\.ts)$/.test(relative) || relative.startsWith(ACCOUNT_CORE_VENDOR)) continue;
    const file = path.join(outputDirectory, relative);
    const source = await fs.readFile(file, 'utf8');
    if (!source.includes(ACCOUNT_CORE)) continue;
    let target = path.relative(path.dirname(file), path.join(vendorDir, 'index.js')).split(path.sep).join('/');
    if (!target.startsWith('.')) target = `./${target}`;
    await fs.writeFile(file, source.replace(specifier, (_match, quote) => `${quote}${target}${quote}`));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildServer();
}
