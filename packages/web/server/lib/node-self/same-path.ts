import path from 'node:path';

const CASE_INSENSITIVE_PLATFORMS: ReadonlySet<NodeJS.Platform> = new Set(['win32', 'darwin']);

const pathKey = (directory: string, platform: NodeJS.Platform) => {
  const resolved = path.resolve(directory).replace(/[\\/]+$/, '');
  return CASE_INSENSITIVE_PLATFORMS.has(platform) ? resolved.toLowerCase() : resolved;
};

export const samePath = (left: string, right: string, platform = process.platform) => pathKey(left, platform) === pathKey(right, platform);
