import { spawnSync, type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from 'node:child_process';
import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { SHARE_ENV, Worker } from 'node:worker_threads';
import { compareVersions } from './version-order.js';
import type { PackageManagerDetection } from '../../contracts/lib/package-manager.js';

type Env = Record<string, string | undefined>;
const absolute = /^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i;
const envValue = (env: Env, key: string) => env[Object.keys(env).find(name => name.toUpperCase() === key) ?? key];

export function getSpawnSyncBaseOptions() {
  return process.platform === 'win32' ? { windowsHide: true } : {};
}

function isFile(file: string) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function findWindowsPackageManagerShim(command: string, env: Env = process.env, exists = isFile) {
  const suffixes = (envValue(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').map(s => s.trim()).filter(Boolean);
  for (const item of (envValue(env, 'PATH') ?? '').split(';')) {
    const dir = item.trim().replace(/^"(.*)"$/, '$1');
    if (!absolute.test(dir)) continue;
    for (const suffix of suffixes) {
      const file = win32.join(dir, command + suffix);
      if (exists(file)) return file;
    }
  }
  return null;
}

export function findWindowsCommandInterpreter(env: Env = process.env) {
  const shell = envValue(env, 'COMSPEC')?.trim() ?? '';
  if (absolute.test(shell)) return shell;
  const root = envValue(env, 'SYSTEMROOT')?.trim() ?? '';
  return absolute.test(root) ? win32.join(root, 'System32', 'cmd.exe') : null;
}

function failure(message: string): SpawnSyncReturns<string> {
  return { error: new Error(message), pid: 0, output: [], stdout: '', stderr: '', signal: null, status: null };
}

export function spawnPackageManagerProbe(command: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) {
  if (process.platform !== 'win32' || !['npm', 'pnpm', 'yarn'].includes(command)) return spawnSync(command, args, options);
  const file = findWindowsPackageManagerShim(command);
  if (!file) return failure(`${command} was not found on PATH`);
  const shell = findWindowsCommandInterpreter();
  if (!shell) return failure('No absolute path to cmd.exe in ComSpec or SystemRoot');
  return spawnSync([`"${file}"`, ...args].join(' '), { ...options, shell });
}

export function getCommandOutput(command: string, args: string[]) {
  try {
    const { status, stdout } = spawnPackageManagerProbe(command, args, {
      ...getSpawnSyncBaseOptions(), stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000, encoding: 'utf8',
    });
    return status === 0 ? stdout.trim() || null : null;
  } catch {
    return null;
  }
}

let pending: Promise<PackageManagerDetection> | undefined;

export function detectPackageManagerInWorker(detect: (result?: PackageManagerDetection) => PackageManagerDetection) {
  const bun = process.versions.bun;
  if (process.env.OPENCHAMBER_RUNTIME === 'desktop' || (bun && compareVersions(bun, '1.4.0') < 0)) {
    return Promise.resolve(detect());
  }
  if (pending) return pending;
  const result = new Promise<PackageManagerDetection>((resolve, reject) => {
    const child = new Worker(new URL('./package-manager-worker.js', import.meta.url), {
      env: SHARE_ENV, workerData: process.argv[1] ?? null,
    });
    const deadline = setTimeout(() => {
      reject(new Error('no answer within 120 s'));
      void child.terminate();
    }, 120_000).unref();
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', code => {
      clearTimeout(deadline);
      reject(new Error(`exited with code ${code}`));
    });
  });
  pending = result.then(detect, error => {
    console.warn('[package-manager] Detection worker failed, detecting on the main thread:', error);
    return detect();
  }).finally(() => { pending = undefined; });
  return pending;
}
