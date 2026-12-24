import { spawnSync } from 'node:child_process';
import type { SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SHARE_ENV, Worker } from 'node:worker_threads';
import type { PackageManagerDetection } from './package-manager.js';
import { compareVersions } from './version-order.js';

const WINDOWS_SHIM_MANAGERS = new Set(['npm', 'pnpm', 'yarn']);
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';
const DRIVE_OR_UNC_ROOTED_DIR = /^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/;
const DETECTION_WORKER_TIMEOUT_MS = 120_000;
const FIRST_BUN_WITH_SHARED_ENV = '1.4.0';

let pendingDetection: Promise<PackageManagerDetection> | null = null;

type ProbeEnv = Record<string, string | undefined>;

export function getSpawnSyncBaseOptions() {
  return process.platform === 'win32' ? { windowsHide: true } : {};
}

function readEnv(env: ProbeEnv, name: string) {
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key ? env[key] : undefined;
}

function isFile(candidate: string) {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

export function findWindowsPackageManagerShim(command: string, env: ProbeEnv = process.env, exists: (candidate: string) => boolean = isFile) {
  const extensions = (readEnv(env, 'PATHEXT') || DEFAULT_PATHEXT).split(';').map((ext) => ext.trim()).filter(Boolean);
  for (const entry of (readEnv(env, 'PATH') || '').split(';')) {
    const dir = entry.trim().replace(/^"(.*)"$/, '$1');
    if (!DRIVE_OR_UNC_ROOTED_DIR.test(dir)) continue;
    for (const ext of extensions) {
      const candidate = path.win32.join(dir, `${command}${ext}`);
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}

export function findWindowsCommandInterpreter(env: ProbeEnv = process.env) {
  const comSpec = (readEnv(env, 'COMSPEC') || '').trim();
  if (DRIVE_OR_UNC_ROOTED_DIR.test(comSpec)) return comSpec;
  const systemRoot = (readEnv(env, 'SYSTEMROOT') || '').trim();
  return DRIVE_OR_UNC_ROOTED_DIR.test(systemRoot) ? path.win32.join(systemRoot, 'System32', 'cmd.exe') : null;
}

function probeError(message: string): SpawnSyncReturns<string> {
  return { pid: 0, output: [], stdout: '', stderr: '', status: null, signal: null, error: new Error(message) };
}

export function spawnPackageManagerProbe(command: string, args: string[], options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns<string> {
  if (process.platform === 'win32' && WINDOWS_SHIM_MANAGERS.has(command)) {
    const shim = findWindowsPackageManagerShim(command);
    if (!shim) return probeError(`${command} was not found on PATH`);
    const shell = findWindowsCommandInterpreter();
    if (!shell) return probeError('No absolute path to cmd.exe in ComSpec or SystemRoot');
    return spawnSync([`"${shim}"`, ...args].join(' '), { ...options, shell });
  }
  return spawnSync(command, args, options);
}

export function getCommandOutput(command: string, args: string[]) {
  try {
    const result = spawnPackageManagerProbe(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10000,
      ...getSpawnSyncBaseOptions(),
    });

    if (result.status !== 0) {
      return null;
    }

    const stdout = result.stdout.trim();
    return stdout || null;
  } catch {
    return null;
  }
}

function runDetectionWorker() {
  return new Promise<PackageManagerDetection>((resolve, reject) => {
    const worker = new Worker(new URL('./package-manager-worker.js', import.meta.url), { workerData: process.argv[1] ?? null, env: SHARE_ENV });
    const timeout = setTimeout(() => {
      reject(new Error(`no answer within ${DETECTION_WORKER_TIMEOUT_MS / 1000} s`));
      void worker.terminate();
    }, DETECTION_WORKER_TIMEOUT_MS);
    timeout.unref();
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`exited with code ${code}`));
    });
  });
}

export function detectPackageManagerInWorker(detect: (fromWorker?: PackageManagerDetection) => PackageManagerDetection) {
  const bun = process.versions.bun;
  if (process.env.OPENCHAMBER_RUNTIME === 'desktop' || (bun && compareVersions(bun, FIRST_BUN_WITH_SHARED_ENV) < 0)) return Promise.resolve(detect());
  pendingDetection ??= runDetectionWorker().then(detect, (error) => {
    console.warn('[package-manager] Detection worker failed, detecting on the main thread:', error);
    return detect();
  }).finally(() => {
    pendingDetection = null;
  });
  return pendingDetection;
}
