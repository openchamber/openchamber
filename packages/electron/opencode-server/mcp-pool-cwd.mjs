import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const normalizeForCompare = (value, platform) => {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const normalized = pathApi.resolve(value);
  return platform === 'win32' ? normalized.toLowerCase() : normalized;
};

const isInsideRoot = (directory, root, platform) => {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const rel = pathApi.relative(normalizeForCompare(root, platform), normalizeForCompare(directory, platform));
  return rel === '' || (!rel.startsWith('..') && !pathApi.isAbsolute(rel));
};

export const resolveManagedChatsRoot = ({
  env = process.env,
  homeDir = os.homedir(),
  platform = process.platform,
} = {}) => {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const explicit = env.OPENCHAMBER_CHATS_DIR?.trim();
  if (explicit) return pathApi.resolve(explicit);
  const dataDir = env.OPENCHAMBER_DATA_DIR?.trim();
  if (dataDir) return pathApi.join(pathApi.resolve(dataDir), 'chats');
  return pathApi.join(homeDir, '.config', 'openchamber', 'chats');
};

export const createChatMcpPoolHelpers = ({
  env = process.env,
  homeDir = os.homedir(),
  platform = process.platform,
  realpath = fs.realpathSync,
} = {}) => {
  const configuredRoot = resolveManagedChatsRoot({ env, homeDir, platform });
  const roots = [configuredRoot];
  try {
    const canonical = realpath(configuredRoot);
    if (canonical && normalizeForCompare(canonical, platform) !== normalizeForCompare(configuredRoot, platform)) {
      roots.push(canonical);
    }
  } catch {
  }

  const isChatDirectory = (directory) => {
    if (typeof directory !== 'string' || directory.trim().length === 0) return false;
    for (const root of roots) {
      if (isInsideRoot(directory, root, platform)) return true;
    }
    return false;
  };

  const resolveMcpCwd = (directory) => (isChatDirectory(directory) ? configuredRoot : directory);

  return { isChatDirectory, resolveMcpCwd };
};

export const createChatMcpCwdResolver = (options) => createChatMcpPoolHelpers(options).resolveMcpCwd;

export const installChatMcpPoolCwd = (options) => {
  const { isChatDirectory, resolveMcpCwd } = createChatMcpPoolHelpers(options);
  globalThis.__openchamberIsChatDirectory = isChatDirectory;
  globalThis.__openchamberMcpCwd = resolveMcpCwd;
};
