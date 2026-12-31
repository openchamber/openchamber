import { readdir, rm } from 'node:fs/promises';
import nodeModule from 'node:module';
import os from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { enableServerCompileCache as Enable } from '../../contracts/lib/compile-cache.js';

async function prune(parent: string, current: string) {
  const entries = await readdir(parent, { withFileTypes: true }).catch(() => []);
  await Promise.all(entries.map(async entry => {
    if (!entry.isDirectory() || entry.name === current) return;
    await rm(join(parent, entry.name), { recursive: true, force: true }).catch(() => undefined);
  }));
}

export const enableServerCompileCache: typeof Enable = ({
  version, env = process.env, versions = process.versions, platform = process.platform,
  homeDir = os.homedir(), moduleApi = nodeModule,
}) => {
  if (versions.bun || moduleApi.getCompileCacheDir()) return null;
  const base = env.XDG_CACHE_HOME?.trim() || (platform === 'win32'
    ? env.LOCALAPPDATA?.trim() || join(homeDir, 'AppData', 'Local') : join(homeDir, '.cache'));
  const root = join(base, 'openchamber', 'v8-compile-cache', 'server');
  const directory = join(root, version);
  const original = env.NODE_COMPILE_CACHE;
  let active;
  try {
    active = moduleApi.enableCompileCache(directory).directory;
  } finally {
    if (original === undefined) delete env.NODE_COMPILE_CACHE;
    else env.NODE_COMPILE_CACHE = original;
  }
  if (!active) return null;
  const current = resolve(active);
  async function settle() {
    moduleApi.flushCompileCache();
    await prune(root, version);
    if (dirname(current) === resolve(directory)) await prune(directory, basename(current));
  }
  setTimeout(() => { void settle().catch(() => undefined); }, 5000).unref();
  return { directory, settle };
};
