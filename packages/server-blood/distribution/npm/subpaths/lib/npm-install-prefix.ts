import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { getCommandOutput } from './package-manager-probe.js';
import { binding } from '../native.js';

const excludedMarkers = ['/.pnpm/', '/pnpm/', '/pnpm-store/', '/.yarn/', '/.bun/', '/bun/install/', '/.volta/', '/tools/image/packages/'];
let excludedCheck: ((file: string) => boolean) | undefined;
function excluded(file: string) {
  if (!excludedCheck) {
    try { excludedCheck = binding<(path: string) => boolean>('other.nonNpmInstall'); }
    catch { excludedCheck = (path: string) => excludedMarkers.some(marker => path.includes(marker)); }
  }
  try { return excludedCheck(file); }
  catch { return excludedMarkers.some(marker => file.includes(marker)); }
}
export function normalizePathForComparison(file: string) {
  if (!file) return null;
  const full = normalize(resolve(file));
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

export function getComparablePaths(file: string) {
  const result = new Set<string>();
  const add = (value: string) => {
    const key = normalizePathForComparison(value);
    if (key) result.add(key);
  };
  add(file);
  try {
    add((realpathSync.native ?? realpathSync)(file));
  } catch {
  }
  return result;
}

export function sharesAnyPath(left: Set<string>, right: Set<string>) {
  for (const file of left) if (right.has(file)) return true;
  return false;
}

export const getNpmGlobalNodeModulesRoot = (prefix: string) => join(prefix, 'lib', 'node_modules');

export function getNpmGlobalInstallPrefix(file: string, exists: (file: string) => boolean = existsSync) {
  if (process.platform === 'win32' || !isAbsolute(file) || excluded(file.toLowerCase())) return null;
  const prefix = resolve(file, '../../../..');
  const expected = join(getNpmGlobalNodeModulesRoot(prefix), '@openchamber', 'web');
  if (expected !== resolve(file) || exists(join(prefix, 'lib', 'package.json'))) return null;
  return prefix;
}

export function resolveCustomNpmGlobalPrefix(command: string, file: string) {
  const prefix = getNpmGlobalInstallPrefix(file);
  if (!prefix) return null;
  const configured = getCommandOutput(command, ['prefix', '-g']);
  return configured && isAbsolute(configured) && sharesAnyPath(getComparablePaths(configured), getComparablePaths(prefix))
    ? null : prefix;
}

export function getNpmPrefixArgs(command: string, file: string) {
  const prefix = resolveCustomNpmGlobalPrefix(command, file);
  return prefix ? ['--prefix', prefix] : [];
}

export const quotePosixShellArg = (value: string) =>
  /^[\w./:@-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
