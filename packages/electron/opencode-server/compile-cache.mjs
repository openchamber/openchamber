import fs from 'node:fs/promises';
import nodeModule from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Compiling the 15 MB of OpenCode is a sixth of the work of its start. Writing the cache waits until the start is over.
const SETTLE_DELAY_MS = 5_000;

const cacheRoot = (env, platform, homeDir) => {
  const base = env.XDG_CACHE_HOME?.trim()
    || (platform === 'win32' ? env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local') : path.join(homeDir, '.cache'));
  return path.join(base, 'openchamber', 'v8-compile-cache', 'opencode');
};

const keepOnly = async (directory, name) => {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  await Promise.all(entries
    .filter((entry) => entry.isDirectory() && entry.name !== name)
    .map((entry) => fs.rm(path.join(directory, entry.name), { recursive: true, force: true }).catch(() => {})));
};

// Returns what to call once the server runs: it saves the cache and drops the one of other versions.
export const enableCoreCompileCache = (version, { env = process.env, platform = process.platform, homeDir = os.homedir(), moduleApi = nodeModule, delayMs = SETTLE_DELAY_MS } = {}) => {
  const root = cacheRoot(env, platform, homeDir);
  const inherited = env.NODE_COMPILE_CACHE;
  let active;
  try {
    active = moduleApi.enableCompileCache(path.join(root, version)).directory;
  } catch {
    // Without a cache the start only takes longer.
  } finally {
    if (inherited === undefined) delete env.NODE_COMPILE_CACHE;
    else env.NODE_COMPILE_CACHE = inherited;
  }
  return () => {
    if (!active) return;
    setTimeout(() => {
      try {
        moduleApi.flushCompileCache();
      } catch {
        return;
      }
      void keepOnly(root, version);
    }, delayMs).unref();
  };
};
