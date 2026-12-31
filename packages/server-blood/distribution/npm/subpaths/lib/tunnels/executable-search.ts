import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ExecutableLookupOptions, ExecutableSearchOptions } from '../../../contracts/lib/tunnels/executable-search.js';

function first(env: NodeJS.ProcessEnv, ...names: string[]) {
  for (const name of names) {
    const text = env[name];
    if (typeof text === 'string' && text.trim()) return text;
  }
  return '';
}

export function getExecutableSearchDirectories({ env = process.env, platform = process.platform }: ExecutableSearchOptions = {}) {
  const windows = platform === 'win32';
  const dirs = first(env, 'PATH', 'Path', 'path').split(windows ? ';' : ':').map(dir => dir.trim()).filter(Boolean);
  if (windows) {
    const local = first(env, 'LOCALAPPDATA', 'LocalAppData', 'localappdata')
      || path.win32.join(first(env, 'USERPROFILE', 'UserProfile', 'userprofile') || os.homedir(), 'AppData', 'Local');
    dirs.push(path.win32.join(local, 'Microsoft', 'WindowsApps'));
  }
  const unique = new Map<string, string>();
  for (const dir of dirs) {
    const key = windows ? dir.trim().toLowerCase() : dir;
    if (!unique.has(key)) unique.set(key, dir);
  }
  return [...unique.values()];
}

export function createExecutableSearchEnv({ env = process.env, platform = process.platform }: ExecutableSearchOptions = {}) {
  const windows = platform === 'win32';
  const PATH = getExecutableSearchDirectories({ env, platform }).join(windows ? ';' : ':');
  return windows ? { ...env, PATH, Path: PATH, path: PATH } : { ...env, PATH };
}

export function findExecutableOnPath(command: string, { env = process.env, platform = process.platform, fsLike = fs }: ExecutableLookupOptions = {}) {
  const name = command.trim();
  if (!name) return null;
  const windows = platform === 'win32';
  const join = windows ? path.win32.join : path.join;
  const suffixes = windows ? (env.PATHEXT || env.PathExt || env.pathext || '.EXE;.CMD;.BAT;.COM')
    .split(';').map(ext => ext.trim().toLowerCase()).filter(Boolean).map(ext => ext.startsWith('.') ? ext : `.${ext}`) : [''];
  for (const dir of getExecutableSearchDirectories({ env, platform })) {
    for (const suffix of suffixes) {
      const file = join(dir, name + suffix);
      try {
        if (!fsLike.statSync(file).isFile()) continue;
        if (!windows) fsLike.accessSync(file, fs.constants.X_OK);
        return file;
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function resolveExecutableLaunchTarget(command: string, options: ExecutableLookupOptions = {}) {
  const platform = options.platform || process.platform;
  const file = findExecutableOnPath(command, { ...options, platform }) ?? (platform === 'win32' ? command.trim() : null);
  return file ? { command: file, env: createExecutableSearchEnv({ platform, env: options.env || process.env }) } : null;
}
