import { accessSync, constants, existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { getNpmGlobalInstallPrefix, getNpmGlobalNodeModulesRoot, getNpmPrefixArgs } from './npm-install-prefix.js';
import { getCommandOutput } from './package-manager-probe.js';
import { getWebPackagePaths } from './web-package-paths.js';

function denied(directory: string) {
  try {
    accessSync(directory, constants.W_OK | constants.X_OK);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EACCES';
  }
}

export function getNpmUpdatePermissionError(manager: string, options: { packagePath?: string } = {}) {
  if (manager !== 'npm' || process.platform !== 'linux' || process.getuid?.() === 0) return null;
  const file = options.packagePath ?? getWebPackagePaths().root;
  const local = getNpmGlobalInstallPrefix(file);
  const root = local ?? getCommandOutput('npm', ['prefix', '-g']);
  if (!root || !isAbsolute(root)) return null;
  const bin = join(root, 'bin');
  const message = (directory: string) => ({
    directory, message: `Can't write to ${directory}.\nRun the update as root: sudo openchamber update`,
  });
  if (denied(bin)) {
    if (existsSync(join(bin, 'openchamber'))) return message(bin);
    const args = ['config', 'get', 'bin-links', '--global', ...getNpmPrefixArgs('npm', file)];
    if (getCommandOutput('npm', args) !== 'false') return message(bin);
  }
  const modules = local ? getNpmGlobalNodeModulesRoot(local) : getCommandOutput('npm', ['root', '-g']);
  if (!modules || !isAbsolute(modules)) return null;
  const scope = join(modules, '@openchamber');
  return denied(scope) ? message(scope) : null;
}
