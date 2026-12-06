import os from 'node:os';
import { mergePathValues, pathLooksUserConfigured } from '@openchamber/web/server/lib/opencode/path-utils.js';

export const applyLoginShellEnvironment = (env, shellEnv, { platform = process.platform, homeDir = os.homedir() } = {}) => {
  if (!shellEnv) return;
  const currentPath = env.PATH || '';
  const delimiter = platform === 'win32' ? ';' : ':';
  const currentPathLooksUserConfigured = pathLooksUserConfigured(currentPath, homeDir, delimiter);
  for (const [key, value] of Object.entries(shellEnv)) {
    if (key === 'PATH' || key === 'ARGV0') continue;
    if (typeof env[key] === 'undefined') env[key] = value;
  }
  const shellPath = typeof shellEnv.PATH === 'string' ? shellEnv.PATH : '';
  if ((platform === 'win32' || !currentPathLooksUserConfigured) && shellPath) {
    env.PATH = mergePathValues(shellPath, currentPath, delimiter);
  }
};
