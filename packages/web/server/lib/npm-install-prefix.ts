import fs from 'node:fs';
import path from 'node:path';
import { getCommandOutput } from './package-manager-probe.js';

export function normalizePathForComparison(filePath: string) {
  if (!filePath) return null;
  const normalized = path.normalize(path.resolve(filePath));
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function getComparablePaths(filePath: string) {
  const paths = new Set<string>();
  const normalized = normalizePathForComparison(filePath);
  if (normalized) {
    paths.add(normalized);
  }

  try {
    const realPath = fs.realpathSync.native ? fs.realpathSync.native(filePath) : fs.realpathSync(filePath);
    const normalizedRealPath = normalizePathForComparison(realPath);
    if (normalizedRealPath) {
      paths.add(normalizedRealPath);
    }
  } catch {
    void 0;
  }

  return paths;
}

export function sharesAnyPath(left: Set<string>, right: Set<string>) {
  for (const value of left) {
    if (right.has(value)) {
      return true;
    }
  }
  return false;
}

function sameFilesystemPath(firstPath: string, secondPath: string) {
  return sharesAnyPath(getComparablePaths(firstPath), getComparablePaths(secondPath));
}

export function getNpmGlobalNodeModulesRoot(prefix: string) {
  return path.join(prefix, 'lib', 'node_modules');
}

export function getNpmGlobalInstallPrefix(
  packagePath: string,
  existsSync: (candidate: string) => boolean = fs.existsSync,
) {
  if (process.platform === 'win32' || !path.isAbsolute(packagePath)) return null;
  const normalized = packagePath.toLowerCase();
  if (
    normalized.includes('/.pnpm/')
    || normalized.includes('/pnpm/')
    || normalized.includes('/pnpm-store/')
    || normalized.includes('/.yarn/')
    || normalized.includes('/.bun/')
    || normalized.includes('/bun/install/')
    || normalized.includes('/.volta/')
    || normalized.includes('/tools/image/packages/')
  ) {
    return null;
  }

  const prefix = path.resolve(packagePath, '../../../..');
  if (path.join(getNpmGlobalNodeModulesRoot(prefix), '@openchamber', 'web') !== path.resolve(packagePath)) return null;
  return existsSync(path.join(prefix, 'lib', 'package.json')) ? null : prefix;
}

export function resolveCustomNpmGlobalPrefix(npmCommand: string, packagePath: string) {
  const installPrefix = getNpmGlobalInstallPrefix(packagePath);
  if (!installPrefix) return null;

  const configuredPrefix = getCommandOutput(npmCommand, ['prefix', '-g']);
  if (configuredPrefix && path.isAbsolute(configuredPrefix) && sameFilesystemPath(installPrefix, configuredPrefix)) return null;

  return installPrefix;
}

export function getNpmPrefixArgs(npmCommand: string, packagePath: string) {
  const customPrefix = resolveCustomNpmGlobalPrefix(npmCommand, packagePath);
  return customPrefix ? ['--prefix', customPrefix] : [];
}

export function quotePosixShellArg(value: string) {
  return /^[A-Za-z0-9_./:@-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}
