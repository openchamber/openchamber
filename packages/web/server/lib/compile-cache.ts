import fs from 'node:fs/promises';
import nodeModule from 'node:module';
import os from 'node:os';
import path from 'node:path';

const FLUSH_DELAY_MS = 5_000;

const cacheRoot = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform, homeDir: string) => {
  const base = env.XDG_CACHE_HOME?.trim()
    || (platform === 'win32' ? env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local') : path.join(homeDir, '.cache'));
  return path.join(base, 'openchamber', 'v8-compile-cache', 'server');
};

const keepOnly = async (directory: string, name: string) => {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  await Promise.all(entries
    .filter((entry) => entry.isDirectory() && entry.name !== name)
    .map((entry) => fs.rm(path.join(directory, entry.name), { recursive: true, force: true }).catch(() => {})));
};

export const enableServerCompileCache = ({
  version,
  env = process.env,
  versions = process.versions,
  platform = process.platform,
  homeDir = os.homedir(),
  moduleApi = nodeModule,
}: {
  version: string;
  env?: NodeJS.ProcessEnv;
  versions?: NodeJS.ProcessVersions;
  platform?: NodeJS.Platform;
  homeDir?: string;
  moduleApi?: Pick<typeof nodeModule, 'enableCompileCache' | 'flushCompileCache' | 'getCompileCacheDir'>;
}) => {
  if (versions.bun || moduleApi.getCompileCacheDir()) return null;
  const root = cacheRoot(env, platform, homeDir);
  const directory = path.join(root, version);
  const inherited = env.NODE_COMPILE_CACHE;
  let active: string | undefined;
  try {
    active = moduleApi.enableCompileCache(directory).directory;
  } finally {
    if (inherited === undefined) delete env.NODE_COMPILE_CACHE;
    else env.NODE_COMPILE_CACHE = inherited;
  }
  if (!active) return null;
  const nodeDirectory = active;
  const settle = async () => {
    moduleApi.flushCompileCache();
    await keepOnly(root, version);
    if (path.dirname(path.resolve(nodeDirectory)) === path.resolve(directory)) await keepOnly(directory, path.basename(nodeDirectory));
  };
  setTimeout(() => { void settle().catch(() => {}); }, FLUSH_DELAY_MS).unref();
  return { directory, settle };
};
