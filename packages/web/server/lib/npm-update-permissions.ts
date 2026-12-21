import fs from 'node:fs';
import path from 'node:path';
import { getNpmGlobalInstallPrefix, getNpmGlobalNodeModulesRoot, getNpmPrefixArgs } from './npm-install-prefix.js';
import { getCommandOutput } from './package-manager-probe.js';
import { getWebPackagePaths } from './web-package-paths.js';

export interface NpmUpdatePermissionCheckOptions {
  packagePath?: string;
}

function isWriteAccessDenied(directory: string) {
  try {
    fs.accessSync(directory, fs.constants.W_OK | fs.constants.X_OK);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EACCES';
  }
}

export function getNpmUpdatePermissionError(pm: string, options: NpmUpdatePermissionCheckOptions = {}) {
  if (pm !== 'npm' || process.platform !== 'linux' || process.getuid?.() === 0) return null;

  const packagePath = options.packagePath ?? getWebPackagePaths().root;
  const installPrefix = getNpmGlobalInstallPrefix(packagePath);
  const prefix = installPrefix ?? getCommandOutput('npm', ['prefix', '-g']);
  if (!prefix || !path.isAbsolute(prefix)) return null;

  const binDir = path.join(prefix, 'bin');
  let directory: string;
  if (isWriteAccessDenied(binDir) && (
    fs.existsSync(path.join(binDir, 'openchamber'))
    || getCommandOutput('npm', ['config', 'get', 'bin-links', '--global', ...getNpmPrefixArgs('npm', packagePath)]) !== 'false'
  )) {
    directory = binDir;
  } else {
    const globalRoot = installPrefix
      ? getNpmGlobalNodeModulesRoot(installPrefix)
      : getCommandOutput('npm', ['root', '-g']);
    if (!globalRoot || !path.isAbsolute(globalRoot)) return null;
    const scopeDir = path.join(globalRoot, '@openchamber');
    if (!isWriteAccessDenied(scopeDir)) return null;
    directory = scopeDir;
  }

  return { directory, message: `Can't write to ${directory}.\nRun the update as root: sudo openchamber update` };
}
