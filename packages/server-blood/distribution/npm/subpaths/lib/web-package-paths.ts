import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Paths = Readonly<{ root: string; packageJson: string; dist: string; cliEntry: string; serverEntry: string }>;
const roots = new Map<string, Paths>();

function missing(error: unknown) {
  return error !== null && typeof error === 'object' && 'code' in error
    && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

export function getWebPackagePaths(moduleUrl: string | URL = import.meta.url): Paths {
  const file = fileURLToPath(moduleUrl);
  const start = dirname(file);
  const found = roots.get(start);
  if (found) return found;
  for (let root = start; ; root = dirname(root)) {
    const packageJson = join(root, 'package.json');
    let text;
    try {
      text = readFileSync(packageJson, 'utf8');
    } catch (error) {
      if (!missing(error)) throw error;
    }
    if (text !== undefined) {
      const pkg: { name?: string; main: string; bin: { openchamber: string } } | null = JSON.parse(text);
      if (pkg?.name === '@openchamber/web') {
        const paths = Object.freeze({
          root, packageJson, dist: join(root, 'dist'),
          cliEntry: resolve(root, pkg.bin.openchamber), serverEntry: resolve(root, pkg.main),
        });
        roots.set(start, paths);
        return paths;
      }
    }
    if (dirname(root) === root) throw new Error(`Could not find @openchamber/web package.json above ${file}`);
  }
}

export const webPackagePaths = getWebPackagePaths();

export function findWebCheckoutRoot(webRoot = webPackagePaths.root) {
  const checkout = dirname(dirname(webRoot));
  if (join(checkout, 'packages', 'web') !== webRoot) return null;
  try {
    const manifest: { name?: string } = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8'));
    return manifest.name === 'openchamber-monorepo' ? checkout : null;
  } catch (error) {
    if (!missing(error)) throw error;
    return null;
  }
}
