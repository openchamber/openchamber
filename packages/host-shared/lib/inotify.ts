import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

export type InotifyShortage = { missing: 'instances'; limit: number | null } | { missing: 'files' };

interface NativeWatchOptions {
  backend?: string;
  ignorePaths?: string[];
  ignoreGlobs?: string[];
}
type NativeCall = (directory: string, callback: (error: Error | null) => void, options: NativeWatchOptions) => Promise<void>;
export interface NativeWatcher {
  subscribe: NativeCall;
  unsubscribe: NativeCall;
}

const INSTANCE_LIMIT_FILE = '/proc/sys/fs/inotify/max_user_instances';

const PROBE_TIMEOUT_MS = 5_000;
const NO_INSTANCES = 10;
const NO_FILES = 11;

const PROBE = `
const fs = require('node:fs');
let code = 0;
try {
  fs.watch('/', () => {}).close();
} catch (error) {
  if (error.code === 'EMFILE') code = ${NO_INSTANCES};
  if (error.code === 'ENFILE') code = ${NO_FILES};
}
if (code === ${NO_INSTANCES}) {
  try { fs.closeSync(fs.openSync('/dev/null', 'r')); } catch { code = ${NO_FILES}; }
}
process.exit(code);
`;

const readInstanceLimit = () => {
  try {
    const limit = Number.parseInt(readFileSync(INSTANCE_LIMIT_FILE, 'utf8'), 10);
    return Number.isSafeInteger(limit) ? limit : null;
  } catch {
    return null;
  }
};

const startProbe = (code: string) => {
  if (process.versions.bun) {
    const child = spawn(process.execPath, ['-e', code], { stdio: 'ignore' });
    return { probe: child, end: () => void child.kill('SIGKILL') };
  }
  const worker = new Worker(code, { eval: true, execArgv: [] });
  return { probe: worker, end: () => void worker.terminate() };
};

export const findInotifyShortage = (platform = process.platform, timeoutMs = PROBE_TIMEOUT_MS, code = PROBE): Promise<InotifyShortage | null> => {
  if (platform !== 'linux') return Promise.resolve(null);
  return new Promise<InotifyShortage | null>((resolve) => {
    const { probe, end } = startProbe(code);
    const timer = setTimeout(() => {
      resolve(null);
      end();
    }, timeoutMs);
    probe.on('error', () => {
      clearTimeout(timer);
      resolve({ missing: 'files' });
    });
    probe.on('exit', (exitCode: number | null) => {
      clearTimeout(timer);
      if (exitCode === NO_INSTANCES) resolve({ missing: 'instances', limit: readInstanceLimit() });
      else resolve(exitCode === NO_FILES ? { missing: 'files' } : null);
    });
  }).catch(() => ({ missing: 'files' }));
};

export const describeInotifyShortage = (shortage: InotifyShortage) => shortage.missing === 'files'
  ? 'no free file handle is left to watch folders with'
  : `all inotify instances of this user are taken${shortage.limit === null ? '' : ` (fs.inotify.max_user_instances is ${shortage.limit})`}`;

const CLOSED = 'the folder watcher is closed';

export const guardNativeWatcher = (native: NativeWatcher, anchor: string, findShortage = findInotifyShortage) => {
  const { subscribe, unsubscribe } = native;
  const options = { backend: 'inotify' };
  let anchored = false;
  let released = false;
  let starting: Promise<void> | null = null;
  const onAnchorEvent = (error: Error | null) => { if (error) anchored = false; };
  const start = async () => {
    if (released) throw new Error(CLOSED);
    const shortage = await findShortage();
    if (shortage) throw new Error(describeInotifyShortage(shortage));
    await subscribe(anchor, onAnchorEvent, options);
    anchored = true;
  };
  const whenStarted = () => (starting ??= start().finally(() => { starting = null; }));
  native.subscribe = async (...args) => {
    if (!anchored) await whenStarted();
    if (released) throw new Error(CLOSED);
    return subscribe(...args);
  };
  whenStarted().catch(() => undefined);
  return async () => {
    released = true;
    await starting?.catch(() => undefined);
    if (!anchored) return;
    anchored = false;
    await unsubscribe(anchor, onAnchorEvent, options);
  };
};

export const guardOpenCodeWatcher = (bindingPath: string | undefined, platform = process.platform) => {
  const nothingToRelease = async () => undefined;
  if (platform !== 'linux' || !bindingPath) return nothingToRelease;
  let native: NativeWatcher;
  try {
    native = createRequire(import.meta.url)(bindingPath);
  } catch {
    return nothingToRelease;
  }
  return guardNativeWatcher(native, path.dirname(bindingPath));
};
