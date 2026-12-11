import type fs from 'node:fs/promises';
import type nodePath from 'node:path';

interface AtomicJsonDependencies {
  fsPromises: Pick<typeof fs, 'mkdir' | 'writeFile' | 'rename' | 'rm' | 'realpath' | 'lstat' | 'readlink'>;
  path: Pick<typeof nodePath, 'dirname' | 'resolve'>;
}

const MAX_LINK_HOPS = 40;

const resolveWriteTarget = async ({ fsPromises, path }: AtomicJsonDependencies, filePath: string) => {
  let current = filePath;
  for (let hop = 0; hop < MAX_LINK_HOPS; hop += 1) {
    const resolved = await fsPromises.realpath(current).catch(() => null);
    if (resolved !== null) {
      return resolved;
    }
    const stat = await fsPromises.lstat(current).catch(() => null);
    if (!stat?.isSymbolicLink()) {
      return current;
    }
    const parent = await fsPromises.realpath(path.dirname(current)).catch(() => path.dirname(current));
    current = path.resolve(parent, await fsPromises.readlink(current));
  }
  throw Object.assign(new Error(`Too many symbolic links: ${filePath}`), { code: 'ELOOP' });
};

export const writeJsonAtomic = async <Value extends object>(deps: AtomicJsonDependencies, filePath: string, value: Value, { followLinks = true } = {}) => {
  const { fsPromises, path } = deps;
  const target = followLinks ? await resolveWriteTarget(deps, filePath) : filePath;
  const temporaryPath = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await fsPromises.mkdir(path.dirname(target), { recursive: true });
  try {
    await fsPromises.writeFile(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
    await fsPromises.rename(temporaryPath, target);
  } catch (error) {
    await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
};
