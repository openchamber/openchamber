import fs from 'node:fs';
import path from 'node:path';
import { getCommandOutput } from './package-manager-probe.js';

function isWriteAccessDenied(directory: string) {
  try {
    fs.accessSync(directory, fs.constants.W_OK | fs.constants.X_OK);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EACCES';
  }
}

export function getNpmUpdatePermissionError(pm: string) {
  if (pm !== 'npm' || process.platform !== 'linux' || process.getuid?.() === 0) return null;

  const prefix = getCommandOutput('npm', ['prefix', '-g']);
  if (!prefix || !path.isAbsolute(prefix)) return null;

  const binDir = path.join(prefix, 'bin');
  let directory: string;
  if (isWriteAccessDenied(binDir) && (
    fs.existsSync(path.join(binDir, 'openchamber'))
    || getCommandOutput('npm', ['config', 'get', 'bin-links', '--global']) !== 'false'
  )) {
    directory = binDir;
  } else {
    const globalRoot = getCommandOutput('npm', ['root', '-g']);
    if (!globalRoot || !path.isAbsolute(globalRoot)) return null;
    const scopeDir = path.join(globalRoot, '@openchamber');
    if (!isWriteAccessDenied(scopeDir)) return null;
    directory = scopeDir;
  }

  return { directory, message: `Can't write to ${directory}.\nRun the update as root: sudo openchamber update` };
}
