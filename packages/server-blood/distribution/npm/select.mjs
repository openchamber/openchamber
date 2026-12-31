import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

export const targets = ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64', 'win32-arm64'];
const windows = process.platform === 'win32';

export function component(os, cpu, glibc) {
  const key = `${os}-${cpu}`;
  assert(targets.includes(key) && (os !== 'linux' || glibc), `Unsupported OpenChamber platform: ${key}`);
  return `@openchamber/web-${key}`;
}

const quote = path => windows ? `"${path}"` : /^[\w./:@-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;

function repair(root, version) {
  const spec = `@openchamber/web@${version}`;
  const modules = dirname(dirname(root));
  const base = dirname(modules);
  if (basename(modules) !== 'node_modules' || root.includes('.pnpm') ||
      ['bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml'].some(file => existsSync(join(base, file)))) {
    return `Install ${spec} again with optional dependencies enabled.`;
  }
  const local = existsSync(join(base, 'package.json'));
  const prefix = quote(local || windows ? base : dirname(base));
  return `Install it again:\n  npm install ${local ? '' : '-g --allow-scripts=@openchamber/web '}--include=optional --prefix ${prefix} ${spec}`;
}

// npm reports success after dropping a damaged optional dependency. Every entry point asks here first.
export function platformComponent() {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('@openchamber/web/package.json');
  const pkg = require(manifest);
  const name = `@openchamber/web-${process.platform}-${process.arch}`;
  let native;
  try {
    const path = require.resolve(`${name}/package.json`);
    native = { root: dirname(path), ...require(path) };
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    component(process.platform, process.arch, process.platform === 'linux' && process.report.getReport().header.glibcVersionRuntime);
  }
  if (native?.name === name && native.version === pkg.version && pkg.optionalDependencies[name] === pkg.version) {
    return { name, root: native.root, pkg };
  }
  const reason = `OpenChamber needs ${name}@${pkg.version}, but ${native ? `found ${native.version}` : 'it is missing'}.`;
  throw Object.assign(new Error(`${reason}\n${repair(dirname(manifest), pkg.version)}`), { code: 'MODULE_NOT_FOUND', reason });
}

function link(root, { name, root: native, pkg }) {
  const bin = join(native, 'bin');
  const exe = join(bin, windows ? 'openchamber.exe' : 'openchamber');
  assert.equal(createHash('sha256').update(readFileSync(exe)).digest('hex'), pkg.cliHashes[name], `Damaged ${name}`);
  const path = join(root, windows ? 'bin' : 'bin/openchamber.exe');
  const target = windows ? bin : exe;
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() && existsSync(path) && realpathSync(path) === realpathSync(target)) return;
  rmSync(path, { recursive: true, force: true });
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(windows ? target : relative(dirname(path), target), path, windows ? 'junction' : undefined);
}

// npm deletes a rejected component only after every script has run, so its files can still look
// complete here. It never links the command of such a component, and that is the only visible sign.
function assertAccepted({ name, root, pkg }) {
  const { npm_config_user_agent: agent, npm_config_bin_links: links = 'true', npm_config_global: global } = process.env;
  const modules = dirname(dirname(root));
  if (!agent?.startsWith('npm/') || links !== 'true' || pkg.bundledDependencies?.includes(name) ||
      (global === 'true' && modules === dirname(dirname(import.meta.dirname)))) return;
  const command = join(modules, '.bin', name.replace('@openchamber/web', 'openchamber'));
  if (existsSync(windows ? `${command}.cmd` : command)) return;
  throw new Error(`npm rejected the archive of ${name}@${pkg.version}. It is damaged or incomplete.`);
}

if (import.meta.main) {
  try {
    component(process.platform, process.arch, process.platform === 'linux' && process.report.getReport().header.glibcVersionRuntime);
    const native = platformComponent();
    if (process.argv[2] === '--installed') assertAccepted(native);
    else link(import.meta.dirname, native);
  } catch (error) {
    console.error(`${error.reason ?? error.message}\nOpenChamber was not installed. Install it again with optional dependencies enabled.`);
    process.exitCode = 1;
  }
}
